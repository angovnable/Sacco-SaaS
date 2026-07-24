import type { Transaction } from "@/features/transactions/types";

/**
 * Minimal Sacco letterhead fields for the statement header. Fetched
 * directly from `saccos` (RLS: saccos_staff_select / saccos_member_select
 * already cover this — no new policy needed).
 */
export interface SaccoLetterhead {
  id: string;
  name: string;
  registration_number: string | null;
}

export interface StatementPeriod {
  /** Inclusive, YYYY-MM-DD. */
  startDate: string;
  /** Inclusive, YYYY-MM-DD. */
  endDate: string;
}

/**
 * Everything needed to render one account's statement. `openingBalance`
 * is the account's `balance_after` from the last transaction strictly
 * before `period.startDate` (0 if the account had no transactions yet
 * at that point) — never recomputed by summing amounts, since
 * `balance_after` is already the trigger-derived source of truth (see
 * migration 20260722000005).
 */
export interface AccountStatementData {
  period: StatementPeriod;
  openingBalance: number;
  closingBalance: number;
  transactions: Transaction[];
  generatedAt: string;
}
