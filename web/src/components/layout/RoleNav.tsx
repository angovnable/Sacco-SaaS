import { Link } from "@tanstack/react-router";
import { useAuthStore } from "@/features/auth/store";
import { ROLE_HOME_PATH, ROLE_LABELS } from "@/lib/permissions";
import { cn } from "@/lib/cn";

const NAV_ITEMS: { path: string; label: string }[] = [
  { path: ROLE_HOME_PATH.super_admin, label: "Platform (Super Admin)" },
  { path: ROLE_HOME_PATH.sacco_admin, label: "Sacco Admin" },
  { path: ROLE_HOME_PATH.treasurer, label: "Treasurer" },
  { path: ROLE_HOME_PATH.loan_officer, label: "Loan Officer" },
  { path: ROLE_HOME_PATH.teller, label: "Teller" },
  { path: ROLE_HOME_PATH.member, label: "Member" },
];

const STAFF_ROLES = ["super_admin", "sacco_admin", "treasurer", "loan_officer", "teller"];

export function RoleNav() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);

  return (
    <nav className="flex flex-col gap-1 p-3">
      {activeIdentity && STAFF_ROLES.includes(activeIdentity.role) && (
        <>
          <p className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Sacco operations
          </p>
          <Link
            to="/members"
            className="rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
            activeProps={{ className: "bg-brand-50 font-medium text-brand-700" }}
          >
            Members
          </Link>
          <Link
            to="/transactions"
            className="rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
            activeProps={{ className: "bg-brand-50 font-medium text-brand-700" }}
          >
            Transactions
          </Link>
          <Link
            to="/payments"
            className="rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
            activeProps={{ className: "bg-brand-50 font-medium text-brand-700" }}
          >
            M-Pesa Payments
          </Link>
          <Link
            to="/loans"
            className="rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100"
            activeProps={{ className: "bg-brand-50 font-medium text-brand-700" }}
          >
            Loans
          </Link>
        </>
      )}

      <p className="mt-3 px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
        Dashboards
      </p>
      {NAV_ITEMS.map((item) => {
        const isCurrent = activeIdentity && ROLE_HOME_PATH[activeIdentity.role] === item.path;
        return (
          <Link
            key={item.path}
            to={item.path}
            className={cn(
              "rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-100",
              isCurrent && "bg-brand-50 font-medium text-brand-700",
            )}
          >
            {item.label}
          </Link>
        );
      })}
      {activeIdentity && (
        <p className="mt-3 border-t border-slate-100 px-2 pt-3 text-xs text-slate-400">
          Signed in as{" "}
          <span className="font-medium text-slate-600">
            {ROLE_LABELS[activeIdentity.role]}
          </span>
          {activeIdentity.saccoName ? ` · ${activeIdentity.saccoName}` : null}
        </p>
      )}
    </nav>
  );
}
