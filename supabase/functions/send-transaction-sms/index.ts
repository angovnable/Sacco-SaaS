// supabase/functions/send-transaction-sms/index.ts
//
// Phase 5: SMS integration on manual transactions.
//
// Invoked internally by fn_queue_transaction_sms() (migration
// 20260722000013) via pg_net immediately after a deposit/withdrawal is
// posted. Not meant to be called from the frontend — the request must
// carry the service_role key as its Bearer token, which is checked
// explicitly below on top of Supabase's own JWT verification.
//
// Responsibilities:
//   1. Re-read the transaction (+ account, member, sacco) with the
//      service role — never trust a client- or trigger-composed
//      message for something a member will actually see.
//   2. Compose a deposit/withdrawal notification.
//   3. Send it via the Africa's Talking messaging API.
//   4. Write the outcome to public.sms_logs, success or failure —
//      this function is the only writer of that table for this flow.
//
// Required secrets (`supabase secrets set ...`):
//   AT_USERNAME   — Africa's Talking username ("sandbox" for testing)
//   AT_API_KEY    — Africa's Talking API key
//   AT_SENDER_ID  — optional. Registered short code / alphanumeric ID.
//   AT_ENV        — "production" (default) or "sandbox"
// Provided automatically in the Edge Function runtime:
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from "npm:@supabase/supabase-js@2";

interface QueuePayload {
  transaction_id: string;
}

interface TransactionRow {
  id: string;
  sacco_id: string;
  type: "deposit" | "withdrawal";
  amount: number;
  balance_after: number | null;
  savings_accounts: {
    account_type: string;
    member_id: string;
    members: {
      full_name: string;
      phone_number: string;
    } | null;
  } | null;
  saccos: {
    name: string;
  } | null;
}

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  shares: "Shares",
  regular: "Regular Savings",
  fixed_deposit: "Fixed Deposit",
  target: "Target Savings",
};

Deno.serve(async (req: Request) => {
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const providedKey = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");

  // Belt-and-suspenders: Supabase already verifies the JWT signature
  // before invoking this function; this additionally restricts callers
  // to whoever holds the service role key specifically (i.e. only our
  // own DB trigger), matching the rest of the codebase's pattern of
  // re-checking authorization even where the platform already gates it.
  if (!serviceRoleKey || providedKey !== serviceRoleKey) {
    return json({ error: "Unauthorized" }, 401);
  }

  let payload: QueuePayload;
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  if (!payload?.transaction_id) {
    return json({ error: "transaction_id is required" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  const { data: txn, error: txnError } = await supabase
    .from("transactions")
    .select(
      `id, sacco_id, type, amount, balance_after,
       savings_accounts!inner ( account_type, member_id,
         members!inner ( full_name, phone_number ) ),
       saccos!inner ( name )`,
    )
    .eq("id", payload.transaction_id)
    .single<TransactionRow>();

  if (txnError || !txn) {
    return json({ error: `Transaction not found: ${txnError?.message ?? payload.transaction_id}` }, 404);
  }

  const member = txn.savings_accounts?.members;
  const saccoName = txn.saccos?.name ?? "your Sacco";
  const memberId = txn.savings_accounts?.member_id ?? null;

  if (!member?.phone_number) {
    await logResult(supabase, txn, memberId, "Member has no phone number on file.", "failed");
    return json({ ok: false, reason: "no_phone_number" });
  }

  const e164Phone = toE164Kenya(member.phone_number);
  if (!e164Phone) {
    await logResult(supabase, txn, memberId, `Unrecognized phone number format: ${member.phone_number}`, "failed");
    return json({ ok: false, reason: "invalid_phone_number" });
  }

  const accountLabel = ACCOUNT_TYPE_LABELS[txn.savings_accounts!.account_type] ?? txn.savings_accounts!.account_type;
  const amountText = formatKES(txn.amount);
  const balanceText = txn.balance_after !== null ? formatKES(txn.balance_after) : "—";
  const shortRef = txn.id.slice(0, 8).toUpperCase();

  const message =
    txn.type === "deposit"
      ? `Dear ${member.full_name}, your ${saccoName} ${accountLabel} account has been credited KES ${amountText}. New balance: KES ${balanceText}. Ref ${shortRef}.`
      : `Dear ${member.full_name}, KES ${amountText} was withdrawn from your ${saccoName} ${accountLabel} account. New balance: KES ${balanceText}. Ref ${shortRef}.`;

  const atUsername = Deno.env.get("AT_USERNAME");
  const atApiKey = Deno.env.get("AT_API_KEY");
  const atSenderId = Deno.env.get("AT_SENDER_ID");
  const atEnv = Deno.env.get("AT_ENV") ?? "production";

  if (!atUsername || !atApiKey) {
    await logResult(supabase, txn, memberId, message, "failed");
    return json({ ok: false, reason: "sms_provider_not_configured" });
  }

  const baseUrl =
    atEnv === "sandbox"
      ? "https://api.sandbox.africastalking.com/version1/messaging"
      : "https://api.africastalking.com/version1/messaging";

  try {
    const form = new URLSearchParams();
    form.set("username", atUsername);
    form.set("to", e164Phone);
    form.set("message", message);
    if (atSenderId) form.set("from", atSenderId);

    const atResponse = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        apiKey: atApiKey,
      },
      body: form.toString(),
    });

    const atResult = await atResponse.json().catch(() => null);
    const recipientStatus: string | undefined =
      atResult?.SMSMessageData?.Recipients?.[0]?.status;
    const delivered = atResponse.ok && recipientStatus === "Success";

    await logResult(supabase, txn, memberId, message, delivered ? "sent" : "failed");
    return json({ ok: delivered, provider_response: atResult });
  } catch (err) {
    await logResult(supabase, txn, memberId, message, "failed");
    return json({ ok: false, reason: "provider_request_failed", detail: String(err) }, 200);
  }
});

async function logResult(
  supabase: ReturnType<typeof createClient>,
  txn: TransactionRow,
  memberId: string | null,
  message: string,
  status: "sent" | "failed",
) {
  const { error } = await supabase.from("sms_logs").insert({
    sacco_id: txn.sacco_id,
    member_id: memberId,
    transaction_id: txn.id,
    message,
    trigger_type: txn.type,
    status,
  });
  if (error) {
    // Nothing further to do — this is already the notification path's
    // own error handler. Surface it in the function logs and move on.
    console.error("send-transaction-sms: failed to write sms_logs:", error.message);
  }
}

function toE164Kenya(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.startsWith("254") && digits.length === 12) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 10) return `+254${digits.slice(1)}`;
  if (digits.startsWith("7") && digits.length === 9) return `+254${digits}`;
  if (digits.startsWith("1") && digits.length === 9) return `+254${digits}`; // newer 01xx Safaricom ranges
  return null;
}

function formatKES(amount: number): string {
  return new Intl.NumberFormat("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
