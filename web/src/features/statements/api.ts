import { supabase } from "@/lib/supabase";
import type { Transaction } from "@/features/transactions/types";
import type { AccountStatementData, SaccoLetterhead, StatementPeriod } from "./types";

export async function getSaccoLetterhead(saccoId: string): Promise<SaccoLetterhead> {
  const { data, error } = await supabase
    .from("saccos")
    .select("id, name, registration_number")
    .eq("id", saccoId)
    .single();
  if (error) throw error;
  return data as SaccoLetterhead;
}

/**
 * The account's running balance immediately before the statement
 * period starts. `balance_after` is already the ledger's
 * trigger-derived value (fn_transactions_apply), so this is a plain
 * "most recent row before the cutoff" lookup rather than a sum of
 * historical amounts. An account with no prior transactions opens at 0.
 */
async function getOpeningBalance(accountId: string, startDate: string): Promise<number> {
  const { data, error } = await supabase
    .from("transactions")
    .select("balance_after")
    .eq("account_id", accountId)
    .lt("created_at", `${startDate}T00:00:00`)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data?.balance_after ?? 0;
}

/** All transactions within the period, oldest first (statement reading order). */
async function listTransactionsInPeriod(
  accountId: string,
  startDate: string,
  endDate: string,
): Promise<Transaction[]> {
  const { data, error } = await supabase
    .from("transactions")
    .select("*")
    .eq("account_id", accountId)
    .gte("created_at", `${startDate}T00:00:00`)
    .lt("created_at", `${endDate}T23:59:59.999`)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data as Transaction[];
}

export async function getAccountStatement(
  accountId: string,
  period: StatementPeriod,
): Promise<AccountStatementData> {
  const [openingBalance, transactions] = await Promise.all([
    getOpeningBalance(accountId, period.startDate),
    listTransactionsInPeriod(accountId, period.startDate, period.endDate),
  ]);

  const closingBalance =
    transactions.length > 0
      ? (transactions[transactions.length - 1].balance_after ?? openingBalance)
      : openingBalance;

  return {
    period,
    openingBalance,
    closingBalance,
    transactions,
    generatedAt: new Date().toISOString(),
  };
}
