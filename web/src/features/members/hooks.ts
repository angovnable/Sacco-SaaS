import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as api from "./api";
import type {
  AccountType,
  CreateMemberInput,
  MemberStatus,
} from "./types";
import type { ListMembersFilters } from "./api";

export const membersKeys = {
  all: ["members"] as const,
  list: (saccoId: string, filters: ListMembersFilters) =>
    [...membersKeys.all, "list", saccoId, filters] as const,
  detail: (memberId: string) => [...membersKeys.all, "detail", memberId] as const,
};

export function useMembers(saccoId: string | null, filters: ListMembersFilters = {}) {
  return useQuery({
    queryKey: membersKeys.list(saccoId ?? "", filters),
    queryFn: () => api.listMembers(saccoId as string, filters),
    enabled: !!saccoId,
  });
}

export function useMember(memberId: string | undefined) {
  return useQuery({
    queryKey: membersKeys.detail(memberId ?? ""),
    queryFn: () => api.getMember(memberId as string),
    enabled: !!memberId,
  });
}

export function useCreateMember() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateMemberInput) => api.createMember(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: membersKeys.all });
    },
  });
}

export function useUpdateMember(memberId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: api.UpdateMemberInput) => api.updateMember(memberId, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: membersKeys.detail(memberId) });
      void queryClient.invalidateQueries({ queryKey: membersKeys.all });
    },
  });
}

export function useUpdateMemberStatus(memberId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (status: MemberStatus) => api.updateMemberStatus(memberId, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: membersKeys.detail(memberId) });
      void queryClient.invalidateQueries({ queryKey: membersKeys.all });
    },
  });
}

export function useCreateSavingsAccount(memberId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (accountType: AccountType) =>
      api.createSavingsAccount(memberId, accountType),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: membersKeys.detail(memberId) });
    },
  });
}
