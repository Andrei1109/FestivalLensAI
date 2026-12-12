import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import { must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";
import { randomToken } from "@/shared/security/tokens";
import { hashGuestToken } from "./principal";

/**
 * AUTH-04 — Anonymous, festival-scoped, time-limited guest sessions.
 * The token (256-bit random) is returned once; only its HMAC is stored.
 */
export async function createGuestSession(festivalId: string) {
  const db = serviceDb();
  const { data: festival } = await db
    .from("festivals")
    .select("id, status")
    .eq("id", festivalId)
    .maybeSingle();
  if (!festival || !["PUBLISHED", "ACTIVE", "ENDED"].includes(festival.status))
    throw errors.notFound("Festival");

  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + getEnv().GUEST_SESSION_TTL_HOURS * 3600_000);
  const row = must(
    await db
      .from("guest_sessions")
      .insert({
        festival_id: festivalId,
        token_hash: hashGuestToken(token),
        expires_at: expiresAt.toISOString(),
      })
      .select("id")
      .single(),
    "Guest session",
  );
  return { sessionId: row.id, festivalId, token, expiresAt: expiresAt.toISOString() };
}

export async function revokeGuestSession(festivalId: string, sessionId: string, callerSessionId: string) {
  if (sessionId !== callerSessionId) throw errors.notFound("Guest session");
  const { error } = await serviceDb()
    .from("guest_sessions")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", sessionId)
    .eq("festival_id", festivalId)
    .is("revoked_at", null);
  if (error) throw errors.dependencyUnavailable(undefined, error);
}
