import { useState } from "react";
import { useMember } from "@/features/members/hooks";
import { ACCOUNT_TYPE_LABELS } from "@/features/members/types";
import { estimateMonthlyInstallment, generateAmortizationSchedule } from "./amortization";
import { useDisburseLoan } from "./hooks";
import { LOAN_STATUS_LABELS, type LoanWithMember } from "./types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";

export function LoanDisbursementCard({ loan }: { loan: LoanWithMember }) {
  const { data: member } = useMember(loan.member_id);
  const disburseLoan = useDisburseLoan();

  const [accountId, setAccountId] = useState("");
  const [error, setError] = useState<string | null>(null);

  const activeAccounts = member?.savings_accounts.filter((a) => a.status === "active") ?? [];

  const monthlyInstallment = estimateMonthlyInstallment({
    principal: loan.principal,
    annualRatePercent: loan.interest_rate,
    termMonths: loan.term_months,
  });

  async function handleDisburse() {
    setError(null);
    if (!accountId) {
      setError("Choose which savings account receives the funds.");
      return;
    }
    try {
      const schedule = generateAmortizationSchedule({
        principal: loan.principal,
        annualRatePercent: loan.interest_rate,
        termMonths: loan.term_months,
        startDate: new Date(),
      });
      await disburseLoan.mutateAsync({ loanId: loan.id, accountId, schedule });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not disburse this loan.");
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="font-medium text-slate-900">
              {loan.members?.full_name} <span className="text-slate-400">{loan.members?.member_number}</span>
            </p>
            <p className="text-sm text-slate-500">
              {loan.loan_products?.name} · {loan.term_months} months · {loan.interest_rate}% p.a.
            </p>
          </div>
          <Badge tone="slate">{LOAN_STATUS_LABELS[loan.status]}</Badge>
        </div>

        <div className="flex items-baseline gap-4">
          <p className="text-lg font-semibold text-slate-900">{formatCurrency(loan.principal)}</p>
          <p className="text-sm text-slate-500">≈ {formatCurrency(monthlyInstallment)} / month</p>
        </div>

        <div className="space-y-1.5">
          <label className="text-sm font-medium text-slate-700" htmlFor={`disburse-account-${loan.id}`}>
            Disburse into
          </label>
          <select
            id={`disburse-account-${loan.id}`}
            value={accountId}
            onChange={(e) => setAccountId(e.target.value)}
            className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
          >
            <option value="">Select an account…</option>
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {ACCOUNT_TYPE_LABELS[a.account_type]} — balance {formatCurrency(a.balance)}
              </option>
            ))}
          </select>
        </div>

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end">
          <Button onClick={handleDisburse} disabled={disburseLoan.isPending}>
            {disburseLoan.isPending ? "Disbursing…" : "Disburse loan"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
