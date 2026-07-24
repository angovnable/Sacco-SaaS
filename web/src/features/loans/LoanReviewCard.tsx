import { useState } from "react";
import { useGuarantors, useReviewLoan } from "./hooks";
import { LOAN_STATUS_LABELS, type LoanWithMember } from "./types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";

export function LoanReviewCard({ loan }: { loan: LoanWithMember }) {
  const reviewLoan = useReviewLoan();
  const { data: guarantors } = useGuarantors(loan.id);

  const [mode, setMode] = useState<"idle" | "approve" | "reject">("idle");
  const [approvedAmount, setApprovedAmount] = useState(String(loan.requested_amount));
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function handleApprove() {
    setError(null);
    const amount = Number(approvedAmount);
    if (!approvedAmount || Number.isNaN(amount) || amount <= 0) {
      setError("Enter an approved amount greater than zero.");
      return;
    }
    try {
      await reviewLoan.mutateAsync({ loanId: loan.id, decision: "approve", approvedAmount: amount });
      setMode("idle");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve this loan.");
    }
  }

  async function handleReject() {
    setError(null);
    if (!reason.trim()) {
      setError("A rejection reason is required.");
      return;
    }
    try {
      await reviewLoan.mutateAsync({ loanId: loan.id, decision: "reject", notes: reason });
      setMode("idle");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject this loan.");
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
          <Badge tone="amber">{LOAN_STATUS_LABELS[loan.status]}</Badge>
        </div>

        <p className="text-lg font-semibold text-slate-900">{formatCurrency(loan.requested_amount)}</p>

        {guarantors && guarantors.length > 0 && (
          <div className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-600">
            Guarantors:{" "}
            {guarantors
              .map((g) => `${g.members?.full_name ?? "Unknown"} (${g.status}, ${formatCurrency(g.amount_guaranteed)})`)
              .join(", ")}
          </div>
        )}

        {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {mode === "idle" && (
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setMode("reject")}>
              Reject
            </Button>
            <Button onClick={() => setMode("approve")}>Approve</Button>
          </div>
        )}

        {mode === "approve" && (
          <div className="space-y-2 rounded-md border border-slate-100 p-3">
            <Label htmlFor={`approved-amount-${loan.id}`}>Approved amount (KES)</Label>
            <Input
              id={`approved-amount-${loan.id}`}
              type="number"
              min="1"
              max={loan.requested_amount}
              step="0.01"
              value={approvedAmount}
              onChange={(e) => setApprovedAmount(e.target.value)}
            />
            <p className="text-xs text-slate-400">
              Can be lowered from the requested amount, but not increased above it.
            </p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setMode("idle")}>
                Cancel
              </Button>
              <Button onClick={handleApprove} disabled={reviewLoan.isPending}>
                {reviewLoan.isPending ? "Approving…" : "Confirm approval"}
              </Button>
            </div>
          </div>
        )}

        {mode === "reject" && (
          <div className="space-y-2 rounded-md border border-slate-100 p-3">
            <Label htmlFor={`reject-reason-${loan.id}`}>Rejection reason</Label>
            <Input
              id={`reject-reason-${loan.id}`}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Insufficient savings history"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setMode("idle")}>
                Cancel
              </Button>
              <Button onClick={handleReject} disabled={reviewLoan.isPending}>
                {reviewLoan.isPending ? "Rejecting…" : "Confirm rejection"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
