import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { queryClient } from "@/lib/queryClient";
import { useAuthStore } from "@/features/auth/store";
import { router } from "@/routes/router";
import "@/styles/globals.css";

/**
 * Waits for the auth store's initial session/context hydration before
 * mounting the router. Without this, a protected route's beforeLoad
 * could run while status is still "loading" and wrongly redirect to
 * /login on a hard refresh.
 */
function AuthGate() {
  const status = useAuthStore((s) => s.status);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const unsubscribe = useAuthStore.getState().initialize();
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (status !== "loading") setReady(true);
  }, [status]);

  useEffect(() => {
    if (ready) void router.invalidate();
  }, [status, ready]);

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <p className="text-sm text-slate-400">Loading…</p>
      </div>
    );
  }

  return <RouterProvider router={router} />;
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthGate />
    </QueryClientProvider>
  </StrictMode>,
);
