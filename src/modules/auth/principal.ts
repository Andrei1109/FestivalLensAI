import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import type { Principal } from "@/shared/contracts";
import { errors } from "@/shared/errors/app-error";
import { hmacHex } from "@/shared/security/tokens";

export const GUEST_SESSION_HEADER = "x-guest-session";

/** Resolved caller plus the raw access token (needed to build an RLS-scoped client). */
export interface RequestAuth {
  principal: Principal;
  /** Supabase access token for user principals; null otherwise. Never log it. */
  accessToken: string | null;
}

export function hashGuestToken(token: string): string {
  return hmacHex(getEnv().GUEST_SESSION_SECRET, `guest:${token}`);
}

function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+([A-Za-z0-9._-]{20,4096})$/.exec(header);
  if (!match?.[1]) throw errors.unauthenticated("Malformed Authorization header.");
  return match[1];
}

async function resolveUser(token: string): Promise<RequestAuth> {
  // getUser validates the token with Supabase Auth (detects revoked sessions).
  const { data, error } = await serviceDb().auth.getUser(token);
  if (error) throw errors.unauthenticated("The session is invalid or expired.");
  const { data: profile } = await serviceDb()
    .from("profiles")
    .select("is_platform_admin")
    .eq("id", data.user.id)
    .maybeSingle();
  return {
    principal: { kind: "user", userId: data.user.id, isPlatformAdmin: profile?.is_platform_admin ?? false },
    accessToken: token,
  };
}

async function resolveGuest(token: string): Promise<RequestAuth> {
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(token)) throw errors.unauthenticated("The guest session is invalid.");
  const { data } = await serviceDb()
    .from("guest_sessions")
    .select("id, festival_id, expires_at, revoked_at, last_seen_at")
    .eq("token_hash", hashGuestToken(token))
    .maybeSingle();
  if (!data || data.revoked_at || new Date(data.expires_at) <= new Date()) {
    throw errors.unauthenticated("The guest session is invalid or expired.");
  }
  // Throttled activity tracking (at most once per 5 minutes).
  if (!data.last_seen_at || Date.now() - new Date(data.last_seen_at).getTime() > 5 * 60_000) {
    await serviceDb()
      .from("guest_sessions")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", data.id);
  }
  return {
    principal: {
      kind: "guest",
      guestSessionId: data.id,
      festivalId: data.festival_id,
      expiresAt: new Date(data.expires_at),
    },
    accessToken: null,
  };
}

/**
 * Resolves the caller. A user token takes precedence over a guest token.
 * Invalid credentials are an error (never silently downgraded to anonymous).
 */
export async function resolveRequestAuth(req: Request): Promise<RequestAuth> {
  const token = bearerToken(req);
  if (token) return resolveUser(token);
  const guest = req.headers.get(GUEST_SESSION_HEADER);
  if (guest) return resolveGuest(guest);
  return { principal: { kind: "anonymous" }, accessToken: null };
}

export function requireUser(auth: RequestAuth): {
  userId: string;
  isPlatformAdmin: boolean;
  accessToken: string;
} {
  if (auth.principal.kind !== "user" || !auth.accessToken) {
    throw errors.unauthenticated();
  }
  return {
    userId: auth.principal.userId,
    isPlatformAdmin: auth.principal.isPlatformAdmin,
    accessToken: auth.accessToken,
  };
}
