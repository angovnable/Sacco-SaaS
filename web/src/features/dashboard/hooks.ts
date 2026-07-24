import { useQuery } from "@tanstack/react-query";
import * as api from "./api";

export const dashboardKeys = {
  all: ["dashboard"] as const,
  platform: () => [...dashboardKeys.all, "platform"] as const,
  sacco: (saccoId: string) => [...dashboardKeys.all, "sacco", saccoId] as const,
  member: (memberId: string) => [...dashboardKeys.all, "member", memberId] as const,
};

/**
 * Dashboards summarize money that can move under them (deposits,
 * disbursements, repayments), so a short refetch interval keeps the
 * numbers reasonably live without needing realtime subscriptions —
 * consistent with the polling approach already used for STK push
 * status in the payments feature.
 */
const DASHBOARD_REFETCH_MS = 30_000;

export function usePlatformDashboardStats(enabled: boolean) {
  return useQuery({
    queryKey: dashboardKeys.platform(),
    queryFn: () => api.getPlatformDashboardStats(),
    enabled,
    refetchInterval: DASHBOARD_REFETCH_MS,
  });
}

export function useSaccoDashboardStats(saccoId: string | null) {
  return useQuery({
    queryKey: dashboardKeys.sacco(saccoId ?? ""),
    queryFn: () => api.getSaccoDashboardStats(saccoId as string),
    enabled: !!saccoId,
    refetchInterval: DASHBOARD_REFETCH_MS,
  });
}

export function useMemberDashboardStats(memberId: string | null) {
  return useQuery({
    queryKey: dashboardKeys.member(memberId ?? ""),
    queryFn: () => api.getMemberDashboardStats(memberId as string),
    enabled: !!memberId,
    refetchInterval: DASHBOARD_REFETCH_MS,
  });
}
