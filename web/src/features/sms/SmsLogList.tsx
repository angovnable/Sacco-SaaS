import { useMemberSmsLogs } from "./hooks";
import { SMS_TRIGGER_LABELS } from "./types";
import { Badge } from "@/components/ui/badge";

export function SmsLogList({ memberId }: { memberId: string }) {
  const { data: logs, isLoading, isError, error } = useMemberSmsLogs(memberId);

  if (isLoading) {
    return <p className="py-4 text-center text-sm text-slate-400">Loading…</p>;
  }
  if (isError) {
    return (
      <p className="py-4 text-center text-sm text-red-600">
        {error instanceof Error ? error.message : "Could not load SMS history."}
      </p>
    );
  }
  if (!logs || logs.length === 0) {
    return (
      <p className="py-4 text-center text-sm text-slate-400">
        No notifications sent yet. They're sent automatically after each deposit or withdrawal.
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {logs.map((log) => (
        <li key={log.id} className="flex items-start justify-between gap-4 border-b border-slate-50 pb-2 last:border-0">
          <div className="min-w-0">
            <p className="truncate text-sm text-slate-700">{log.message}</p>
            <p className="text-xs text-slate-400">
              {SMS_TRIGGER_LABELS[log.trigger_type]} ·{" "}
              {new Date(log.sent_at).toLocaleString("en-KE", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </p>
          </div>
          <Badge tone={log.status === "sent" ? "green" : "red"} className="shrink-0">
            {log.status === "sent" ? "Sent" : "Failed"}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
