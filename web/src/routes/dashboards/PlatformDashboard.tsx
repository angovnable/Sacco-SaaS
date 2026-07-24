import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/format";
import { usePlatformDashboardStats } from "@/features/dashboard/hooks";
import { StatCard, StatCardSkeleton } from "@/features/dashboard/components/StatCard";
import type { PlatformSaccoSummary } from "@/features/dashboard/types";

const SACCO_STATUS_TONE: Record<PlatformSaccoSummary["status"], BadgeTone> = {
  trial: "amber",
  active: "green",
  suspended: "red",
};

/**
 * Cross-tenant view for the platform operator: fleet health across
 * all Saccos, not scoped by sacco_id (see get_platform_dashboard_stats(),
 * migration 20260722000016 — bypasses per-tenant RLS the same way
 * the saccos_super_admin_all policy does).
 */
export function PlatformDashboard() {
  const { data, isLoading, isError, error } = usePlatformDashboardStats(true);

  if (isError) {
    return (
      <Card>
        <CardContent className="p-4 text-sm text-red-600">
          Couldn't load platform stats: {(error as Error).message}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-slate-900">Platform overview</h1>
        <p className="text-sm text-slate-500">Cross-tenant view across every Sacco on the platform.</p>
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
              label="Saccos"
              value={String(data.sacco_counts.total)}
              hint={`${data.sacco_counts.active} active · ${data.sacco_counts.trial} trial · ${data.sacco_counts.suspended} suspended`}
            />
            <StatCard label="Active members" value={String(data.total_members)} hint="Across all tenants" />
            <StatCard
              label="Total savings held"
              value={formatCurrency(data.total_savings_balance)}
              hint="All active savings accounts"
            />
            <StatCard
              label="Active loan book"
              value={formatCurrency(data.total_active_loan_principal)}
              hint={`${data.loan_counts.active} active · ${data.loan_counts.pending} pending review`}
            />
          </>
        )}
      </div>

      {data && data.loan_counts.defaulted > 0 && (
        <Card>
          <CardContent className="flex items-center justify-between p-4">
            <p className="text-sm text-slate-600">
              <span className="font-medium text-red-600">{data.loan_counts.defaulted}</span> loan
              {data.loan_counts.defaulted === 1 ? "" : "s"} flagged as defaulted platform-wide.
            </p>
            <Badge tone="red">Needs attention</Badge>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Recently onboarded Saccos</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {!data || data.recent_saccos.length === 0 ? (
            <p className="p-4 text-sm text-slate-500">No Saccos yet.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left text-xs uppercase tracking-wide text-slate-400">
                  <th className="px-4 py-2 font-medium">Sacco</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium">Tier</th>
                  <th className="px-4 py-2 font-medium">Members</th>
                  <th className="px-4 py-2 font-medium">Onboarded</th>
                </tr>
              </thead>
              <tbody>
                {data.recent_saccos.map((sacco) => (
                  <tr key={sacco.id} className="border-b border-slate-50 last:border-0">
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">{sacco.name}</p>
                      <p className="text-xs text-slate-400">{sacco.subdomain}</p>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone={SACCO_STATUS_TONE[sacco.status]}>{sacco.status}</Badge>
                    </td>
                    <td className="px-4 py-2.5 capitalize text-slate-600">{sacco.billing_tier}</td>
                    <td className="px-4 py-2.5 text-slate-600">{sacco.member_count}</td>
                    <td className="px-4 py-2.5 text-slate-500">{formatDate(sacco.created_at)}</td>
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
