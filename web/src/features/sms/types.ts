export type SmsTriggerType =
  | "deposit"
  | "withdrawal"
  | "loan_repayment"
  | "loan_due"
  | "loan_overdue";

export type SmsStatus = "sent" | "failed";

export interface SmsLog {
  id: string;
  sacco_id: string;
  member_id: string | null;
  transaction_id: string | null;
  message: string;
  trigger_type: SmsTriggerType;
  status: SmsStatus;
  sent_at: string;
}

export const SMS_TRIGGER_LABELS: Record<SmsTriggerType, string> = {
  deposit: "Deposit",
  withdrawal: "Withdrawal",
  loan_repayment: "Loan Repayment",
  loan_due: "Loan Due",
  loan_overdue: "Loan Overdue",
};
