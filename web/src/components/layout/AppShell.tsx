import type { ReactNode } from "react";
import { useAuthStore } from "@/features/auth/store";
import { Button } from "@/components/ui/button";
import { RoleNav } from "./RoleNav";

export function AppShell({ children }: { children: ReactNode }) {
  const signOut = useAuthStore((s) => s.signOut);
  const session = useAuthStore((s) => s.session);

  return (
    <div className="flex min-h-screen">
      <aside className="w-64 shrink-0 border-r border-slate-200 bg-white">
        <div className="border-b border-slate-100 px-4 py-4">
          <span className="text-sm font-semibold text-slate-900">Sacco SaaS</span>
        </div>
        <RoleNav />
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-3">
          <span className="text-sm text-slate-500">{session?.user.email}</span>
          <Button variant="secondary" onClick={() => signOut()}>
            Sign out
          </Button>
        </header>
        <main className="flex-1 bg-slate-50 p-6">{children}</main>
      </div>
    </div>
  );
}
