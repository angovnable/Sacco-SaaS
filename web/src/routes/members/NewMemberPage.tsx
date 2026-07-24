import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useAuthStore } from "@/features/auth/store";
import { useCreateMember } from "@/features/members/hooks";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";

export function NewMemberPage() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const saccoId = activeIdentity?.saccoId ?? null;
  const navigate = useNavigate();
  const createMember = useCreateMember();

  const [fullName, setFullName] = useState("");
  const [idNumber, setIdNumber] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [email, setEmail] = useState("");
  const [nextOfKinName, setNextOfKinName] = useState("");
  const [nextOfKinPhone, setNextOfKinPhone] = useState("");
  const [openSharesAccount, setOpenSharesAccount] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!saccoId) {
      setFormError("No active Sacco context. Sign in as Sacco staff to add members.");
      return;
    }

    try {
      const result = await createMember.mutateAsync({
        saccoId,
        fullName,
        idNumber,
        phoneNumber,
        email: email || undefined,
        nextOfKinName: nextOfKinName || undefined,
        nextOfKinPhone: nextOfKinPhone || undefined,
        openSharesAccount,
      });
      void navigate({ to: "/members/$memberId", params: { memberId: result.member_id } });
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Could not create member.");
    }
  }

  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <CardHeader>
          <CardTitle>Add member</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="fullName">Full name</Label>
              <Input
                id="fullName"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="idNumber">National ID number</Label>
                <Input
                  id="idNumber"
                  required
                  value={idNumber}
                  onChange={(e) => setIdNumber(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phoneNumber">Phone number</Label>
                <Input
                  id="phoneNumber"
                  required
                  placeholder="07xxxxxxxx"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="email">Email (optional)</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="nextOfKinName">Next of kin name</Label>
                <Input
                  id="nextOfKinName"
                  value={nextOfKinName}
                  onChange={(e) => setNextOfKinName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="nextOfKinPhone">Next of kin phone</Label>
                <Input
                  id="nextOfKinPhone"
                  value={nextOfKinPhone}
                  onChange={(e) => setNextOfKinPhone(e.target.value)}
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input
                type="checkbox"
                checked={openSharesAccount}
                onChange={(e) => setOpenSharesAccount(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              Open a shares account immediately
            </label>

            {formError && (
              <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                {formError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => void navigate({ to: "/members" })}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMember.isPending}>
                {createMember.isPending ? "Creating…" : "Create member"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
