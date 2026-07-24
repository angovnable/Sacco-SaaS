import { useState } from "react";
import { useMember } from "@/features/members/hooks";
import { ACCOUNT_TYPE_LABELS } from "@/features/members/types";
import { useRecordLoanRepayment, useRepaymentSchedule } from "./hooks";
import { SCHEDULE_STATUS_LABELS, type LoanWithMember, type ScheduleInstallmentStatus } from "./types";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency } from "@/lib/format";

const SCHEDULE_TONE: Record<ScheduleInstallmentStatus, BadgeTone> = {
  upcoming: "slate",
  due: "amber",
  paid: "green",
  overdue: "red",
};

export function LoanRepaymentCard({ loan }: { loan: LoanWithMember }) {
  const { data: member } = useMember(loan.member_id);
  const { data: schedule } = useRepaymentSchedule(loan.id);
  const recordRepayment = useRecordLoanRepayment();

  const [showForm, setShowForm] = useState(false);
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState<"cash" | "bank">("cash");
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const activeAccounts = member?.savings_accounts.filter((a) => a.status === "active") ?? [];
  const outstanding = schedule?.reduce((sum, row) => sum + (row.amount_due - row.amount_paid), 0) ?? 0;

  async function handleSubmit() {
    setError(null);
    setSuccessMessage(null);
    const parsedAmount = Number(amount);
    if (!accountId) {
      setError("Choose which account the payment came into.");
      return;
    }
    if (!amount || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setError("Enter an amount greater than zero.");
      return;
    }
    try {
      const result = await recordRepayment.mutateAsync({ loanId: loan.id, accountId, amount: parsedAmount, source });
      setSuccessMessage(
        result.loan_status === "completed"
          ? "Payment recorded — loan fully repaid!"
          : `Payment recorded. Remaining balance: ${formatCurrency(Number(result.remaining_outstanding))}.`,
      );
      setAmount("");
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record this repayment.");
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
              {loan.loan_products?.name} · {formatCurrency(loan.principal)} over {loan.term_months} months
            </p>
          </div>
          <p className="text-sm font-medium text-slate-900">
            Outstanding: <span className="text-brand-700">{formatCurrency(outstanding)}</span>
          </p>
        </div>

        {schedule && schedule.length > 0 && (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                <th className="pb-2 font-medium">#</th>
                <th className="pb-2 font-medium">Due</th>
                <th className="pb-2 text-right font-medium">Due amount</th>
                <th className="pb-2 text-right font-medium">Paid</th>
                <th className="pb-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {schedule.map((row) => (
                <tr key={row.id} className="border-b border-slate-50 last:border-0">
                  <td className="py-1.5 pr-2 text-slate-500">{row.installment_number}</td>
                  <td className="py-1.5 pr-2 text-slate-600">{row.due_date}</td>
                  <td className="py-1.5 pr-2 text-right text-slate-900">{formatCurrency(row.amount_due)}</td>
                  <td className="py-1.5 pr-2 text-right text-slate-600">{formatCurrency(row.amount_paid)}</td>
                  <td className="py-1.5">
                    <Badge tone={SCHEDULE_TONE[row.status]}>{SCHEDULE_STATUS_LABELS[row.status]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {successMessage && (
          <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">{successMessage}</p>
        )}

        {!showForm && (
          <div className="flex justify-end">
            <Button onClick={() => setShowForm(true)}>Record repayment</Button>
          </div>
        )}

        {showForm && (
          <div className="space-y-3 rounded-md border border-slate-100 p-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor={`repay-account-${loan.id}`}>Received into</Label>
                <select
                  id={`repay-account-${loan.id}`}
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
              <div className="space-y-1.5">
                <Label htmlFor={`repay-source-${loan.id}`}>Source</Label>
                <select
                  id={`repay-source-${loan.id}`}
                  value={source}
                  onChange={(e) => setSource(e.target.value as "cash" | "bank")}
                  className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                >
                  <option value="cash">Cash</option>
                  <option value="bank">Bank</option>
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`repay-amount-${loan.id}`}>Amount (KES)</Label>
              <Input
                id={`repay-amount-${loan.id}`}
                type="number"
                min="1"
                step="0.01"
                max={outstanding || undefined}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button onClick={handleSubmit} disabled={recordRepayment.isPending}>
                {recordRepayment.isPending ? "Recording…" : "Record payment"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
