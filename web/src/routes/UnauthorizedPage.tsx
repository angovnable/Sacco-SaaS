import { Link } from "@tanstack/react-router";
import { useAuthStore } from "@/features/auth/store";
import { ROLE_HOME_PATH } from "@/lib/permissions";
import { Button } from "@/components/ui/button";

export function UnauthorizedPage() {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);
  const homePath = activeIdentity ? ROLE_HOME_PATH[activeIdentity.role] : "/login";

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 p-4 text-center">
      <h1 className="text-lg font-semibold text-slate-900">Not authorized</h1>
      <p className="max-w-sm text-sm text-slate-500">
        Your account doesn&apos;t have access to that page. If you think this
        is a mistake, contact your Sacco admin.
      </p>
      <Link to={homePath}>
        <Button>Back to my dashboard</Button>
      </Link>
    </div>
  );
}
