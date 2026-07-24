import { useEffect, useState } from "react";
import { useParams, useNavigate } from "@tanstack/react-router";
import {
  useCreateSavingsAccount,
  useMember,
  useUpdateMember,
  useUpdateMemberStatus,
} from "@/features/members/hooks";
import {
  ACCOUNT_TYPE_LABELS,
  MEMBER_STATUS_LABELS,
  type AccountType,
  type MemberStatus,
} from "@/features/members/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/format";
import { RecordTransactionForm } from "@/features/transactions/RecordTransactionForm";
import { TransactionHistoryTable } from "@/features/transactions/TransactionHistoryTable";
import { SmsLogList } from "@/features/sms/SmsLogList";
import { StatementPanel } from "@/features/statements/StatementPanel";

const MEMBER_STATUS_TONE: Record<MemberStatus, BadgeTone> = {
  active: "green",
  dormant: "amber",
  exited: "slate",
};

const ACCOUNT_STATUS_TONE: Record<string, BadgeTone> = {
  active: "green",
  dormant: "amber",
  closed: "slate",
};

const ALL_ACCOUNT_TYPES: AccountType[] = ["shares", "regular", "fixed_deposit", "target"];

export function MemberDetailPage() {
  const { memberId } = useParams({ strict: false }) as { memberId: string };
  const navigate = useNavigate();
  const { data: member, isLoading, isError, error } = useMember(memberId);

  const updateMember = useUpdateMember(memberId);
  const updateStatus = useUpdateMemberStatus(memberId);
  const createAccount = useCreateSavingsAccount(memberId);

  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    full_name: "",
    phone_number: "",
    email: "",
    next_of_kin_name: "",
    next_of_kin_phone: "",
  });
  const [newAccountType, setNewAccountType] = useState<AccountType>("regular");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [transactingAccountId, setTransactingAccountId] = useState<string | null>(null);
  const [statementAccountId, setStatementAccountId] = useState<string | null>(null);

  useEffect(() => {
    if (member) {
      setForm({
        full_name: member.full_name,
        phone_number: member.phone_number,
        email: member.email ?? "",
        next_of_kin_name: member.next_of_kin_name ?? "",
        next_of_kin_phone: member.next_of_kin_phone ?? "",
      });
    }
  }, [member]);

  if (isLoading) {
    return <p className="py-8 text-center text-sm text-slate-400">Loading…</p>;
  }
  if (isError || !member) {
    return (
      <p className="py-8 text-center text-sm text-red-600">
        {error instanceof Error ? error.message : "Member not found."}
      </p>
    );
  }

  const existingAccountTypes = new Set(member.savings_accounts.map((a) => a.account_type));
  const availableAccountTypes = ALL_ACCOUNT_TYPES.filter(
    (t) => t === "target" || !existingAccountTypes.has(t),
  );

  async function handleSave() {
    setSaveError(null);
    try {
      await updateMember.mutateAsync({
        full_name: form.full_name,
        phone_number: form.phone_number,
        email: form.email || null,
        next_of_kin_name: form.next_of_kin_name || null,
        next_of_kin_phone: form.next_of_kin_phone || null,
      });
      setEditing(false);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save changes.");
    }
  }

  async function handleAddAccount() {
    setSaveError(null);
    try {
      await createAccount.mutateAsync(newAccountType);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not open account.");
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <button
        onClick={() => void navigate({ to: "/members" })}
        className="text-sm text-slate-500 hover:text-slate-700"
      >
        ← Back to members
      </button>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{member.full_name}</CardTitle>
            <p className="text-sm text-slate-500">{member.member_number}</p>
          </div>
          <Badge tone={MEMBER_STATUS_TONE[member.status]}>
            {MEMBER_STATUS_LABELS[member.status]}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-4">
          {editing ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="full_name">Full name</Label>
                <Input
                  id="full_name"
                  value={form.full_name}
                  onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="phone_number">Phone number</Label>
                  <Input
                    id="phone_number"
                    value={form.phone_number}
                    onChange={(e) => setForm((f) => ({ ...f, phone_number: e.target.value }))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="next_of_kin_name">Next of kin name</Label>
                  <Input
                    id="next_of_kin_name"
                    value={form.next_of_kin_name}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, next_of_kin_name: e.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="next_of_kin_phone">Next of kin phone</Label>
                  <Input
                    id="next_of_kin_phone"
                    value={form.next_of_kin_phone}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, next_of_kin_phone: e.target.value }))
                    }
                  />
                </div>
              </div>

              {saveError && (
                <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                  {saveError}
                </p>
              )}

              <div className="flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setEditing(false)}>
                  Cancel
                </Button>
                <Button onClick={() => void handleSave()} disabled={updateMember.isPending}>
                  {updateMember.isPending ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
              <Field label="ID number" value={member.id_number} />
              <Field label="Phone" value={member.phone_number} />
              <Field label="Email" value={member.email ?? "—"} />
              <Field label="Joined" value={formatDate(member.joined_at)} />
              <Field label="Next of kin" value={member.next_of_kin_name ?? "—"} />
              <Field label="Next of kin phone" value={member.next_of_kin_phone ?? "—"} />
            </div>
          )}

          {!editing && (
            <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Edit details
              </Button>
              {member.status !== "active" && (
                <Button
                  variant="secondary"
                  onClick={() => updateStatus.mutate("active")}
                  disabled={updateStatus.isPending}
                >
                  Mark active
                </Button>
              )}
              {member.status !== "dormant" && (
                <Button
                  variant="secondary"
                  onClick={() => updateStatus.mutate("dormant")}
                  disabled={updateStatus.isPending}
                >
                  Mark dormant
                </Button>
              )}
              {member.status !== "exited" && (
                <Button
                  variant="secondary"
                  onClick={() => updateStatus.mutate("exited")}
                  disabled={updateStatus.isPending}
                >
                  Mark exited
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Savings accounts</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {member.savings_accounts.length === 0 ? (
            <p className="text-sm text-slate-400">No accounts yet.</p>
          ) : (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Type</th>
                  <th className="pb-2 font-medium">Balance</th>
                  <th className="pb-2 font-medium">Status</th>
                  <th className="pb-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {member.savings_accounts.map((a) => (
                  <tr key={a.id} className="border-b border-slate-50 last:border-0">
                    <td className="py-2 pr-4 text-slate-900">
                      {ACCOUNT_TYPE_LABELS[a.account_type]}
                    </td>
                    <td className="py-2 pr-4 font-medium text-slate-900">
                      {formatCurrency(a.balance)}
                    </td>
                    <td className="py-2 pr-4">
                      <Badge tone={ACCOUNT_STATUS_TONE[a.status]}>{a.status}</Badge>
                    </td>
                    <td className="space-x-3 py-2 text-right">
                      {a.status === "active" && (
                        <button
                          type="button"
                          onClick={() =>
                            setTransactingAccountId((current) => (current === a.id ? null : a.id))
                          }
                          className="text-sm font-medium text-brand-700 hover:underline"
                        >
                          {transactingAccountId === a.id ? "Close" : "Record transaction"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setStatementAccountId((current) => (current === a.id ? null : a.id))
                        }
                        className="text-sm font-medium text-brand-700 hover:underline"
                      >
                        {statementAccountId === a.id ? "Close" : "Statement"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {transactingAccountId &&
            (() => {
              const account = member.savings_accounts.find((a) => a.id === transactingAccountId);
              if (!account) return null;
              return (
                <div className="space-y-4 border-t border-slate-100 pt-4">
                  <RecordTransactionForm
                    accountId={account.id}
                    accountLabel={`${member.full_name} · ${ACCOUNT_TYPE_LABELS[account.account_type]}`}
                    currentBalance={account.balance}
                  />
                  <div>
                    <p className="pb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                      Recent transactions
                    </p>
                    <TransactionHistoryTable accountId={account.id} />
                  </div>
                </div>
              );
            })()}

          {statementAccountId &&
            (() => {
              const account = member.savings_accounts.find((a) => a.id === statementAccountId);
              if (!account) return null;
              return (
                <div className="border-t border-slate-100 pt-4">
                  <p className="pb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Statement · {ACCOUNT_TYPE_LABELS[account.account_type]}
                  </p>
                  <StatementPanel
                    saccoId={member.sacco_id}
                    member={{ full_name: member.full_name, member_number: member.member_number }}
                    account={{ id: account.id, account_type: account.account_type }}
                  />
                </div>
              );
            })()}

          {availableAccountTypes.length > 0 ? (
            <div className="flex items-end gap-2 border-t border-slate-100 pt-4">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="newAccountType">Open another account</Label>
                <Select
                  id="newAccountType"
                  value={newAccountType}
                  onChange={(e) => setNewAccountType(e.target.value as AccountType)}
                >
                  {availableAccountTypes.map((t) => (
                    <option key={t} value={t}>
                      {ACCOUNT_TYPE_LABELS[t]}
                    </option>
                  ))}
                </Select>
              </div>
              <Button onClick={() => void handleAddAccount()} disabled={createAccount.isPending}>
                {createAccount.isPending ? "Opening…" : "Open account"}
              </Button>
            </div>
          ) : (
            <p className="border-t border-slate-100 pt-4 text-xs text-slate-400">
              This member already has every non-target account type.
            </p>
          )}

          {saveError && (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{saveError}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Notifications</CardTitle>
        </CardHeader>
        <CardContent>
          <SmsLogList memberId={member.id} />
        </CardContent>
      </Card>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="text-slate-900">{value}</dd>
    </div>
  );
}
