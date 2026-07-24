import { useQuery } from "@tanstack/react-query";
import * as api from "./api";

export const smsKeys = {
  all: ["sms_logs"] as const,
  member: (memberId: string) => [...smsKeys.all, "member", memberId] as const,
};

export function useMemberSmsLogs(memberId: string | undefined) {
  return useQuery({
    queryKey: smsKeys.member(memberId ?? ""),
    queryFn: () => api.listMemberSmsLogs(memberId as string),
    enabled: !!memberId,
  });
}
