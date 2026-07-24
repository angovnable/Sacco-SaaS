import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "./api";
import type { DisburseLoanInput, RecordLoanRepaymentInput, RequestLoanInput, ReviewLoanInput } from "./types";
import { membersKeys } from "@/features/members/hooks";
import { transactionsKeys } from "@/features/transactions/hooks";
import { smsKeys } from "@/features/sms/hooks";

export const loansKeys = {
  all: ["loans"] as const,
  products: (saccoId: string) => [...loansKeys.all, "products", saccoId] as const,
  list: (saccoId: string, statuses: string[]) => [...loansKeys.all, "list", saccoId, statuses.join(",")] as const,
  detail: (loanId: string) => [...loansKeys.all, "detail", loanId] as const,
  schedule: (loanId: string) => [...loansKeys.all, "schedule", loanId] as const,
  guarantors: (loanId: string) => [...loansKeys.all, "guarantors", loanId] as const,
};

export function useLoanProducts(saccoId: string | null) {
  return useQuery({
    queryKey: loansKeys.products(saccoId ?? ""),
    queryFn: () => api.listLoanProducts(saccoId as string),
    enabled: !!saccoId,
  });
}

export function useLoans(saccoId: string | null, statuses: string[]) {
  return useQuery({
    queryKey: loansKeys.list(saccoId ?? "", statuses),
    queryFn: () => api.listLoans(saccoId as string, statuses),
    enabled: !!saccoId,
  });
}

export function useLoan(loanId: string | undefined) {
  return useQuery({
    queryKey: loansKeys.detail(loanId ?? ""),
    queryFn: () => api.getLoan(loanId as string),
    enabled: !!loanId,
  });
}

export function useRepaymentSchedule(loanId: string | undefined) {
  return useQuery({
    queryKey: loansKeys.schedule(loanId ?? ""),
    queryFn: () => api.listRepaymentSchedule(loanId as string),
    enabled: !!loanId,
  });
}

export function useGuarantors(loanId: string | undefined) {
  return useQuery({
    queryKey: loansKeys.guarantors(loanId ?? ""),
    queryFn: () => api.listGuarantors(loanId as string),
    enabled: !!loanId,
  });
}

export function useRequestLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RequestLoanInput) => api.requestLoan(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: loansKeys.all });
    },
  });
}

export function useReviewLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ReviewLoanInput) => api.reviewLoan(input),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: loansKeys.all });
      void queryClient.invalidateQueries({ queryKey: loansKeys.detail(variables.loanId) });
    },
  });
}

/**
 * Disbursement moves money into a savings account and writes the
 * repayment schedule in one step, so it needs to invalidate loans,
 * transactions, and members caches together — same reasoning as
 * useRecordTransaction in the transactions feature.
 */
export function useDisburseLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DisburseLoanInput) => api.disburseLoan(input),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: loansKeys.all });
      void queryClient.invalidateQueries({ queryKey: loansKeys.detail(variables.loanId) });
      void queryClient.invalidateQueries({ queryKey: loansKeys.schedule(variables.loanId) });
      void queryClient.invalidateQueries({ queryKey: transactionsKeys.all });
      void queryClient.invalidateQueries({ queryKey: membersKeys.all });
      void queryClient.invalidateQueries({ queryKey: smsKeys.all });
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: smsKeys.all });
      }, 4000);
    },
  });
}

/** Same cross-feature invalidation reasoning as useDisburseLoan — a repayment is also a ledger + balance change. */
export function useRecordLoanRepayment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordLoanRepaymentInput) => api.recordLoanRepayment(input),
    onSuccess: (_result, variables) => {
      void queryClient.invalidateQueries({ queryKey: loansKeys.all });
      void queryClient.invalidateQueries({ queryKey: loansKeys.detail(variables.loanId) });
      void queryClient.invalidateQueries({ queryKey: loansKeys.schedule(variables.loanId) });
      void queryClient.invalidateQueries({ queryKey: transactionsKeys.all });
      void queryClient.invalidateQueries({ queryKey: membersKeys.all });
      void queryClient.invalidateQueries({ queryKey: smsKeys.all });
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: smsKeys.all });
      }, 4000);
    },
  });
}
