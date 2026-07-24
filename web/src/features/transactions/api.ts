import { supabase } from "@/lib/supabase";
import type {
  RecordManualTransactionInput,
  RecordManualTransactionResult,
  Transaction,
  TransactionWithMember,
} from "./types";

/**
 * Posts a manual (cash/bank) deposit or withdrawal via the
 * record_manual_transaction() RPC — see migration 20260722000012.
 * Doing this as an RPC (rather than a plain insert into
 * `transactions`) keeps the deposit/withdrawal-only restriction,
 * account-status check, and readable insufficient-balance message
 * server-side rather than duplicated in the client.
 */
export async function recordManualTransaction(
  input: RecordManualTransactionInput,
): Promise<RecordManualTransactionResult> {
  const { data, error } = await supabase.rpc("record_manual_transaction", {
    p_account_id: input.accountId,
    p_type: input.type,
    p_amount: input.amount,
    p_source: input.source,
    p_reference: input.reference || null,
  });
  if (error) throw error;
  return data as RecordManualTransactionResult;
}

/** Full history for a single savings account, most recent first. */
export async function listAccountTransactions(
  accountId: string,
  limit = 25,
): Promise<Transaction[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("account_id", accountId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as Transaction[];
}

/** Sacco-wide recent transaction feed (for the teller/treasurer register), joined through to the member. */
export async function listRecentTransactions(
  saccoId: string,
  limit = 25,
): Promise<TransactionWithMember[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select("*, savings_accounts(account_type, members(full_name, member_number))")
    .eq("sacco_id", saccoId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as unknown as TransactionWithMember[];
}
