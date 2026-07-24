// supabase/functions/mpesa-stk-callback/index.ts
//
// Phase 6: M-Pesa STK Push + callback reconciliation.
//
// This is the CallBackURL Safaricom's Daraja API calls asynchronously
// after the member enters their M-Pesa PIN (or cancels / times out).
// Unlike every other function in this project, the caller is Daraja
// itself, not our own trigger — Daraja cannot send a Supabase JWT or
// a Bearer token, so this function must have `verify_jwt = false` in
// supabase/config.toml. In its place, the CallBackURL we register
// with Daraja (see mpesa-stk-dispatch) carries a `?key=` shared
// secret, checked below.
//
// Responsibilities:
//   1. Verify the shared-secret query param.
//   2. Parse Safaricom's stkCallback payload and find the matching
//      mpesa_stk_requests row by CheckoutRequestID.
//   3. On failure (ResultCode != 0 — cancelled, timed out,
//      insufficient funds): mark the request 'failed' and log a
//      synthetic mpesa_transactions row for the audit trail (no real
//      receipt exists for a failed attempt).
//   4. On success: upsert the real mpesa_transactions row — unique on
//      mpesa_receipt, so a redelivered callback is a no-op — then
//      call reconcile_mpesa_transaction() to post it to the ledger.
//   5. Always ack Daraja with {"ResultCode":0} promptly so it stops
//      retrying, even when step 4's internal reconciliation hit an
//      edge case (that's flagged in mpesa_stk_requests.result_desc
//      for manual follow-up, not something re-delivery would fix).
//
// Required secrets:
//   DARAJA_CALLBACK_SECRET — must match the `key` query param
// Provided automatically in the Edge Function runtime:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from "npm:@supabase/supabase-js@2";

interface CallbackItem {
  Name: string;
  Value?: string | number;
}

interface StkCallbackBody {
  Body: {
    stkCallback: {
      MerchantRequestID: string;
      CheckoutRequestID: string;
      ResultCode: number;
      ResultDesc: string;
      CallbackMetadata?: { Item: CallbackItem[] };
    };
  };
}

interface StkRequestRow {
  id: string;
  sacco_id: string;
  member_id: string;
  phone_number: string;
  amount: number;
}

// Daraja doesn't care about the response body's shape beyond a 2xx
// status in practice, but this is the documented convention.
const DARAJA_ACK = { ResultCode: 0, ResultDesc: "Confirmation received successfully" };

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const expectedSecret = Deno.env.get("DARAJA_CALLBACK_SECRET") ?? "";

  if (!expectedSecret || url.searchParams.get("key") !== expectedSecret) {
    return json({ error: "Unauthorized" }, 401);
  }

  let payload: StkCallbackBody;
  try {
    payload = await req.json();
  } catch {
    // Ack anyway — a malformed body from Daraja isn't something a
    // retry would fix, and there's nothing useful to reconcile.
    return json(DARAJA_ACK);
  }

  const callback = payload?.Body?.stkCallback;
  if (!callback?.CheckoutRequestID) {
    return json(DARAJA_ACK);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const { data: stkRequest, error: fetchError } = await supabase
    .from("mpesa_stk_requests")
    .select("id, sacco_id, member_id, phone_number, amount")
    .eq("checkout_request_id", callback.CheckoutRequestID)
    .maybeSingle<StkRequestRow>();

  if (fetchError) {
    console.error("mpesa-stk-callback: lookup failed:", fetchError.message);
    return json(DARAJA_ACK);
  }

  if (!stkRequest) {
    // No matching request — e.g. arrived after some cleanup, or a
    // CheckoutRequestID we never issued. Nothing to reconcile against;
    // log for visibility and ack so Daraja stops retrying.
    console.warn("mpesa-stk-callback: no stk_request for CheckoutRequestID", callback.CheckoutRequestID);
    return json(DARAJA_ACK);
  }

  if (callback.ResultCode !== 0) {
    await supabase
      .from("mpesa_stk_requests")
      .update({
        status: "failed",
        result_code: callback.ResultCode,
        result_desc: callback.ResultDesc,
      })
      .eq("id", stkRequest.id);

    // Log a synthetic entry for the audit trail — there's no real
    // M-Pesa receipt for a cancelled/failed push. Prefixed and
    // suffixed with the CheckoutRequestID so it can never collide
    // with a genuine receipt number, and is idempotent against
    // Daraja redelivering the same failure.
    await supabase.from("mpesa_transactions").upsert(
      {
        sacco_id: stkRequest.sacco_id,
        member_id: stkRequest.member_id,
        mpesa_receipt: `FAILED-${callback.CheckoutRequestID}`,
        amount: stkRequest.amount,
        phone_number: stkRequest.phone_number,
        raw_callback: payload,
        stk_request_id: stkRequest.id,
        status: "failed",
      },
      { onConflict: "mpesa_receipt", ignoreDuplicates: true },
    );

    return json(DARAJA_ACK);
  }

  const items = callback.CallbackMetadata?.Item ?? [];
  const getItem = (name: string) => items.find((i) => i.Name === name)?.Value;

  const receipt = getItem("MpesaReceiptNumber");
  const amount = getItem("Amount");
  const phone = getItem("PhoneNumber");

  if (!receipt) {
    console.error("mpesa-stk-callback: success callback missing MpesaReceiptNumber", callback);
    return json(DARAJA_ACK);
  }

  const { data: inserted, error: insertError } = await supabase
    .from("mpesa_transactions")
    .upsert(
      {
        sacco_id: stkRequest.sacco_id,
        member_id: stkRequest.member_id,
        mpesa_receipt: String(receipt),
        amount: Number(amount ?? stkRequest.amount),
        phone_number: phone ? String(phone) : stkRequest.phone_number,
        raw_callback: payload,
        stk_request_id: stkRequest.id,
        status: "received",
      },
      { onConflict: "mpesa_receipt" },
    )
    .select("id")
    .single();

  if (insertError || !inserted) {
    console.error("mpesa-stk-callback: failed to stage mpesa_transactions row:", insertError?.message);
    return json(DARAJA_ACK);
  }

  const { error: reconcileError } = await supabase.rpc("reconcile_mpesa_transaction", {
    p_mpesa_transaction_id: inserted.id,
  });

  if (reconcileError) {
    // Reconciliation failure is logged, not retried here — the
    // mpesa_transactions/mpesa_stk_requests rows stay visible in the
    // Sacco's payments screen either way for manual follow-up.
    console.error("mpesa-stk-callback: reconciliation failed:", reconcileError.message);
  }

  return json(DARAJA_ACK);
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
