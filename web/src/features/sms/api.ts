import { supabase } from "@/lib/supabase";
import type { SmsLog } from "./types";

/**
 * Reads only — sms_logs is written exclusively by the
 * send-transaction-sms Edge Function using the service role (see
 * migration 20260722000013). The sms_logs_staff_select RLS policy
 * (migration 9) already scopes this to the caller's Sacco.
 */
export async function listMemberSmsLogs(memberId: string, limit = 10): Promise<SmsLog[]> {
  const { data, error } = await supabase
    .from("sms_logs")
    .select("*")
    .eq("member_id", memberId)
    .order("sent_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data as SmsLog[];
}
