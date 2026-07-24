export type LoanStatus = "pending" | "approved" | "rejected" | "active" | "completed" | "defaulted";

export type ScheduleInstallmentStatus = "upcoming" | "due" | "paid" | "overdue";

export type GuarantorStatus = "pending" | "accepted" | "declined";

/** public.loan_products row. */
export interface LoanProduct {
  id: string;
  sacco_id: string;
  name: string;
  interest_rate: number;
  interest_method: "reducing_balance";
  max_multiplier: number;
  max_term_months: number;
  status: "active" | "retired";
}

/** public.loans row — see migrations 20260722000006/000015. */
export interface Loan {
  id: string;
  sacco_id: string;
  member_id: string;
  loan_product_id: string;
  principal: number;
  requested_amount: number;
  approved_amount: number | null;
  interest_rate: number;
  interest_method: "reducing_balance";
  term_months: number;
  status: LoanStatus;
  approved_by: string | null;
  rejection_reason: string | null;
  reviewed_at: string | null;
  disbursed_at: string | null;
  disbursement_transaction_id: string | null;
  disbursement_account_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface LoanWithMember extends Loan {
  members: {
    full_name: string;
    member_number: string;
  } | null;
  loan_products: {
    name: string;
  } | null;
}

export interface LoanRepaymentScheduleRow {
  id: string;
  loan_id: string;
  installment_number: number;
  due_date: string;
  principal_due: number;
  interest_due: number;
  amount_due: number;
  amount_paid: number;
  status: ScheduleInstallmentStatus;
}

export interface LoanGuarantor {
  id: string;
  loan_id: string;
  guarantor_member_id: string;
  amount_guaranteed: number;
  status: GuarantorStatus;
  members: {
    full_name: string;
    member_number: string;
  } | null;
}

export interface RequestLoanInput {
  memberId: string;
  loanProductId: string;
  principal: number;
  termMonths: number;
  guarantorMemberIds?: string[];
}

export interface ReviewLoanInput {
  loanId: string;
  decision: "approve" | "reject";
  approvedAmount?: number;
  notes?: string;
}

export interface DisburseLoanInput {
  loanId: string;
  accountId: string;
  schedule: {
    installment_number: number;
    due_date: string;
    principal_due: number;
    interest_due: number;
    amount_due: number;
  }[];
}

export interface RecordLoanRepaymentInput {
  loanId: string;
  accountId: string;
  amount: number;
  source?: "cash" | "bank";
}

export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  pending: "Pending review",
  approved: "Approved · awaiting disbursement",
  rejected: "Rejected",
  active: "Active",
  completed: "Completed",
  defaulted: "Defaulted",
};

export const SCHEDULE_STATUS_LABELS: Record<ScheduleInstallmentStatus, string> = {
  upcoming: "Upcoming",
  due: "Due",
  paid: "Paid",
  overdue: "Overdue",
};
