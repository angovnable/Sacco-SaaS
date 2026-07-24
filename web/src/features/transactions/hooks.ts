import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "./api";
import type { RecordManualTransactionInput } from "./types";
import { membersKeys } from "@/features/members/hooks";
import { smsKeys } from "@/features/sms/hooks";

export const transactionsKeys = {
  all: ["transactions"] as const,
  account: (accountId: string) => [...transactionsKeys.all, "account", accountId] as const,
  recent: (saccoId: string) => [...transactionsKeys.all, "recent", saccoId] as const,
};

export function useAccountTransactions(accountId: string | undefined) {
  return useQuery({
    queryKey: transactionsKeys.account(accountId ?? ""),
    queryFn: () => api.listAccountTransactions(accountId as string),
    enabled: !!accountId,
  });
}

export function useRecentTransactions(saccoId: string | null) {
  return useQuery({
    queryKey: transactionsKeys.recent(saccoId ?? ""),
    queryFn: () => api.listRecentTransactions(saccoId as string),
    enabled: !!saccoId,
  });
}

/**
 * Recording a transaction changes both the ledger and the derived
 * account balance, and the account balance is shown from the members
 * feature (member detail, member list search), so invalidate across
 * both feature's query keys rather than just this one.
 */
export function useRecordTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordManualTransactionInput) => api.recordManualTransaction(input),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: transactionsKeys.all });
      void queryClient.invalidateQueries({ queryKey: transactionsKeys.account(variables.accountId) });
      void queryClient.invalidateQueries({ queryKey: membersKeys.all });

      // The SMS is sent asynchronously (trigger -> pg_net -> Edge
      // Function) after this RPC already returned, so an immediate
      // invalidate would usually just refetch "nothing new yet". Fire
      // one now for responsiveness and one shortly after to pick up
      // the delivery result once it lands.
      void queryClient.invalidateQueries({ queryKey: smsKeys.all });
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: smsKeys.all });
      }, 4000);
    },
  });
}
