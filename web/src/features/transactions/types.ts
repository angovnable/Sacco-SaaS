export type TransactionType =
  | "deposit"
  | "withdrawal"
  | "loan_disbursement"
  | "loan_repayment";

/** Types postable via record_manual_transaction() — see migration 20260722000012. */
export type ManualTransactionType = "deposit" | "withdrawal";

export type TransactionSource = "mpesa" | "cash" | "bank" | "system";

/** Sources postable via record_manual_transaction(). */
export type ManualTransactionSource = "cash" | "bank";

export interface Transaction {
  id: string;
  sacco_id: string;
  account_id: string;
  type: TransactionType;
  amount: number;
  balance_after: number | null;
  reference: string | null;
  source: TransactionSource;
  initiated_by: string | null;
  created_at: string;
}

/** transactions row joined through savings_accounts → members, for feed views. */
export interface TransactionWithMember extends Transaction {
  savings_accounts: {
    account_type: string;
    members: {
      full_name: string;
      member_number: string;
    } | null;
  } | null;
}

export interface RecordManualTransactionInput {
  accountId: string;
  type: ManualTransactionType;
  amount: number;
  source: ManualTransactionSource;
  reference?: string;
}

export interface RecordManualTransactionResult {
  transaction_id: string;
  account_id: string;
  type: ManualTransactionType;
  amount: number;
  source: ManualTransactionSource;
  balance_after: number;
}

export const TRANSACTION_TYPE_LABELS: Record<TransactionType, string> = {
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  loan_disbursement: "Loan Disbursement",
  loan_repayment: "Loan Repayment",
};

export const TRANSACTION_SOURCE_LABELS: Record<TransactionSource, string> = {
  mpesa: "M-Pesa",
  cash: "Cash",
  bank: "Bank",
  system: "System",
};

/** Sign convention mirrored from fn_transactions_apply(): deposits/disbursements add funds, withdrawals/repayments remove them. */
export function isCreditType(type: TransactionType): boolean {
  return type === "deposit" || type === "loan_disbursement";
}
