import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getEnv } from "@/shared/config/env";
import type { Database } from "@/shared/database/database.types";

export type Db = SupabaseClient<Database>;

const noSession = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } as const;

let serviceSingleton: Db | undefined;

/**
 * TRUSTED PATH ONLY: bypasses RLS. Use in workers, guest flows (after token
 * validation) and explicitly authorized admin workflows. Never expose to clients.
 */
export function serviceDb(): Db {
  if (!serviceSingleton) {
    const env = getEnv();
    serviceSingleton = createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: noSession,
    });
  }
  return serviceSingleton;
}

/** Client acting as the authenticated user: every query is subject to RLS. */
export function userDb(accessToken: string): Db {
  const env = getEnv();
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: noSession,
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

/** Anonymous client for Supabase Auth flows (sign-in, sign-up, refresh). */
export function anonDb(): Db {
  const env = getEnv();
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, { auth: noSession });
}
