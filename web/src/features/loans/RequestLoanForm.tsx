import { useState } from "react";
import { useMembers } from "@/features/members/hooks";
import { useAuthStore } from "@/features/auth/store";
import { useLoanProducts, useRequestLoan } from "./hooks";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

interface MemberOption {
  id: string;
  full_name: string;
  member_number: string;
}

/**
 * Loan request entry point, backed by request_loan() (migration
 * 20260722000015). Any active staff member can submit on a member's
 * behalf, matching the same staff-or-self authorization the RPC
 * itself checks.
 */
export function RequestLoanForm() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const saccoId = activeIdentity?.saccoId ?? null;

  const { data: products } = useLoanProducts(saccoId);
  const requestLoan = useRequestLoan();

  const [memberSearch, setMemberSearch] = useState("");
  const [selectedMember, setSelectedMember] = useState<MemberOption | null>(null);
  const { data: memberResults, isLoading: memberSearchLoading } = useMembers(
    memberSearch.trim() && !selectedMember ? saccoId : null,
    { search: memberSearch, status: "active" },
  );

  const [loanProductId, setLoanProductId] = useState("");
  const [principal, setPrincipal] = useState("");
  const [termMonths, setTermMonths] = useState("");

  const [guarantorSearch, setGuarantorSearch] = useState("");
  const [guarantors, setGuarantors] = useState<MemberOption[]>([]);
  const { data: guarantorResults } = useMembers(
    guarantorSearch.trim() ? saccoId : null,
    { search: guarantorSearch, status: "active" },
  );

  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const selectedProduct = products?.find((p) => p.id === loanProductId);

  async function handleSubmit() {
    setFormError(null);
    setSuccessMessage(null);

    if (!selectedMember) {
      setFormError("Search for and select a member first.");
      return;
    }
    if (!loanProductId) {
      setFormError("Choose a loan product.");
      return;
    }
    const parsedPrincipal = Number(principal);
    const parsedTerm = Number(termMonths);
    if (!principal || Number.isNaN(parsedPrincipal) || parsedPrincipal <= 0) {
      setFormError("Enter an amount greater than zero.");
      return;
    }
    if (!termMonths || !Number.isInteger(parsedTerm) || parsedTerm <= 0) {
      setFormError("Enter a whole number of months.");
      return;
    }

    try {
      await requestLoan.mutateAsync({
        memberId: selectedMember.id,
        loanProductId,
        principal: parsedPrincipal,
        termMonths: parsedTerm,
        guarantorMemberIds: guarantors.map((g) => g.id),
      });
      setSuccessMessage(`Loan request submitted for ${selectedMember.full_name}.`);
      setSelectedMember(null);
      setMemberSearch("");
      setLoanProductId("");
      setPrincipal("");
      setTermMonths("");
      setGuarantors([]);
      setGuarantorSearch("");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not submit the loan request.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label>Member</Label>
        {selectedMember ? (
          <div className="flex items-center justify-between rounded-md border border-slate-200 px-3 py-2 text-sm">
            <span>
              {selectedMember.full_name} <span className="text-slate-400">{selectedMember.member_number}</span>
            </span>
            <button
              type="button"
              onClick={() => setSelectedMember(null)}
              className="text-slate-500 hover:text-slate-700"
            >
              Change
            </button>
          </div>
        ) : (
          <>
            <Input
              placeholder="Search member by name, member #, or phone"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
            />
            {memberSearch.trim() && (
              <div className="rounded-md border border-slate-100">
                {memberSearchLoading && <p className="p-2 text-sm text-slate-400">Searching…</p>}
                {!memberSearchLoading && memberResults?.length === 0 && (
                  <p className="p-2 text-sm text-slate-400">No active members match.</p>
                )}
                {!memberSearchLoading &&
                  memberResults?.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setSelectedMember(m);
                        setMemberSearch("");
                      }}
                      className="flex w-full items-center justify-between border-b border-slate-50 px-3 py-2 text-left text-sm last:border-0 hover:bg-slate-50"
                    >
                      <span>{m.full_name}</span>
                      <span className="text-slate-400">{m.member_number}</span>
                    </button>
                  ))}
              </div>
            )}
          </>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="loan-product">Loan product</Label>
        <select
          id="loan-product"
          value={loanProductId}
          onChange={(e) => setLoanProductId(e.target.value)}
          className="w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
        >
          <option value="">Select a product…</option>
          {products?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} — {p.interest_rate}% · up to {p.max_multiplier}x savings · max {p.max_term_months}mo
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="loan-principal">Amount requested (KES)</Label>
          <Input
            id="loan-principal"
            type="number"
            min="1"
            step="0.01"
            value={principal}
            onChange={(e) => setPrincipal(e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="loan-term">Term (months)</Label>
          <Input
            id="loan-term"
            type="number"
            min="1"
            max={selectedProduct?.max_term_months}
            value={termMonths}
            onChange={(e) => setTermMonths(e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label>Guarantors (optional)</Label>
        <div className="flex flex-wrap gap-2">
          {guarantors.map((g) => (
            <span
              key={g.id}
              className="flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-700"
            >
              {g.full_name}
              <button
                type="button"
                onClick={() => setGuarantors((prev) => prev.filter((x) => x.id !== g.id))}
                className="text-slate-400 hover:text-slate-600"
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <Input
          placeholder="Search a member to add as guarantor"
          value={guarantorSearch}
          onChange={(e) => setGuarantorSearch(e.target.value)}
        />
        {guarantorSearch.trim() && (
          <div className="rounded-md border border-slate-100">
            {guarantorResults
              ?.filter((m) => m.id !== selectedMember?.id && !guarantors.some((g) => g.id === m.id))
              .map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setGuarantors((prev) => [...prev, m]);
                    setGuarantorSearch("");
                  }}
                  className="flex w-full items-center justify-between border-b border-slate-50 px-3 py-2 text-left text-sm last:border-0 hover:bg-slate-50"
                >
                  <span>{m.full_name}</span>
                  <span className="text-slate-400">{m.member_number}</span>
                </button>
              ))}
          </div>
        )}
        <p className="text-xs text-slate-400">
          Guaranteed amount is split evenly across however many guarantors are named. Approval isn't blocked on
          guarantor acceptance — it's shown to the reviewing officer for context.
        </p>
      </div>

      {formError && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}
      {successMessage && (
        <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-700">{successMessage}</p>
      )}

      <div className="flex justify-end">
        <Button onClick={handleSubmit} disabled={requestLoan.isPending}>
          {requestLoan.isPending ? "Submitting…" : "Submit request"}
        </Button>
      </div>
    </div>
  );
}
