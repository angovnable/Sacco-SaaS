import { supabase } from "@/lib/supabase";
import type {
  AccountType,
  CreateMemberInput,
  CreateMemberResult,
  Member,
  MemberStatus,
  MemberWithAccounts,
} from "./types";

export interface ListMembersFilters {
  search?: string;
  status?: MemberStatus | "all";
}

export async function listMembers(
  saccoId: string,
  filters: ListMembersFilters = {},
): Promise<Member[]> {
  let query = supabase
    .from("members")
    .select("*")
    .eq("sacco_id", saccoId)
    .order("full_name", { ascending: true });

  if (filters.status && filters.status !== "all") {
    query = query.eq("status", filters.status);
  }
  if (filters.search) {
    const term = filters.search.trim();
    if (term) {
      query = query.or(
        `full_name.ilike.%${term}%,member_number.ilike.%${term}%,phone_number.ilike.%${term}%,id_number.ilike.%${term}%`,
      );
    }
  }

  const { data, error } = await query;
  if (error) throw error;
  return data as Member[];
}

export async function getMember(memberId: string): Promise<MemberWithAccounts> {
  const { data, error } = await supabase
    .from("members")
    .select("*, savings_accounts(*)")
    .eq("id", memberId)
    .single();
  if (error) throw error;
  return data as MemberWithAccounts;
}

/**
 * Creates a member (and, by default, an opening shares account) via
 * the create_member() RPC — see migration 20260722000011. Doing this
 * as an RPC keeps member_number generation race-safe and the member +
 * account creation atomic.
 */
export async function createMember(
  input: CreateMemberInput,
): Promise<CreateMemberResult> {
  const { data, error } = await supabase.rpc("create_member", {
    p_sacco_id: input.saccoId,
    p_full_name: input.fullName,
    p_id_number: input.idNumber,
    p_phone_number: input.phoneNumber,
    p_email: input.email || null,
    p_next_of_kin_name: input.nextOfKinName || null,
    p_next_of_kin_phone: input.nextOfKinPhone || null,
    p_open_shares_account: input.openSharesAccount ?? true,
  });
  if (error) throw error;
  return data as CreateMemberResult;
}

export interface UpdateMemberInput {
  full_name?: string;
  email?: string | null;
  phone_number?: string;
  next_of_kin_name?: string | null;
  next_of_kin_phone?: string | null;
}

export async function updateMember(
  memberId: string,
  patch: UpdateMemberInput,
): Promise<Member> {
  const { data, error } = await supabase
    .from("members")
    .update(patch)
    .eq("id", memberId)
    .select()
    .single();
  if (error) throw error;
  return data as Member;
}

export async function updateMemberStatus(
  memberId: string,
  status: MemberStatus,
): Promise<Member> {
  const { data, error } = await supabase
    .from("members")
    .update({ status })
    .eq("id", memberId)
    .select()
    .single();
  if (error) throw error;
  return data as Member;
}

export async function createSavingsAccount(
  memberId: string,
  accountType: AccountType,
) {
  const { data, error } = await supabase.rpc("create_savings_account", {
    p_member_id: memberId,
    p_account_type: accountType,
  });
  if (error) throw error;
  return data as { account_id: string; account_type: AccountType };
}
