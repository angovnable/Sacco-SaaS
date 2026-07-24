import type { ReactNode } from "react";
import { useAuthStore } from "./store";
import type { AppRole } from "@/lib/permissions";

interface RoleGuardProps {
  allowed: AppRole[];
  children: ReactNode;
  fallback?: ReactNode;
}

/**
 * Belt-and-suspenders UI guard. The router's beforeLoad already keeps
 * users off routes they can't access; this catches the edge case
 * where a role changes (e.g. suspended) while a page is already open.
 */
export function RoleGuard({ allowed, children, fallback = null }: RoleGuardProps) {
  const activeIdentity = useAuthStore((s) => s.activeIdentity);

  if (!activeIdentity || activeIdentity.status !== "active") {
    return <>{fallback}</>;
  }
  if (!allowed.includes(activeIdentity.role)) {
    return <>{fallback}</>;
  }
  return <>{children}</>;
}
