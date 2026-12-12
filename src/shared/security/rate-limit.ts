import { serviceDb } from "@/infrastructure/supabase/clients";
import { errors } from "@/shared/errors/app-error";
import { sha256Hex } from "@/shared/security/tokens";
import { logger } from "@/shared/logging/logger";

/**
 * QA-01 — Distributed fixed-window rate limiting backed by Postgres
 * (`public.rate_limit_hit`). Works across serverless instances.
 *
 * Limits are deliberately generous per IP because many attendees share festival
 * networks (NAT); tighter limits apply per session / per user.
 */
export const RATE_LIMITS = {
  guestSessionCreatePerIp: { windowSeconds: 60, max: 60 },
  authPerIp: { windowSeconds: 60, max: 30 },
  uploadInitPerPrincipal: { windowSeconds: 60, max: 20 },
  uploadCompletePerPrincipal: { windowSeconds: 60, max: 40 },
  faceSearchPerPrincipal: { windowSeconds: 3600, max: 10 },
  downloadPerPrincipal: { windowSeconds: 60, max: 120 },
  submissionCreatePerUser: { windowSeconds: 60, max: 10 },
  redeemPerUser: { windowSeconds: 60, max: 30 },
  redeemFailuresPerUser: { windowSeconds: 600, max: 20 },
  invitationPerUser: { windowSeconds: 3600, max: 100 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

/** Throws RATE_LIMITED when the bucket is exhausted. `subject` is hashed before storage. */
export async function enforceRateLimit(name: RateLimitName, subject: string): Promise<void> {
  const { windowSeconds, max } = RATE_LIMITS[name];
  const key = `${name}:${sha256Hex(subject).slice(0, 32)}`;
  const { data, error } = await serviceDb().rpc("rate_limit_hit", {
    p_key: key,
    p_window_seconds: windowSeconds,
    p_max: max,
  });
  if (error) {
    // Fail open on limiter outage so festival attendees are not locked out; logged for alerting.
    logger.error({ code: error.code, limiter: name }, "rate limiter unavailable");
    return;
  }
  const row = data[0];
  if (row && !row.allowed) throw errors.rateLimited(Math.max(1, row.retry_after_seconds));
}
