import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAuthStore } from "@/features/auth/store";
import { useMember, useMembers } from "@/features/members/hooks";
import { ACCOUNT_TYPE_LABELS } from "@/features/members/types";
import { StkPushForm } from "@/features/payments/StkPushForm";
import { useRecentMpesaTransactions, useRecentStkRequests } from "@/features/payments/hooks";
import {
  MPESA_TRANSACTION_STATUS_LABELS,
  STK_STATUS_LABELS,
  type StkRequestStatus,
} from "@/features/payments/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/format";

const STK_STATUS_TONE: Record<StkRequestStatus, BadgeTone> = {
  pending: "amber",
  completed: "green",
  failed: "red",
  dispatch_failed: "red",
};

export function PaymentsPage() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const saccoId = activeIdentity?.saccoId ?? null;

  const [search, setSearch] = useState("");
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);

  const { data: searchResults, isLoading: searchLoading } = useMembers(
    search.trim() ? saccoId : null,
    { search, status: "active" },
  );
  const { data: selectedMember } = useMember(selectedMemberId ?? undefined);

  const { data: recentRequests, isLoading: requestsLoading, isError: requestsError } =
    useRecentStkRequests(saccoId);
  const { data: recentMpesa, isLoading: mpesaLoading, isError: mpesaError } =
    useRecentMpesaTransactions(saccoId);

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">M-Pesa Payments</h1>
        {activeIdentity?.saccoName && (
          <p className="text-sm text-slate-500">{activeIdentity.saccoName}</p>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Send an STK push</CardTitle>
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
              {searchLoading && <p className="p-3 text-sm text-slate-400">Searching…</p>}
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
                  <StkPushForm
                    key={a.id}
                    accountId={a.id}
                    accountLabel={ACCOUNT_TYPE_LABELS[a.account_type]}
                    currentBalance={a.balance}
                    defaultPhoneNumber={selectedMember.phone_number}
                  />
                ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent STK push attempts</CardTitle>
        </CardHeader>
        <CardContent>
          {requestsLoading && <p className="py-6 text-center text-sm text-slate-400">Loading…</p>}
          {requestsError && (
            <p className="py-6 text-center text-sm text-red-600">Could not load recent requests.</p>
          )}
          {!requestsLoading && !requestsError && recentRequests?.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-400">No M-Pesa pushes sent yet.</p>
          )}
          {!requestsLoading && !requestsError && recentRequests && recentRequests.length > 0 && (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 font-medium">Member</th>
                  <th className="pb-2 font-medium">Phone</th>
                  <th className="pb-2 font-medium">Status</th>
                  <th className="pb-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {recentRequests.map((r) => (
                  <tr key={r.id} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 pr-4 text-slate-500">
                      {new Date(r.created_at).toLocaleString("en-KE", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </td>
                    <td className="py-2 pr-4 text-slate-900">
                      {r.members?.full_name ?? "—"}
                      <span className="ml-1 text-slate-400">{r.members?.member_number}</span>
                    </td>
                    <td className="py-2 pr-4 text-slate-600">{r.phone_number}</td>
                    <td className="py-2 pr-4">
                      <Badge tone={STK_STATUS_TONE[r.status]}>{STK_STATUS_LABELS[r.status]}</Badge>
                    </td>
                    <td className="py-2 text-right font-medium text-slate-900">
                      {formatCurrency(r.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent M-Pesa callbacks</CardTitle>
        </CardHeader>
        <CardContent>
          {mpesaLoading && <p className="py-6 text-center text-sm text-slate-400">Loading…</p>}
          {mpesaError && (
            <p className="py-6 text-center text-sm text-red-600">Could not load M-Pesa activity.</p>
          )}
          {!mpesaLoading && !mpesaError && recentMpesa?.length === 0 && (
            <p className="py-6 text-center text-sm text-slate-400">No M-Pesa callbacks yet.</p>
          )}
          {!mpesaLoading && !mpesaError && recentMpesa && recentMpesa.length > 0 && (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 font-medium">Receipt</th>
                  <th className="pb-2 font-medium">Phone</th>
                  <th className="pb-2 font-medium">Status</th>
                  <th className="pb-2 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {recentMpesa.map((t) => (
                  <tr key={t.id} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 pr-4 text-slate-500">
                      {new Date(t.created_at).toLocaleString("en-KE", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </td>
                    <td className="py-2 pr-4 font-mono text-xs text-slate-600">
                      {t.mpesa_receipt.startsWith("FAILED-") ? "—" : t.mpesa_receipt}
                    </td>
                    <td className="py-2 pr-4 text-slate-600">{t.phone_number}</td>
                    <td className="py-2 pr-4">
                      <Badge tone={t.status === "matched" ? "green" : t.status === "failed" ? "red" : "amber"}>
                        {MPESA_TRANSACTION_STATUS_LABELS[t.status]}
                      </Badge>
                    </td>
                    <td className="py-2 text-right font-medium text-slate-900">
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
