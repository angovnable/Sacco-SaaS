// supabase/functions/mpesa-stk-dispatch/index.ts
//
// Phase 6: M-Pesa STK Push + callback reconciliation.
//
// Invoked internally by fn_dispatch_stk_push() (migration
// 20260722000014, updated by 20260724000001) via pg_net immediately
// after a row is inserted into public.mpesa_stk_requests. Not meant
// to be called from the frontend — the request must carry the
// dedicated dispatch secret in the x-internal-secret header (see
// STK_DISPATCH_SECRET below). Deliberately not the service_role key:
// that key authorizes everything, so scoping this internal call to
// its own secret keeps blast radius small and avoids silent breakage
// on key rotation.
//
// Responsibilities:
//   1. Re-read the pending request (never trust a client- or
//      trigger-composed amount/phone for something that initiates
//      real money movement).
//   2. Get a Daraja OAuth token, then call the STK Push
//      (processrequest) endpoint — two sequential HTTP calls, which
//      is why this lives in an Edge Function rather than a pg_net
//      call straight from the trigger.
//   3. On success, store CheckoutRequestID/MerchantRequestID so the
//      later async callback (mpesa-stk-callback) can find its way
//      back to this request. On failure, mark 'dispatch_failed' —
//      the member never even saw a PIN prompt.
//
// Required secrets (`supabase secrets set ...`):
//   STK_DISPATCH_SECRET     — shared secret authorizing the trigger's
//                              call to this function (x-internal-secret
//                              header). Must match
//                              private.app_settings.stk_dispatch_secret.
//   DARAJA_CONSUMER_KEY     — Daraja app consumer key
//   DARAJA_CONSUMER_SECRET  — Daraja app consumer secret
//   DARAJA_SHORTCODE        — Business/Paybill short code
//   DARAJA_PASSKEY          — Lipa Na M-Pesa Online passkey
//   DARAJA_CALLBACK_URL     — full https URL to mpesa-stk-callback
//   DARAJA_CALLBACK_SECRET  — shared secret appended as ?key=...,
//                              since Daraja can't send a Bearer token
//   DARAJA_ENV              — "production" (default) or "sandbox"
// Provided automatically in the Edge Function runtime:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — used only for the
//   internal Supabase client below, not for authorizing this request.

import { createClient } from "npm:@supabase/supabase-js@2";
import { timingSafeEqual } from "https://deno.land/std@0.224.0/crypto/timing_safe_equal.ts";

interface DispatchPayload {
  stk_request_id: string;
}

interface StkRequestRow {
  id: string;
  sacco_id: string;
  phone_number: string;
  amount: number;
  status: string;
}

