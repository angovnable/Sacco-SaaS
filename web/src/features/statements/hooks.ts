import { useQuery } from "@tanstack/react-query";
import * as api from "./api";
import type { StatementPeriod } from "./types";

export const statementsKeys = {
  all: ["statements"] as const,
  letterhead: (saccoId: string) => [...statementsKeys.all, "letterhead", saccoId] as const,
  account: (accountId: string, period: StatementPeriod) =>
    [...statementsKeys.all, "account", accountId, period] as const,
};

export function useSaccoLetterhead(saccoId: string | undefined) {
  return useQuery({
    queryKey: statementsKeys.letterhead(saccoId ?? ""),
    queryFn: () => api.getSaccoLetterhead(saccoId as string),
    enabled: !!saccoId,
    // A sacco's name/registration number essentially never changes
    // mid-session; avoid refetching every time a statement panel opens.
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Not auto-fetched on mount (`enabled: false`) — the panel calls
 * `refetch()` when the user presses "Preview", since the period is
 * chosen interactively and there's no sensible default range to load
 * eagerly.
 */
export function useAccountStatement(accountId: string, period: StatementPeriod) {
  return useQuery({
    queryKey: statementsKeys.account(accountId, period),
    queryFn: () => api.getAccountStatement(accountId, period),
    enabled: false,
  });
}
