import { supabase } from "@/lib/supabase";
import type {
  MemberDashboardStats,
  PlatformDashboardStats,
  SaccoDashboardStats,
} from "./types";

/** Cross-tenant platform stats, super_admin only — see get_platform_dashboard_stats(). */
export async function getPlatformDashboardStats(): Promise<PlatformDashboardStats> {
  const { data, error } = await supabase.rpc("get_platform_dashboard_stats");
  if (error) throw error;
  return data as PlatformDashboardStats;
}

/** Single-Sacco staff stats — see get_sacco_dashboard_stats(). */
export async function getSaccoDashboardStats(saccoId: string): Promise<SaccoDashboardStats> {
  const { data, error } = await supabase.rpc("get_sacco_dashboard_stats", {
    p_sacco_id: saccoId,
  });
  if (error) throw error;
  return data as SaccoDashboardStats;
}

/** Own member self-service summary — see get_member_dashboard_stats(). */
export async function getMemberDashboardStats(memberId: string): Promise<MemberDashboardStats> {
  const { data, error } = await supabase.rpc("get_member_dashboard_stats", {
    p_member_id: memberId,
  });
  if (error) throw error;
  return data as MemberDashboardStats;
}
