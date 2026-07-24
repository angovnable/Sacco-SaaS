import { ROLE_RANK, type AppRole, type SaccoStaffRole } from "@/lib/permissions";

/** One row of `public.get_my_context()`'s staff_memberships array. */
export interface StaffMembership {
  sacco_id: string;
  sacco_name: string;
  subdomain: string;
  role: SaccoStaffRole;
  status: "active" | "suspended";
}

/** One row of `public.get_my_context()`'s member_profiles array. */
export interface MemberProfile {
  member_id: string;
  sacco_id: string;
  sacco_name: string;
  subdomain: string;
  member_number: string;
  status: "active" | "dormant" | "exited";
}

/** Raw shape returned by the get_my_context() RPC. */
export interface RawUserContext {
  user_id: string;
  is_super_admin: boolean;
  staff_memberships: StaffMembership[];
  member_profiles: MemberProfile[];
}

/**
 * A single "identity" the signed-in user can act as. Most users have
 * exactly one; the UI shows a switcher only when there's more than one.
 */
export interface Identity {
  role: AppRole;
  saccoId: string | null; // null for super_admin
  saccoName: string | null;
  subdomain: string | null;
  memberId: string | null; // set only when role === "member"
  status: "active" | "suspended" | "dormant" | "exited";
}

/** Resolved, frontend-friendly view of RawUserContext. */
export interface UserContext {
  userId: string;
  identities: Identity[];
  /** Highest-ranked identity; used to pick the default landing route. */
  primaryIdentity: Identity | null;
}

export function resolveUserContext(raw: RawUserContext): UserContext {
  const identities: Identity[] = [];

  if (raw.is_super_admin) {
    identities.push({
      role: "super_admin",
      saccoId: null,
      saccoName: null,
      subdomain: null,
      memberId: null,
      status: "active",
    });
  }

  for (const s of raw.staff_memberships) {
    identities.push({
      role: s.role,
      saccoId: s.sacco_id,
      saccoName: s.sacco_name,
      subdomain: s.subdomain,
      memberId: null,
      status: s.status,
    });
  }

  for (const m of raw.member_profiles) {
    identities.push({
      role: "member",
      saccoId: m.sacco_id,
      saccoName: m.sacco_name,
      subdomain: m.subdomain,
      memberId: m.member_id,
      status: m.status,
    });
  }

  const active = identities.filter((i) => i.status === "active");
  const primaryIdentity =
    active.length > 0
      ? active.reduce((best, i) =>
          ROLE_RANK[i.role] > ROLE_RANK[best.role] ? i : best,
        )
      : null;

  return { userId: raw.user_id, identities, primaryIdentity };
}
