import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAuthStore } from "@/features/auth/store";
import { useMember, useMembers } from "@/features/members/hooks";
import { ACCOUNT_TYPE_LABELS } from "@/features/members/types";
import { useRecentTransactions } from "@/features/transactions/hooks";
import {
  TRANSACTION_SOURCE_LABELS,
  TRANSACTION_TYPE_LABELS,
  isCreditType,
} from "@/features/transactions/types";
import { RecordTransactionForm } from "@/features/transactions/RecordTransactionForm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/format";

export function TransactionsPage() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const saccoId = activeIdentity?.saccoId ?? null;

  const [search, setSearch] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);

  const { data: searchResults, isLoading: searchLoading } = useMembers(
    search.trim() ? saccoId : null,
    { search, status: "active" },
  );
  const { data: selectedMember } = useMember(selectedMemberId ?? undefined);
  const { data: recent, isLoading: recentLoading, isError: recentError } =
    useRecentTransactions(saccoId);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Transactions</h1>
        {activeIdentity?.saccoName && (
          <p className="text-sm text-slate-500">{activeIdentity.saccoName}</p>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Record a deposit or withdrawal</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Input
              placeholder="Search member by name, member #, or phone"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSelectedMemberId(null);
              }}
            />
          </div>

          {search.trim() && !selectedMemberId && (
            <div className="rounded-md border border-slate-100">
              {searchLoading && (
                <p className="p-3 text-sm text-slate-400">Searching…</p>
              )}
              {!searchLoading && searchResults?.length === 0 && (
                <p className="p-3 text-sm text-slate-400">No active members match.</p>
              )}
              {!searchLoading &&
                searchResults?.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMemberId(m.id)}
                    className="flex w-full items-center justify-between border-b border-slate-50 px-3 py-2 text-left text-sm last:border-0 hover:bg-slate-50"
                  >
                    <span className="text-slate-900">{m.full_name}</span>
                    <span className="text-slate-400">
                      {m.member_number} · {m.phone_number}
                    </span>
                  </button>
                ))}
            </div>
          )}

          {selectedMember && (
            <div className="space-y-4 rounded-md border border-slate-100 p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium text-slate-900">{selectedMember.full_name}</p>
                  <p className="text-sm text-slate-500">{selectedMember.member_number}</p>
                </div>
                <div className="flex items-center gap-3">
                  <Link
                    to="/members/$memberId"
                    params={{ memberId: selectedMember.id }}
                    className="text-sm text-brand-700 hover:underline"
                  >
                    View member
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMemberId(null);
                      setSearch("");
                    }}
                    className="text-sm text-slate-500 hover:text-slate-700"
                  >
                    Change
                  </button>
                </div>
              </div>

              {selectedMember.savings_accounts.length === 0 && (
                <p className="text-sm text-slate-400">
                  This member has no savings accounts yet — open one from their profile first.
                </p>
              )}

              {selectedMember.savings_accounts
                .filter((a) => a.status === "active")
                .map((a) => (
                  <RecordTransactionForm
                    key={a.id}
                    accountId={a.id}
                    accountLabel={ACCOUNT_TYPE_LABELS[a.account_type]}
                    currentBalance={a.balance}
                  />
                ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent transactions</CardTitle>
        </CardHeader>
        <CardContent>
          {recentLoading && <p className="py-6 text-center text-sm text-slate-400">Loading…</p>}
          {recentError && (
            <p className="py-6 text-center text-sm text-red-600">
              Could not load recent transactions.
            </p>
          )}
          {!recentLoading && !recentError && recent?.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-400">No transactions yet.</p>
          )}
          {!recentLoading && !recentError && recent && recent.length > 0 && (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 font-medium">Member</th>
                  <th className="pb-2 font-medium">Account</th>
                  <th className="pb-2 font-medium">Type</th>
                  <th className="pb-2 font-medium">Source</th>
                  <th className="pb-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((t) => (
                  <tr key={t.id} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 pr-4 text-slate-500">
                      {new Date(t.created_at).toLocaleString("en-KE", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </td>
                    <td className="py-2 pr-4 text-slate-900">
                      {t.savings_accounts?.members?.full_name ?? "—"}
                      <span className="ml-1 text-slate-400">
                        {t.savings_accounts?.members?.member_number}
                      </span>
                    </td>
                    <td className="py-2 pr-4 text-slate-600">
                      {t.savings_accounts ? ACCOUNT_TYPE_LABELS[t.savings_accounts.account_type as keyof typeof ACCOUNT_TYPE_LABELS] ?? t.savings_accounts.account_type : "—"}
                    </td>
                    <td className="py-2 pr-4">
                      <Badge tone={isCreditType(t.type) ? "green" : "amber"}>
                        {TRANSACTION_TYPE_LABELS[t.type]}
                      </Badge>
                    </td>
                    <td className="py-2 pr-4 text-slate-600">
                      {TRANSACTION_SOURCE_LABELS[t.source]}
                    </td>
                    <td className="py-2 text-right font-medium text-slate-900">
                      {isCreditType(t.type) ? "+" : "−"}
                      {formatCurrency(t.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
