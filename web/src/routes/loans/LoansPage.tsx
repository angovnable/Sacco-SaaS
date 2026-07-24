import { useState, type ReactNode } from "react";
import { useAuthStore } from "@/features/auth/store";
import { useLoans } from "@/features/loans/hooks";
import { RequestLoanForm } from "@/features/loans/RequestLoanForm";
import { LoanReviewCard } from "@/features/loans/LoanReviewCard";
import { LoanDisbursementCard } from "@/features/loans/LoanDisbursementCard";
import { LoanRepaymentCard } from "@/features/loans/LoanRepaymentCard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Tab = "request" | "pending" | "approved" | "active" | "history";

const TABS: { id: Tab; label: string }[] = [
  { id: "request", label: "New request" },
  { id: "pending", label: "Pending review" },
  { id: "approved", label: "Approved · disburse" },
  { id: "active", label: "Active · repayments" },
  { id: "history", label: "History" },
];

export function LoansPage() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const saccoId = activeIdentity?.saccoId ?? null;
  const [tab, setTab] = useState<Tab>("request");

  const pending = useLoans(tab === "pending" ? saccoId : null, ["pending"]);
  const approved = useLoans(tab === "approved" ? saccoId : null, ["approved"]);
  const active = useLoans(tab === "active" ? saccoId : null, ["active"]);
  const history = useLoans(tab === "history" ? saccoId : null, ["completed", "rejected", "defaulted"]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Loans</h1>
        {activeIdentity?.saccoName && <p className="text-sm text-slate-500">{activeIdentity.saccoName}</p>}
      </div>

      <div className="flex gap-1 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`rounded-t-md px-3 py-2 text-sm font-medium ${
              tab === t.id
                ? "border-b-2 border-brand-600 text-brand-700"
                : "text-slate-500 hover:text-slate-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "request" && (
        <Card>
          <CardHeader>
            <CardTitle>Request a loan</CardTitle>
          </CardHeader>
          <CardContent>
            <RequestLoanForm />
          </CardContent>
        </Card>
      )}

      {tab === "pending" && (
        <LoanList
          isLoading={pending.isLoading}
          isError={pending.isError}
          loans={pending.data}
          emptyMessage="No loan requests awaiting review."
          renderCard={(loan) => <LoanReviewCard key={loan.id} loan={loan} />}
        />
      )}

      {tab === "approved" && (
        <LoanList
          isLoading={approved.isLoading}
          isError={approved.isError}
          loans={approved.data}
          emptyMessage="No approved loans waiting to be disbursed."
          renderCard={(loan) => <LoanDisbursementCard key={loan.id} loan={loan} />}
        />
      )}

      {tab === "active" && (
        <LoanList
          isLoading={active.isLoading}
          isError={active.isError}
          loans={active.data}
          emptyMessage="No active loans."
          renderCard={(loan) => <LoanRepaymentCard key={loan.id} loan={loan} />}
        />
      )}

      {tab === "history" && (
        <LoanList
          isLoading={history.isLoading}
          isError={history.isError}
          loans={history.data}
          emptyMessage="No completed, rejected, or defaulted loans yet."
          renderCard={(loan) => (
            <Card key={loan.id}>
              <CardContent className="flex items-center justify-between pt-4 text-sm">
                <div>
                  <p className="font-medium text-slate-900">
                    {loan.members?.full_name} <span className="text-slate-400">{loan.members?.member_number}</span>
                  </p>
                  <p className="text-slate-500">{loan.loan_products?.name}</p>
                </div>
                <p className="capitalize text-slate-600">{loan.status}</p>
              </CardContent>
            </Card>
          )}
        />
      )}
    </div>
  );
}

function LoanList<T>({
  isLoading,
  isError,
  loans,
  emptyMessage,
  renderCard,
}: {
  isLoading: boolean;
  isError: boolean;
  loans: T[] | undefined;
  emptyMessage: string;
  renderCard: (loan: T) => ReactNode;
}) {
  if (isLoading) return <p className="py-6 text-center text-sm text-slate-400">Loading…</p>;
  if (isError) return <p className="py-6 text-center text-sm text-red-600">Could not load loans.</p>;
  if (!loans || loans.length === 0) {
    return <p className="py-6 text-center text-sm text-slate-400">{emptyMessage}</p>;
  }
  return <div className="space-y-3">{loans.map(renderCard)}</div>;
}