Deno.serve(async (req: Request) => {
  const dispatchSecret = (Deno.env.get("STK_DISPATCH_SECRET") ?? "").trim();
  const providedSecret = (req.headers.get("x-internal-secret") ?? "").trim();

  if (!dispatchSecret || !safeCompare(providedSecret, dispatchSecret)) {
    return json({ error: "Unauthorized" }, 401);
  }

  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  let payload: DispatchPayload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (!payload?.stk_request_id) {
    return json({ error: "stk_request_id is required" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const { data: stkRequest, error: fetchError } = await supabase
    .from("mpesa_stk_requests")
    .select("id, sacco_id, phone_number, amount, status")
    .eq("id", payload.stk_request_id)
    .single<StkRequestRow>();

  if (fetchError || !stkRequest) {
    return json({ error: `stk_request not found: ${fetchError?.message ?? payload.stk_request_id}` }, 404);
  }

  if (stkRequest.status !== "pending") {
    // Already dispatched (or resolved) — nothing to do. Guards against
    // pg_net redelivering the same trigger call.
    return json({ ok: true, skipped: true, status: stkRequest.status });
  }

  const consumerKey = Deno.env.get("DARAJA_CONSUMER_KEY");
  const consumerSecret = Deno.env.get("DARAJA_CONSUMER_SECRET");
  const shortcode = Deno.env.get("DARAJA_SHORTCODE");
  const passkey = Deno.env.get("DARAJA_PASSKEY");
  const callbackUrl = Deno.env.get("DARAJA_CALLBACK_URL");
  const callbackSecret = Deno.env.get("DARAJA_CALLBACK_SECRET");
  const env = Deno.env.get("DARAJA_ENV") ?? "production";

  if (!consumerKey || !consumerSecret || !shortcode || !passkey || !callbackUrl || !callbackSecret) {
    await markFailed(supabase, stkRequest.id, "dispatch_failed", null, "Daraja credentials not configured");
    return json({ ok: false, reason: "daraja_not_configured" });
  }

  const baseUrl =
    env === "sandbox" ? "https://sandbox.safaricom.co.ke" : "https://api.safaricom.co.ke";

  try {
    const token = await getOAuthToken(baseUrl, consumerKey, consumerSecret);

    const timestamp = formatDarajaTimestamp(new Date());
    const password = btoa(`${shortcode}${passkey}${timestamp}`);
    const phoneDigits = stkRequest.phone_number.replace(/^\+/, ""); // Daraja wants 2547XXXXXXXX, no '+'

    const stkResponse = await fetch(`${baseUrl}/mpesa/stkpush/v1/processrequest`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        BusinessShortCode: shortcode,
        Password: password,
        Timestamp: timestamp,
        TransactionType: "CustomerPayBillOnline",
        Amount: Math.round(stkRequest.amount),
        PartyA: phoneDigits,
        PartyB: shortcode,
        PhoneNumber: phoneDigits,
        CallBackURL: `${callbackUrl}?key=${encodeURIComponent(callbackSecret)}`,
        AccountReference: `SACCO-${stkRequest.sacco_id.slice(0, 8)}`,
        TransactionDesc: "Sacco savings deposit",
      }),
    });

    const stkResult = await stkResponse.json().catch(() => null);

    if (stkResponse.ok && stkResult?.ResponseCode === "0") {
      const { error: updateError } = await supabase
        .from("mpesa_stk_requests")
        .update({
          checkout_request_id: stkResult.CheckoutRequestID,
          merchant_request_id: stkResult.MerchantRequestID,
        })
        .eq("id", stkRequest.id);

      if (updateError) {
        console.error("mpesa-stk-dispatch: failed to store checkout_request_id:", updateError.message);
      }
      return json({ ok: true, checkout_request_id: stkResult.CheckoutRequestID });
    }

    const reason = stkResult?.errorMessage ?? stkResult?.CustomerMessage ?? `HTTP ${stkResponse.status}`;
    await markFailed(supabase, stkRequest.id, "dispatch_failed", null, reason);
    return json({ ok: false, reason: "daraja_rejected_request", detail: reason });
  } catch (err) {
    await markFailed(supabase, stkRequest.id, "dispatch_failed", null, String(err));
    return json({ ok: false, reason: "dispatch_request_failed", detail: String(err) }, 200);
  }
});

async function getOAuthToken(baseUrl: string, consumerKey: string, consumerSecret: string): Promise<string> {
  const credentials = btoa(`${consumerKey}:${consumerSecret}`);
  const response = await fetch(`${baseUrl}/oauth/v1/generate?grant_type=client_credentials`, {
    headers: { Authorization: `Basic ${credentials}` },
  });
  if (!response.ok) {
    throw new Error(`Daraja OAuth failed: HTTP ${response.status}`);
  }
  const data = await response.json();
  if (!data?.access_token) {
    throw new Error("Daraja OAuth response missing access_token");
  }
  return data.access_token as string;
}

async function markFailed(
  supabase: ReturnType<typeof createClient>,
  stkRequestId: string,
  status: "dispatch_failed" | "failed",
  resultCode: number | null,
  resultDesc: string,
) {
  const { error } = await supabase
    .from("mpesa_stk_requests")
    .update({ status, result_code: resultCode, result_desc: resultDesc })
    .eq("id", stkRequestId);
  if (error) {
    console.error("mpesa-stk-dispatch: failed to mark request failed:", error.message);
  }
}

/** Daraja wants Timestamp as yyyyMMddHHmmss, in Africa/Nairobi local time (UTC+3, no DST). */
function formatDarajaTimestamp(date: Date): string {
  const nairobi = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${nairobi.getUTCFullYear()}${pad(nairobi.getUTCMonth() + 1)}${pad(nairobi.getUTCDate())}` +
    `${pad(nairobi.getUTCHours())}${pad(nairobi.getUTCMinutes())}${pad(nairobi.getUTCSeconds())}`
  );
}

/** Constant-time string comparison — avoids leaking secret length/content via response timing. */
function safeCompare(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  if (aBytes.length !== bBytes.length) return false;
  return timingSafeEqual(aBytes, bBytes);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
