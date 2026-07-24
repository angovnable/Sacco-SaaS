import {
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
} from "@tanstack/react-router";
import { useAuthStore } from "@/features/auth/store";
import { ROLE_HOME_PATH, type AppRole } from "@/lib/permissions";
import { AppShell } from "@/components/layout/AppShell";
import { RootLayout } from "./root";
import { LoginPage } from "./LoginPage";
import { UnauthorizedPage } from "./UnauthorizedPage";
import { NotFoundPage } from "./NotFoundPage";
import { PlatformDashboard } from "./dashboards/PlatformDashboard";
import { SaccoDashboard } from "./dashboards/SaccoDashboard";
import { MemberDashboard } from "./dashboards/MemberDashboard";
import { MembersListPage } from "./members/MembersListPage";
import { NewMemberPage } from "./members/NewMemberPage";
import { MemberDetailPage } from "./members/MemberDetailPage";
import { TransactionsPage } from "./transactions/TransactionsPage";
import { PaymentsPage } from "./payments/PaymentsPage";
import { LoansPage } from "./loans/LoansPage";

/**
 * Guard used in every protected route's beforeLoad. Assumes the auth
 * store has already finished its initial hydration (see main.tsx's
 * AuthGate, which withholds the RouterProvider until status !== "loading").
 */
function requireRole(allowed: AppRole[]) {
  return () => {
    const { status, activeIdentity } = useAuthStore.getState();

    if (status !== "authenticated" || !activeIdentity) {
      throw redirect({ to: "/login" });
    }
    if (activeIdentity.status !== "active") {
      throw redirect({ to: "/unauthorized" });
    }
    if (!allowed.includes(activeIdentity.role)) {
      throw redirect({ to: "/unauthorized" });
    }
  };
}

const rootRoute = createRootRoute({ component: RootLayout });

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: LoginPage,
  beforeLoad: () => {
    const { status, activeIdentity } = useAuthStore.getState();
    if (status === "authenticated" && activeIdentity) {
      throw redirect({ to: ROLE_HOME_PATH[activeIdentity.role] });
    }
  },
});

const unauthorizedRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/unauthorized",
  component: UnauthorizedPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: () => {
    const { status, activeIdentity } = useAuthStore.getState();
    if (status !== "authenticated" || !activeIdentity) {
      throw redirect({ to: "/login" });
    }
    throw redirect({ to: ROLE_HOME_PATH[activeIdentity.role] });
  },
});

/**
 * Phase 9 dashboards: super_admin gets the cross-tenant platform
 * view, member gets the self-service summary, and the four Sacco
 * staff rungs (sacco_admin/treasurer/loan_officer/teller) share one
 * component whose sections/shortcuts flex per role — they're all
 * reading the same get_sacco_dashboard_stats() RPC scoped to their
 * own sacco_id, so a single query per staff visit is enough.
 */
function dashboardComponentFor(role: AppRole) {
  if (role === "super_admin") return <PlatformDashboard />;
  if (role === "member") return <MemberDashboard />;
  return <SaccoDashboard role={role} />;
}

function makeDashboardRoute(path: string, role: AppRole, allowed: AppRole[]) {
  return createRoute({
    getParentRoute: () => rootRoute,
    path,
    beforeLoad: requireRole(allowed),
    component: () => <AppShell>{dashboardComponentFor(role)}</AppShell>,
  });
}

// Every rung can be viewed by everything above it in the hierarchy too,
// so e.g. a sacco_admin or super_admin can open the teller dashboard to
// check on things — mirrors is_sacco_staff()/is_sacco_officer() in RLS.
const superAdminRoute = makeDashboardRoute("/super-admin", "super_admin", [
  "super_admin",
]);
const saccoAdminRoute = makeDashboardRoute("/sacco-admin", "sacco_admin", [
  "super_admin",
  "sacco_admin",
]);
const treasurerRoute = makeDashboardRoute("/treasurer", "treasurer", [
  "super_admin",
  "sacco_admin",
  "treasurer",
]);
const loanOfficerRoute = makeDashboardRoute("/loan-officer", "loan_officer", [
  "super_admin",
  "sacco_admin",
  "loan_officer",
]);
const tellerRoute = makeDashboardRoute("/teller", "teller", [
  "super_admin",
  "sacco_admin",
  "treasurer",
  "loan_officer",
  "teller",
]);
const memberRoute = makeDashboardRoute("/member", "member", [
  "super_admin",
  "sacco_admin",
  "member",
]);

// Member CRUD + savings accounts (Phase 3): any active Sacco staff
// role can manage members, matching the members/savings_accounts RLS
// policies (members_staff_all / savings_accounts_staff_all), which
// are not officer-restricted.
const STAFF_ROLES: AppRole[] = [
  "super_admin",
  "sacco_admin",
  "treasurer",
  "loan_officer",
  "teller",
];

const membersListRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/members",
  beforeLoad: requireRole(STAFF_ROLES),
  component: () => (
    <AppShell>
      <MembersListPage />
    </AppShell>
  ),
});

const newMemberRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/members/new",
  beforeLoad: requireRole(STAFF_ROLES),
  component: () => (
    <AppShell>
      <NewMemberPage />
    </AppShell>
  ),
});

const memberDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/members/$memberId",
  beforeLoad: requireRole(STAFF_ROLES),
  component: () => (
    <AppShell>
      <MemberDetailPage />
    </AppShell>
  ),
});

// Manual deposit/withdrawal (Phase 4): matches record_manual_transaction()'s
// own is_sacco_staff() check and the transactions_staff_insert RLS policy,
// which are not officer-restricted — any active Sacco staff role can post.
const transactionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/transactions",
  beforeLoad: requireRole(STAFF_ROLES),
  component: () => (
    <AppShell>
      <TransactionsPage />
    </AppShell>
  ),
});

// M-Pesa STK Push (Phase 6): matches initiate_mpesa_stk_push()'s own
// is_sacco_staff() OR is_own_member_record() check — any active Sacco
// staff role can send a push on a member's behalf, same scope as
// /transactions.
const paymentsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/payments",
  beforeLoad: requireRole(STAFF_ROLES),
  component: () => (
    <AppShell>
      <PaymentsPage />
    </AppShell>
  ),
});

// Loans (Phase 7): request_loan() allows staff-or-self, but
// review_loan()/disburse_loan() are further restricted to
// is_sacco_officer() internally — the route itself stays open to all
// STAFF_ROLES (same as /transactions and /payments) since a teller
// can still submit requests and record repayments; the RPCs
// themselves are what gate approval/disbursement to officers.
const loansRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/loans",
  beforeLoad: requireRole(STAFF_ROLES),
  component: () => (
    <AppShell>
      <LoansPage />
    </AppShell>
  ),
});

const notFoundRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "*",
  component: NotFoundPage,
});

const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  unauthorizedRoute,
  superAdminRoute,
  saccoAdminRoute,
  treasurerRoute,
  loanOfficerRoute,
  tellerRoute,
  memberRoute,
  membersListRoute,
  newMemberRoute,
  memberDetailRoute,
  transactionsRoute,
  paymentsRoute,
  loansRoute,
  notFoundRoute,
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
