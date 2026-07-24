import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "./api";
import type { InitiateStkPushInput, StkPushRequest } from "./types";
import { isTerminalStkStatus } from "./types";
import { membersKeys } from "@/features/members/hooks";
import { transactionsKeys } from "@/features/transactions/hooks";
import { smsKeys } from "@/features/sms/hooks";

export const paymentsKeys = {
  all: ["payments"] as const,
  stkRequest: (requestId: string) => [...paymentsKeys.all, "stk_request", requestId] as const,
  recentStk: (saccoId: string) => [...paymentsKeys.all, "recent_stk", saccoId] as const,
  recentMpesa: (saccoId: string) => [...paymentsKeys.all, "recent_mpesa", saccoId] as const,
};

export function useInitiateStkPush() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: InitiateStkPushInput) => api.initiateStkPush(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentsKeys.all });
    },
  });
}

/**
 * Polls a single mpesa_stk_requests row every 3s while it's
 * 'pending' (Daraja's callback typically lands within ~10-30s, and
 * Safaricom itself times out the prompt around 60-90s). Stops
 * polling once the status is terminal, and — since a completed push
 * changes the ledger, the account balance, and triggers an SMS, none
 * of which this feature owns — invalidates those other features'
 * caches the moment that happens, exactly once.
 */
export function useStkPushStatus(requestId: string | null) {
  const queryClient = useQueryClient();
  const hasSynced = useRef(false);

  useEffect(() => {
    hasSynced.current = false;
  }, [requestId]);

  const query = useQuery({
    queryKey: paymentsKeys.stkRequest(requestId ?? ""),
    queryFn: () => api.getStkPushRequest(requestId as string),
    enabled: !!requestId,
    refetchInterval: (q) => {
      const status = (q.state.data as StkPushRequest | undefined)?.status;
      if (!status || !isTerminalStkStatus(status)) return 3000;
      return false;
    },
  });

  useEffect(() => {
    if (query.data?.status === "completed" && !hasSynced.current) {
      hasSynced.current = true;
      void queryClient.invalidateQueries({ queryKey: transactionsKeys.all });
      void queryClient.invalidateQueries({ queryKey: membersKeys.all });
      void queryClient.invalidateQueries({ queryKey: smsKeys.all });
      // SMS send is itself async after the ledger insert — one more
      // pass shortly after, same pattern as useRecordTransaction.
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: smsKeys.all });
      }, 4000);
    }
  }, [query.data?.status, queryClient]);

  return query;
}

export function useRecentStkRequests(saccoId: string | null) {
  return useQuery({
    queryKey: paymentsKeys.recentStk(saccoId ?? ""),
    queryFn: () => api.listRecentStkRequests(saccoId as string),
    enabled: !!saccoId,
  });
}

export function useRecentMpesaTransactions(saccoId: string | null) {
  return useQuery({
    queryKey: paymentsKeys.recentMpesa(saccoId ?? ""),
    queryFn: () => api.listRecentMpesaTransactions(saccoId as string),
    enabled: !!saccoId,
  });
}
