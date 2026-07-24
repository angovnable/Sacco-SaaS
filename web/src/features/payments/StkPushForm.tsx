import { useState, type FormEvent } from "react";
import { useInitiateStkPush, useStkPushStatus } from "./hooks";
import { STK_STATUS_LABELS, isTerminalStkStatus } from "./types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatCurrency } from "@/lib/format";

interface StkPushFormProps {
  accountId: string;
  /** Shown in the form header, e.g. "Jane Wanjiru · Regular Savings". */
  accountLabel: string;
  currentBalance: number;
  /** Pre-fills the phone field, typically the member's phone on file. */
  defaultPhoneNumber?: string;
}

/**
 * M-Pesa STK Push entry point, backed by initiate_mpesa_stk_push()
 * (migration 20260722000014). Submitting only creates a pending
 * request — the actual prompt reaches the member's phone
 * asynchronously, so this polls the request's status via
 * useStkPushStatus() until it resolves.
 */
export function StkPushForm({ accountId, accountLabel, currentBalance, defaultPhoneNumber }: StkPushFormProps) {
  const initiateStkPush = useInitiateStkPush();

  const [phoneNumber, setPhoneNumber] = useState(defaultPhoneNumber ?? "");
  const [amount, setAmount] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);

  const status = useStkPushStatus(activeRequestId);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = Number(amount);
    if (!amount || Number.isNaN(parsedAmount) || parsedAmount <= 0) {
      setFormError("Enter an amount greater than zero.");
      return;
    }
    if (!phoneNumber.trim()) {
      setFormError("Enter the phone number to send the STK push to.");
      return;
    }

    try {
      const result = await initiateStkPush.mutateAsync({
        accountId,
        phoneNumber: phoneNumber.trim(),
        amount: parsedAmount,
      });
      setActiveRequestId(result.id);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not start the M-Pesa push.");
    }
  }

  const isPolling = !!activeRequestId && status.data && !isTerminalStkStatus(status.data.status);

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
          <Label htmlFor={`phone-${accountId}`}>Phone number</Label>
          <Input
            id={`phone-${accountId}`}
            placeholder="07XX XXX XXX"
            required
            value={phoneNumber}
            onChange={(e) => setPhoneNumber(e.target.value)}
            disabled={!!isPolling}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`amount-${accountId}`}>Amount (KES)</Label>
          <Input
            id={`amount-${accountId}`}
            type="number"
            min="1"
            step="0.01"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            disabled={!!isPolling}
          />
        </div>
      </div>

      {formError && (
        <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
      )}

      {activeRequestId && status.data && (
        <StkPushStatusBanner status={status.data.status} resultDesc={status.data.result_desc} />
      )}

      <div className="flex justify-end">
        <Button type="submit" disabled={initiateStkPush.isPending || !!isPolling}>
          {initiateStkPush.isPending
            ? "Sending…"
            : isPolling
              ? "Awaiting confirmation…"
              : "Send STK push"}
        </Button>
      </div>
    </form>
  );
}

function StkPushStatusBanner({
  status,
  resultDesc,
}: {
  status: "pending" | "dispatch_failed" | "failed" | "completed";
  resultDesc: string | null;
}) {
  if (status === "pending") {
    return (
      <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-700">
        {STK_STATUS_LABELS.pending} Ask the member to check their phone and enter their M-Pesa PIN.
      </p>
    );
  }
  if (status === "completed") {
    return (
      <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">
        Payment received and posted to the account.
      </p>
    );
  }
  return (
    <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
      <Badge tone="red" className="mr-2">
        {STK_STATUS_LABELS[status]}
      </Badge>
      {resultDesc ?? "The push did not complete. You can try again."}
    </p>
  );
}
