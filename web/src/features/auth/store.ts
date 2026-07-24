import { create } from "zustand";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { fetchUserContext, signInWithPassword, signOut as apiSignOut } from "./api";
import type { Identity, UserContext } from "./types";

type AuthStatus = "loading" | "authenticated" | "unauthenticated";

interface AuthState {
  status: AuthStatus;
  session: Session | null;
  context: UserContext | null;
  /** The identity currently "active" in the UI (relevant if a user has >1). */
  activeIdentity: Identity | null;
  error: string | null;

  /** Wires up the Supabase auth listener. Call once at app bootstrap. */
  initialize: () => () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  setActiveIdentity: (identity: Identity) => void;
  refreshContext: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  status: "loading",
  session: null,
  context: null,
  activeIdentity: null,
  error: null,

  initialize: () => {
    // Resolve current session + context once on boot...
    (async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      await hydrate(session, set);
    })();

    // ...then keep it in sync with sign-in/sign-out/token refresh events.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      void hydrate(session, set);
    });

    return () => subscription.unsubscribe();
  },

  signIn: async (email, password) => {
    set({ error: null });
    try {
      const session = await signInWithPassword(email, password);
      await hydrate(session, set);
    } catch (err) {
      set({
        status: "unauthenticated",
        error: err instanceof Error ? err.message : "Sign-in failed.",
      });
      throw err;
    }
  },

  signOut: async () => {
    await apiSignOut();
    set({
      status: "unauthenticated",
      session: null,
      context: null,
      activeIdentity: null,
    });
  },

  setActiveIdentity: (identity) => set({ activeIdentity: identity }),

  refreshContext: async () => {
    const context = await fetchUserContext();
    set({
      context,
      activeIdentity: context?.primaryIdentity ?? get().activeIdentity,
    });
  },
}));

async function hydrate(
  session: Session | null,
  set: (partial: Partial<AuthState>) => void,
) {
  if (!session) {
    set({ status: "unauthenticated", session: null, context: null, activeIdentity: null });
    return;
  }

  try {
    const context = await fetchUserContext();
    set({
      status: "authenticated",
      session,
      context,
      activeIdentity: context?.primaryIdentity ?? null,
      error: null,
    });
  } catch (err) {
    set({
      status: "unauthenticated",
      session: null,
      context: null,
      activeIdentity: null,
      error: err instanceof Error ? err.message : "Could not load your account.",
    });
  }
}
