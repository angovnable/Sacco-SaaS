/**
 * Role hierarchy, mirrored from the development document (§3.3) and
 * the RLS helper functions in supabase/migrations/20260722000008.
 *
 *   super_admin (platform)
 *     └── sacco_admin (per Sacco)
 *            ├── treasurer
 *            ├── loan_officer
 *            ├── teller
 *            └── member (self-service only)
 *
 * This file is the single source of truth for role names/ranking on
 * the frontend. Keep it in sync with the `check` constraints on
 * sacco_staff.role and members if either changes.
 */

export const SACCO_STAFF_ROLES = [
  "sacco_admin",
  "treasurer",
  "loan_officer",
  "teller",
] as const;

export type SaccoStaffRole = (typeof SACCO_STAFF_ROLES)[number];

/** Every role the app can reason about, platform down to member. */
export type AppRole = "super_admin" | SaccoStaffRole | "member";

/**
 * Higher number = more privileged. Treasurer and loan_officer sit at
 * the same rung (both report to sacco_admin, neither outranks the
 * other) per the hierarchy diagram.
 */
export const ROLE_RANK: Record<AppRole, number> = {
  super_admin: 100,
  sacco_admin: 80,
  treasurer: 60,
  loan_officer: 60,
  teller: 40,
  member: 10,
};

export const ROLE_LABELS: Record<AppRole, string> = {
  super_admin: "Platform Super Admin",
  sacco_admin: "Sacco Admin",
  treasurer: "Treasurer",
  loan_officer: "Loan Officer",
  teller: "Teller",
  member: "Member",
};

/** Default landing route per role, used right after login. */
export const ROLE_HOME_PATH: Record<AppRole, string> = {
  super_admin: "/super-admin",
  sacco_admin: "/sacco-admin",
  treasurer: "/treasurer",
  loan_officer: "/loan-officer",
  teller: "/teller",
  member: "/member",
};

/**
 * A user's full set of roles across the platform. In v1 UX a person
 * is assumed to hold exactly one identity (super_admin, OR staff at
 * one Sacco, OR member at one Sacco) but the shape supports more so
 * we don't have to redo this later.
 */
export function highestRole(roles: AppRole[]): AppRole | null {
  if (roles.length === 0) return null;
  return roles.reduce((best, r) =>
    ROLE_RANK[r] > ROLE_RANK[best] ? r : best,
  );
}

/** True if any of `userRoles` satisfies `allowed` (exact role match, no implicit inheritance). */
export function hasAnyRole(userRoles: AppRole[], allowed: AppRole[]): boolean {
  return userRoles.some((r) => allowed.includes(r));
}

/**
 * "Officer" roles per is_sacco_officer() in the DB: allowed to
 * approve loans / move money. Excludes teller. Kept here so UI can
 * hide officer-only actions without a round trip.
 */
export const OFFICER_ROLES: SaccoStaffRole[] = [
  "sacco_admin",
  "treasurer",
  "loan_officer",
];

export function isOfficerRole(role: AppRole): boolean {
  return (OFFICER_ROLES as AppRole[]).includes(role);
}
