import { Link } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/format";
import { useAuthStore } from "@/features/auth/store";
import type { AppRole } from "@/lib/permissions";
import { useSaccoDashboardStats } from "@/features/dashboard/hooks";
import { StatCard, StatCardSkeleton } from "@/features/dashboard/components/StatCard";
import {
  TRANSACTION_TYPE_LABELS,
  TRANSACTION_SOURCE_LABELS,
  isCreditType,
  type TransactionType,
} from "@/features/transactions/types";

const TXN_TONE: Record<string, BadgeTone> = {
  deposit: "green",
  loan_disbursement: "green",
  withdrawal: "slate",
  loan_repayment: "slate",
};

interface SaccoDashboardProps {
  /** Which role's rung this route represents — controls which sections/shortcuts show. */
  role: AppRole;
}

/**
 * Shared by /sacco-admin, /treasurer, /loan-officer, and /teller.
 * Every rung sees the same core Sacco health numbers (matches how
 * RLS lets any is_sacco_staff() read financial data); the
 * role-specific sections below just surface the callouts and quick
 * actions each rung acts on day to day.
 */
export function SaccoDashboard({ role }: SaccoDashboardProps) {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const saccoId = activeIdentity?.saccoId ?? null;
  const { data, isLoading, isError, error } = useSaccoDashboardStats(saccoId);

  if (isError) {
    return (
      <Card>
        <CardContent className="p-4 text-sm text-red-600">
          Couldn't load Sacco stats: {(error as Error).message}
        </CardContent>
      </Card>
    );
  }

  const showLoanFocus = role === "sacco_admin" || role === "treasurer" || role === "loan_officer";
  const showAdminExtras = role === "sacco_admin";
  const showTellerShortcuts = role === "sacco_admin" || role === "treasurer" || role === "teller";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">
          {activeIdentity?.saccoName ?? "Sacco"} overview
        </h1>
        <p className="text-sm text-slate-500">
          {activeIdentity?.subdomain && <span>{activeIdentity.subdomain} · </span>}
          Live snapshot of members, savings, and loans.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {isLoading || !data ? (
          <>
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </>
        ) : (
          <>
            <StatCard
              label="Active members"
              value={String(data.member_counts.active)}
              hint={`${data.member_counts.dormant} dormant · ${data.member_counts.exited} exited`}
            />
            <StatCard
              label="Total savings"
              value={formatCurrency(data.total_savings_balance)}
              hint="Across all active accounts"
            />
            <StatCard
              label="Active loan book"
              value={formatCurrency(data.total_active_loan_principal)}
              hint={`${data.loan_counts.active} active · ${data.loan_counts.pending} awaiting review`}
            />
            <StatCard
              label="Portfolio at risk"
              value={formatCurrency(data.overdue_installments.portfolio_at_risk)}
              tone={data.overdue_installments.count > 0 ? "red" : "default"}
              hint={`${data.overdue_installments.count} overdue installment${data.overdue_installments.count === 1 ? "" : "s"}`}
            />
          </>
        )}
      </div>

      {showLoanFocus && data && (data.loan_counts.pending > 0 || data.overdue_installments.count > 0) && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="space-y-1 text-sm text-slate-600">
              {data.loan_counts.pending > 0 && (
                <p>
                  <span className="font-medium text-slate-900">{data.loan_counts.pending}</span> loan
                  {data.loan_counts.pending === 1 ? "" : "s"} pending review
                  {data.loan_counts.approved > 0 && (
                    <span>
                      {" "}
                      · <span className="font-medium text-slate-900">{data.loan_counts.approved}</span> approved,
                      awaiting disbursement
                    </span>
                  )}
                </p>
              )}
              {data.overdue_installments.count > 0 && (
                <p className="text-red-600">
                  {data.overdue_installments.count} overdue installment
                  {data.overdue_installments.count === 1 ? "" : "s"} need follow-up
                </p>
              )}
            </div>
            <Link to="/loans">
              <Button variant="secondary">Go to loans</Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {showTellerShortcuts && data && (data.pending_stk_pushes > 0 || data.recent_sms_failures_7d > 0) && (
        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="space-y-1 text-sm text-slate-600">
              {data.pending_stk_pushes > 0 && (
                <p>
                  <span className="font-medium text-slate-900">{data.pending_stk_pushes}</span> M-Pesa push
                  {data.pending_stk_pushes === 1 ? "" : "es"} awaiting PIN entry
                </p>
              )}
              {data.recent_sms_failures_7d > 0 && (
                <p>
                  <span className="font-medium text-amber-600">{data.recent_sms_failures_7d}</span> SMS
                  notification{data.recent_sms_failures_7d === 1 ? "" : "s"} failed to send in the last 7 days
                </p>
              )}
            </div>
            <Link to="/payments">
              <Button variant="secondary">Go to payments</Button>
            </Link>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle>Recent transactions</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {!data || data.recent_transactions.length === 0 ? (
              <p className="p-4 text-sm text-slate-500">No transactions recorded yet.</p>
            ) : (
              <ul className="divide-y divide-slate-50">
                {data.recent_transactions.map((txn) => (
                  <li key={txn.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <div>
                      <p className="font-medium text-slate-900">{txn.full_name}</p>
                      <p className="text-xs text-slate-400">
                        {txn.member_number} · {TRANSACTION_SOURCE_LABELS[txn.source as keyof typeof TRANSACTION_SOURCE_LABELS] ?? txn.source} · {formatDate(txn.created_at)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={isCreditType(txn.type as TransactionType) ? "font-medium text-green-700" : "font-medium text-slate-700"}>
                        {isCreditType(txn.type as TransactionType) ? "+" : "-"}
                        {formatCurrency(txn.amount)}
                      </p>
                      <Badge tone={TXN_TONE[txn.type] ?? "slate"} className="mt-0.5">
                        {TRANSACTION_TYPE_LABELS[txn.type as keyof typeof TRANSACTION_TYPE_LABELS] ?? txn.type}
                      </Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quick actions</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Link to="/members">
              <Button variant="secondary" className="w-full justify-start">
                Members
              </Button>
            </Link>
            <Link to="/transactions">
              <Button variant="secondary" className="w-full justify-start">
                Record a transaction
              </Button>
            </Link>
            <Link to="/payments">
              <Button variant="secondary" className="w-full justify-start">
                M-Pesa payments
              </Button>
            </Link>
            <Link to="/loans">
              <Button variant="secondary" className="w-full justify-start">
                Loans
              </Button>
            </Link>
            {showAdminExtras && data && (
              <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-400">
                {data.staff_count} active staff member{data.staff_count === 1 ? "" : "s"} at this Sacco
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
