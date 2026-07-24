import { supabase } from "@/lib/supabase";
import { resolveUserContext, type RawUserContext, type UserContext } from "./types";

export async function signInWithPassword(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  });
  if (error) throw error;
  return data.session;
}

export async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

/**
 * Calls the get_my_context() RPC (migration 20260722000010) and
 * resolves it into the frontend's Identity shape. Returns null if
 * there's no session (RPC would just return an all-empty context).
 */
export async function fetchUserContext(): Promise<UserContext | null> {
  const session = await getSession();
  if (!session) return null;

  const { data, error } = await supabase.rpc("get_my_context");
  if (error) throw error;

  return resolveUserContext(data as RawUserContext);
}
