import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatCurrency, formatDate } from "@/lib/format";
import { useAccountStatement, useSaccoLetterhead } from "./hooks";
import { generateStatementPdf, type StatementAccountInfo, type StatementMemberInfo } from "./generateStatementPdf";

function defaultStartDate(): string {
  const d = new Date();
  d.setDate(1); // first of the current month — a sensible default period
  return d.toISOString().slice(0, 10);
}

function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

interface StatementPanelProps {
  saccoId: string;
  member: StatementMemberInfo;
  account: StatementAccountInfo;
}

export function StatementPanel({ saccoId, member, account }: StatementPanelProps) {
  const [startDate, setStartDate] = useState(defaultStartDate());
  const [endDate, setEndDate] = useState(todayDate());
  const [rangeError, setRangeError] = useState<string | null>(null);

  const letterhead = useSaccoLetterhead(saccoId);
  const statement = useAccountStatement(account.id, { startDate, endDate });

  function validateRange(): boolean {
    if (startDate > endDate) {
      setRangeError("Start date must be on or before the end date.");
      return false;
    }
    setRangeError(null);
    return true;
  }

  async function handlePreview() {
    if (!validateRange()) return;
    await statement.refetch();
  }

  function handleDownload() {
    if (!letterhead.data || !statement.data) return;
    generateStatementPdf(letterhead.data, member, account, statement.data);
  }

  return (
    <div className="space-y-4 rounded-md border border-slate-100 bg-slate-50 p-4">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="statement-start">From</Label>
          <Input
            id="statement-start"
            type="date"
            value={startDate}
            max={endDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="statement-end">To</Label>
          <Input
            id="statement-end"
            type="date"
            value={endDate}
            min={startDate}
            max={todayDate()}
            onChange={(e) => setEndDate(e.target.value)}
          />
        </div>
      </div>

      {rangeError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{rangeError}</p>
      )}
      {(statement.isError || letterhead.isError) && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {statement.error instanceof Error
            ? statement.error.message
            : letterhead.error instanceof Error
              ? letterhead.error.message
              : "Could not load the statement."}
        </p>
      )}

      <div className="flex gap-2">
        <Button
          variant="secondary"
          onClick={() => void handlePreview()}
          disabled={statement.isFetching}
        >
          {statement.isFetching ? "Loading…" : "Preview"}
        </Button>
        <Button
          onClick={handleDownload}
          disabled={!statement.data || !letterhead.data || statement.isFetching}
        >
          Download PDF
        </Button>
      </div>

      {statement.data && (
        <div className="space-y-2 border-t border-slate-200 pt-3 text-sm">
          <div className="flex justify-between text-slate-600">
            <span>
              Opening balance ({formatDate(`${startDate}T00:00:00`)})
            </span>
            <span className="font-medium text-slate-900">
              {formatCurrency(statement.data.openingBalance)}
            </span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Closing balance ({formatDate(`${endDate}T00:00:00`)})</span>
            <span className="font-medium text-slate-900">
              {formatCurrency(statement.data.closingBalance)}
            </span>
          </div>
          <div className="flex justify-between text-slate-500">
            <span>Transactions in period</span>
            <span>{statement.data.transactions.length}</span>
          </div>
        </div>
      )}
    </div>
  );
}
