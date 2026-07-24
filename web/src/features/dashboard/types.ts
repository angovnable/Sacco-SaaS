/** Shapes returned by the get_*_dashboard_stats() RPCs — see migration 20260722000016. */

export interface PlatformSaccoSummary {
  id: string;
  name: string;
  subdomain: string;
  status: "trial" | "active" | "suspended";
  billing_tier: "starter" | "growth" | "enterprise";
  created_at: string;
  member_count: number;
}

export interface PlatformDashboardStats {
  sacco_counts: {
    total: number;
    trial: number;
    active: number;
    suspended: number;
  };
  total_members: number;
  total_savings_balance: number;
  loan_counts: {
    pending: number;
    active: number;
    defaulted: number;
  };
  total_active_loan_principal: number;
  recent_saccos: PlatformSaccoSummary[];
}

export interface SaccoRecentTransaction {
  id: string;
  type: string;
  amount: number;
  source: string;
  created_at: string;
  account_type: string;
  full_name: string;
  member_number: string;
}

export interface SaccoDashboardStats {
  member_counts: {
    total: number;
    active: number;
    dormant: number;
    exited: number;
  };
  total_savings_balance: number;
  loan_counts: {
    pending: number;
    approved: number;
    active: number;
    completed: number;
    defaulted: number;
  };
  total_active_loan_principal: number;
  overdue_installments: {
    count: number;
    portfolio_at_risk: number;
  };
  pending_stk_pushes: number;
  recent_sms_failures_7d: number;
  staff_count: number;
  recent_transactions: SaccoRecentTransaction[];
}

export interface MemberSavingsAccountSummary {
  id: string;
  account_type: string;
  balance: number;
  status: string;
}

export interface MemberActiveLoanSummary {
  id: string;
  principal: number;
  approved_amount: number | null;
  status: string;
  term_months: number;
  disbursed_at: string | null;
  created_at: string;
}

export interface MemberNextInstallment {
  due_date: string;
  amount_due: number;
  amount_paid: number;
}

export interface MemberDashboardStats {
  total_savings_balance: number;
  accounts: MemberSavingsAccountSummary[];
  active_loans: MemberActiveLoanSummary[];
  next_installment_due: MemberNextInstallment | null;
}
