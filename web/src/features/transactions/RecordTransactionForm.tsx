import { useState, type FormEvent } from "react";
import { useRecordTransaction } from "./hooks";
import type { ManualTransactionSource, ManualTransactionType } from "./types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/format";

interface RecordTransactionFormProps {
  accountId: string;
  /** Shown in the form header, e.g. "Jane Wanjiru · Regular Savings". */
  accountLabel: string;
  currentBalance: number;
  onPosted?: (balanceAfter: number) => void;
}

/**
 * Deposit/withdrawal entry form backed by record_manual_transaction()
 * (migration 20260722000012). Manual entry only — 'cash'/'bank'
 * source, 'deposit'/'withdrawal' type; loans and M-Pesa are posted by
 * their own flows in later phases.
 */
export function RecordTransactionForm({
  accountId,
  accountLabel,
  currentBalance,
  onPosted,
}: RecordTransactionFormProps) {
  const recordTransaction = useRecordTransaction();

  const [type, setType] = useState<ManualTransactionType>("deposit");
  const [source, setSource] = useState<ManualTransactionSource>("cash");
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [lastPosted, setLastPosted] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setLastPosted(null);

    const parsedAmount = Number(amount);
    if (!amount || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setFormError("Enter an amount greater than zero.");
      return;
    }
    if (type === "withdrawal" && parsedAmount > currentBalance) {
      setFormError(
        `Insufficient balance: available ${formatCurrency(currentBalance)}, requested ${formatCurrency(parsedAmount)}.`,
      );
      return;
    }

    try {
      const result = await recordTransaction.mutateAsync({
        accountId,
        type,
        amount: parsedAmount,
        source,
        reference: reference || undefined,
      });
      setLastPosted(
        `${type === "deposit" ? "Deposited" : "Withdrew"} ${formatCurrency(parsedAmount)}. New balance: ${formatCurrency(result.balance_after)}.`,
      );
      setAmount("");
      setReference("");
      onPosted?.(result.balance_after);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not record transaction.");
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-900">{accountLabel}</p>
        <p className="text-sm text-slate-500">
          Balance: <span className="font-medium text-slate-900">{formatCurrency(currentBalance)}</span>
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor={`type-${accountId}`}>Type</Label>
          <Select
            id={`type-${accountId}`}
            value={type}
            onChange={(e) => setType(e.target.value as ManualTransactionType)}
          >
            <option value="deposit">Deposit</option>
            <option value="withdrawal">Withdrawal</option>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`source-${accountId}`}>Source</Label>
          <Select
            id={`source-${accountId}`}
            value={source}
            onChange={(e) => setSource(e.target.value as ManualTransactionSource)}
          >
            <option value="cash">Cash</option>
            <option value="bank">Bank</option>
          </Select>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor={`amount-${accountId}`}>Amount (KES)</Label>
          <Input
            id={`amount-${accountId}`}
            type="number"
            min="0.01"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`reference-${accountId}`}>Reference (optional)</Label>
          <Input
            id={`reference-${accountId}`}
            placeholder="Receipt / voucher #"
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </div>
      </div>

      {formError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
      )}
      {lastPosted && !formError && (
        <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">{lastPosted}</p>
      )}

      <div className="flex justify-end">
        <Button type="submit" disabled={recordTransaction.isPending}>
          {recordTransaction.isPending
            ? "Posting…"
            : type === "deposit"
              ? "Record deposit"
              : "Record withdrawal"}
        </Button>
      </div>
    </form>
  );
}
