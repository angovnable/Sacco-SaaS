import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useAuthStore } from "@/features/auth/store";
import { useMembers } from "@/features/members/hooks";
import { MEMBER_STATUS_LABELS, type MemberStatus } from "@/features/members/types";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Badge, type BadgeTone } from "@/components/ui/badge";

const STATUS_TONE: Record<MemberStatus, BadgeTone> = {
  active: "green",
  dormant: "amber",
  exited: "slate",
};

export function MembersListPage() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const saccoId = activeIdentity?.saccoId ?? null;
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<MemberStatus | "all">("all");

  const { data: members, isLoading, isError, error } = useMembers(saccoId, {
    search,
    status,
  });

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Members</h1>
          {activeIdentity?.saccoName && (
            <p className="text-sm text-slate-500">{activeIdentity.saccoName}</p>
          )}
        </div>
        <Link to="/members/new">
          <Button>Add member</Button>
        </Link>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center gap-3">
          <Input
            placeholder="Search by name, member #, phone, or ID number"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="flex-1"
          />
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value as MemberStatus | "all")}
            className="w-40"
          >
            <option value="all">All statuses</option>
            {Object.entries(MEMBER_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </CardHeader>
        <CardContent>
          {isLoading && <p className="py-8 text-center text-sm text-slate-400">Loading…</p>}

          {isError && (
            <p className="py-8 text-center text-sm text-red-600">
              {error instanceof Error ? error.message : "Could not load members."}
            </p>
          )}

          {!isLoading && !isError && members?.length === 0 && (
            <p className="py-8 text-center text-sm text-slate-400">
              No members match your filters.
            </p>
          )}

          {!isLoading && !isError && members && members.length > 0 && (
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                  <th className="pb-2 font-medium">Member #</th>
                  <th className="pb-2 font-medium">Name</th>
                  <th className="pb-2 font-medium">Phone</th>
                  <th className="pb-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr
                    key={m.id}
                    className="border-b border-slate-50 last:border-0 hover:bg-slate-50"
                  >
                    <td className="py-2 pr-4">
                      <Link
                        to="/members/$memberId"
                        params={{ memberId: m.id }}
                        className="font-medium text-brand-700 hover:underline"
                      >
                        {m.member_number}
                      </Link>
                    </td>
                    <td className="py-2 pr-4 text-slate-900">{m.full_name}</td>
                    <td className="py-2 pr-4 text-slate-600">{m.phone_number}</td>
                    <td className="py-2">
                      <Badge tone={STATUS_TONE[m.status]}>
                        {MEMBER_STATUS_LABELS[m.status]}
                      </Badge>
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
