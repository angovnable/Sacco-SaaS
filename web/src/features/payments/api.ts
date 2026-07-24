import { supabase } from "@/lib/supabase";
import type {
  InitiateStkPushInput,
  InitiateStkPushResult,
  MpesaTransaction,
  StkPushRequest,
  StkPushRequestWithMember,
} from "./types";

/**
 * Creates a pending mpesa_stk_requests row via the
 * initiate_mpesa_stk_push() RPC — see migration 20260722000014. The
 * actual push to the member's phone happens asynchronously (DB
 * trigger -> mpesa-stk-dispatch Edge Function), so this only ever
 * returns the initial 'pending' state; poll useStkPushStatus() for
 * the outcome.
 */
export async function initiateStkPush(input: InitiateStkPushInput): Promise<InitiateStkPushResult> {
  const { data, error } = await supabase.rpc("initiate_mpesa_stk_push", {
    p_account_id: input.accountId,
    p_phone_number: input.phoneNumber,
    p_amount: input.amount,
  });
  if (error) throw error;
  return data as InitiateStkPushResult;
}

/** Single request's current status, for polling after initiation. */
export async function getStkPushRequest(requestId: string): Promise<StkPushRequest> {
  const { data, error } = await supabase
    .from("mpesa_stk_requests")
    .select("*")
    .eq("id", requestId)
    .single();
  if (error) throw error;
  return data as StkPushRequest;
}

/** Sacco-wide recent STK push attempts, joined through to the member, for the payments feed. */
export async function listRecentStkRequests(
  saccoId: string,
  limit = 25,
): Promise<StkPushRequestWithMember[]> {
  const { data, error } = await supabase
    .from("mpesa_stk_requests")
    .select("*, members(full_name, member_number)")
    .eq("sacco_id", saccoId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as unknown as StkPushRequestWithMember[];
}

/** Sacco-wide recent M-Pesa callback log (both matched and failed), for reconciliation visibility. */
export async function listRecentMpesaTransactions(
  saccoId: string,
  limit = 25,
): Promise<MpesaTransaction[]> {
  const { data, error } = await supabase
    .from("mpesa_transactions")
    .select("id, sacco_id, member_id, mpesa_receipt, amount, phone_number, matched_transaction_id, stk_request_id, status, created_at")
    .eq("sacco_id", saccoId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as MpesaTransaction[];
}
