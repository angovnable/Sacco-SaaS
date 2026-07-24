import { useAccountTransactions } from "./hooks";
import { TRANSACTION_SOURCE_LABELS, TRANSACTION_TYPE_LABELS, isCreditType } from "./types";
import { formatCurrency } from "@/lib/format";
import { Badge } from "@/components/ui/badge";

export function TransactionHistoryTable({ accountId }: { accountId: string }) {
  const { data: transactions, isLoading, isError, error } = useAccountTransactions(accountId);

  if (isLoading) {
    return <p className="py-4 text-center text-sm text-slate-400">Loading history…</p>;
  }
  if (isError) {
    return (
      <p className="py-4 text-center text-sm text-red-600">
        {error instanceof Error ? error.message : "Could not load transaction history."}
      </p>
    );
  }
  if (!transactions || transactions.length === 0) {
    return <p className="py-4 text-center text-sm text-slate-400">No transactions yet.</p>;
  }

  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
          <th className="pb-2 font-medium">Date</th>
          <th className="pb-2 font-medium">Type</th>
          <th className="pb-2 font-medium">Source</th>
          <th className="pb-2 pr-0 text-right font-medium">Amount</th>
          <th className="pb-2 pl-4 text-right font-medium">Balance after</th>
        </tr>
      </thead>
      <tbody>
        {transactions.map((t) => (
          <tr key={t.id} className="border-b border-slate-50 last:border-0">
            <td className="py-2 pr-4 text-slate-500">
              {new Date(t.created_at).toLocaleString("en-KE", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </td>
            <td className="py-2 pr-4">
              <Badge tone={isCreditType(t.type) ? "green" : "amber"}>
                {TRANSACTION_TYPE_LABELS[t.type]}
              </Badge>
            </td>
            <td className="py-2 pr-4 text-slate-600">{TRANSACTION_SOURCE_LABELS[t.source]}</td>
            <td className="py-2 pr-0 text-right font-medium text-slate-900">
              {isCreditType(t.type) ? "+" : "−"}
              {formatCurrency(t.amount)}
            </td>
            <td className="py-2 pl-4 text-right text-slate-600">
              {t.balance_after !== null ? formatCurrency(t.balance_after) : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
