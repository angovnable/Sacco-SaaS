import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/format";
import { useAuthStore } from "@/features/auth/store";
import { useMemberDashboardStats } from "@/features/dashboard/hooks";
import { StatCard, StatCardSkeleton } from "@/features/dashboard/components/StatCard";
import { ACCOUNT_TYPE_LABELS, type AccountType } from "@/features/members/types";
import { LOAN_STATUS_LABELS, type LoanStatus } from "@/features/loans/types";

const LOAN_STATUS_TONE: Record<LoanStatus, BadgeTone> = {
  pending: "amber",
  approved: "amber",
  active: "green",
  completed: "slate",
  rejected: "red",
  defaulted: "red",
};

/** Self-service view for a member identity — own balances, own loans, own next payment due. */
export function MemberDashboard() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const memberId = activeIdentity?.memberId ?? null;
  const { data, isLoading, isError, error } = useMemberDashboardStats(memberId);

  if (isError) {
    return (
      <Card>
        <CardContent className="p-4 text-sm text-red-600">
          Couldn't load your account: {(error as Error).message}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Welcome back</h1>
        <p className="text-sm text-slate-500">{activeIdentity?.saccoName}</p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {isLoading || !data ? (
          <>
            <StatCardSkeleton />
            <StatCardSkeleton />
          </>
        ) : (
          <>
            <StatCard label="Total savings" value={formatCurrency(data.total_savings_balance)} hint="All accounts combined" />
            {data.next_installment_due ? (
              <StatCard
                label="Next loan payment"
                value={formatCurrency(data.next_installment_due.amount_due - data.next_installment_due.amount_paid)}
                hint={`Due ${formatDate(data.next_installment_due.due_date)}`}
                tone="amber"
              />
            ) : (
              <StatCard label="Next loan payment" value="None due" hint="No outstanding installments" />
            )}
          </>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Your savings accounts</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {!data || data.accounts.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No savings accounts yet.</p>
          ) : (
            <ul className="divide-y divide-slate-50">
              {data.accounts.map((account) => (
                <li key={account.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <span className="text-slate-700">
                    {ACCOUNT_TYPE_LABELS[account.account_type as AccountType] ?? account.account_type}
                  </span>
                  <span className="font-medium text-slate-900">{formatCurrency(account.balance)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Your loans</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {!data || data.active_loans.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No pending or active loans.</p>
          ) : (
            <ul className="divide-y divide-slate-50">
              {data.active_loans.map((loan) => (
                <li key={loan.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                  <div>
                    <p className="font-medium text-slate-900">
                      {formatCurrency(loan.approved_amount ?? loan.principal)}
                    </p>
                    <p className="text-xs text-slate-400">
                      {loan.term_months} months · requested {formatDate(loan.created_at)}
                    </p>
                  </div>
                  <Badge tone={LOAN_STATUS_TONE[loan.status as LoanStatus]}>
                    {LOAN_STATUS_LABELS[loan.status as LoanStatus] ?? loan.status}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
