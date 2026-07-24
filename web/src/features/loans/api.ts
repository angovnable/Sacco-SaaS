import { supabase } from "@/lib/supabase";
import type {
  DisburseLoanInput,
  Loan,
  LoanGuarantor,
  LoanProduct,
  LoanRepaymentScheduleRow,
  LoanWithMember,
  RecordLoanRepaymentInput,
  RequestLoanInput,
  ReviewLoanInput,
} from "./types";

export async function listLoanProducts(saccoId: string): Promise<LoanProduct[]> {
  const { data, error } = await supabase
    .from("loan_products")
    .select("*")
    .eq("sacco_id", saccoId)
    .eq("status", "active")
    .order("name");
  if (error) throw error;
  return data as LoanProduct[];
}

/** Sacco-wide loans in a given status (or several), newest first, joined through for display. */
export async function listLoans(saccoId: string, statuses: string[]): Promise<LoanWithMember[]> {
  const { data, error } = await supabase
    .from("loans")
    .select("*, members(full_name, member_number), loan_products(name)")
    .eq("sacco_id", saccoId)
    .in("status", statuses)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data as unknown as LoanWithMember[];
}

export async function getLoan(loanId: string): Promise<LoanWithMember> {
  const { data, error } = await supabase
    .from("loans")
    .select("*, members(full_name, member_number), loan_products(name)")
    .eq("id", loanId)
    .single();
  if (error) throw error;
  return data as unknown as LoanWithMember;
}

export async function listRepaymentSchedule(loanId: string): Promise<LoanRepaymentScheduleRow[]> {
  const { data, error } = await supabase
    .from("loan_repayment_schedule")
    .select("*")
    .eq("loan_id", loanId)
    .order("installment_number");
  if (error) throw error;
  return data as LoanRepaymentScheduleRow[];
}

export async function listGuarantors(loanId: string): Promise<LoanGuarantor[]> {
  const { data, error } = await supabase
    .from("loan_guarantors")
    .select("*, members(full_name, member_number)")
    .eq("loan_id", loanId);
  if (error) throw error;
  return data as unknown as LoanGuarantor[];
}

export async function requestLoan(input: RequestLoanInput): Promise<{ id: string }> {
  const { data, error } = await supabase.rpc("request_loan", {
    p_member_id: input.memberId,
    p_loan_product_id: input.loanProductId,
    p_principal: input.principal,
    p_term_months: input.termMonths,
    p_guarantor_member_ids: input.guarantorMemberIds?.length ? input.guarantorMemberIds : null,
  });
  if (error) throw error;
  return data as { id: string };
}

export async function reviewLoan(input: ReviewLoanInput): Promise<{ id: string; status: string }> {
  const { data, error } = await supabase.rpc("review_loan", {
    p_loan_id: input.loanId,
    p_decision: input.decision,
    p_approved_amount: input.approvedAmount ?? null,
    p_notes: input.notes ?? null,
  });
  if (error) throw error;
  return data as { id: string; status: string };
}

export async function disburseLoan(input: DisburseLoanInput): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc("disburse_loan", {
    p_loan_id: input.loanId,
    p_account_id: input.accountId,
    p_schedule: input.schedule,
  });
  if (error) throw error;
  return data as Record<string, unknown>;
}

export async function recordLoanRepayment(input: RecordLoanRepaymentInput): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.rpc("record_loan_repayment", {
    p_loan_id: input.loanId,
    p_account_id: input.accountId,
    p_amount: input.amount,
    p_source: input.source ?? "cash",
  });
  if (error) throw error;
  return data as Record<string, unknown>;
}

export type { Loan };
