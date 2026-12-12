import { z } from "zod";
import { anonDb, serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import { AppError, errors } from "@/shared/errors/app-error";
import { logger } from "@/shared/logging/logger";

/** AUTH-01 / AUTH-06 — thin wrappers over Supabase Auth. No custom hashing or token issuance. */

export const registerSchema = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
  password: z.string().min(10).max(128),
  displayName: z.string().trim().min(1).max(120).optional(),
});

export const loginSchema = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
  password: z.string().min(1).max(128),
});

export const refreshSchema = z.object({ refreshToken: z.string().min(10).max(4096) });
export const passwordResetSchema = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
});
export const passwordUpdateSchema = z.object({ newPassword: z.string().min(10).max(128) });

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: string | null;
  user: { id: string; email: string | null };
}

function toTokens(session: {
  access_token: string;
  refresh_token: string;
  expires_at?: number | undefined;
  user: { id: string; email?: string | undefined };
}): SessionTokens {
  return {
    accessToken: session.access_token,
    refreshToken: session.refresh_token,
    expiresAt: session.expires_at ? new Date(session.expires_at * 1000).toISOString() : null,
    user: { id: session.user.id, email: session.user.email ?? null },
  };
}

export type RegisterResult =
  { status: "SIGNED_IN"; session: SessionTokens } | { status: "CONFIRMATION_PENDING" };

export async function register(input: z.infer<typeof registerSchema>): Promise<RegisterResult> {
  const { data, error } = await anonDb().auth.signUp({
    email: input.email,
    password: input.password,
    options: { emailRedirectTo: `${getEnv().PUBLIC_FRONTEND_URL}/auth/confirmed` },
  });
  if (error) {
    if (error.code === "weak_password") {
      throw errors.validation([
        { path: "password", message: "Password does not meet the strength requirements." },
      ]);
    }
    // Generic outcome for existing accounts and other provider errors (no account enumeration).
    logger.warn({ code: error.code }, "sign-up did not create a session");
    return { status: "CONFIRMATION_PENDING" };
  }
  if (data.user && input.displayName) {
    await serviceDb().from("profiles").update({ display_name: input.displayName }).eq("id", data.user.id);
  }
  if (!data.session) return { status: "CONFIRMATION_PENDING" };
  return { status: "SIGNED_IN", session: toTokens(data.session) };
}

export async function login(input: z.infer<typeof loginSchema>): Promise<SessionTokens> {
  const { data, error } = await anonDb().auth.signInWithPassword(input);
  if (error) throw errors.unauthenticated("Invalid email or password.");
  return toTokens(data.session);
}

export async function refresh(input: z.infer<typeof refreshSchema>): Promise<SessionTokens> {
  const { data, error } = await anonDb().auth.refreshSession({ refresh_token: input.refreshToken });
  if (error || !data.session) throw errors.unauthenticated("The refresh token is invalid or expired.");
  return toTokens(data.session);
}

export async function logout(accessToken: string): Promise<void> {
  const { error } = await serviceDb().auth.admin.signOut(accessToken, "local");
  if (error) throw errors.unauthenticated("The session is invalid or expired.");
}

export async function requestPasswordReset(input: z.infer<typeof passwordResetSchema>): Promise<void> {
  const { error } = await anonDb().auth.resetPasswordForEmail(input.email, {
    redirectTo: `${getEnv().PUBLIC_FRONTEND_URL}/auth/reset-password`,
  });
  // Always generic: never reveal whether the address exists.
  if (error) logger.warn({ code: error.code }, "password reset request not sent");
}

/** Requires the recovery session's access token (from the reset email link). */
export async function updatePassword(
  userId: string,
  input: z.infer<typeof passwordUpdateSchema>,
): Promise<void> {
  const { error } = await serviceDb().auth.admin.updateUserById(userId, { password: input.newPassword });
  if (error) {
    if (error.code === "weak_password") {
      throw errors.validation([
        { path: "newPassword", message: "Password does not meet the strength requirements." },
      ]);
    }
    throw new AppError("INTERNAL_ERROR", "The password could not be updated.", { cause: error });
  }
}

export async function currentUser(userId: string) {
  const db = serviceDb();
  const [user, profile, memberships, brandMemberships, artistLinks] = await Promise.all([
    db.auth.admin.getUserById(userId),
    db.from("profiles").select("display_name, is_platform_admin, created_at").eq("id", userId).maybeSingle(),
    db.from("festival_memberships").select("festival_id, role").eq("user_id", userId).eq("status", "ACTIVE"),
    db.from("brand_memberships").select("brand_id, role").eq("user_id", userId).eq("status", "ACTIVE"),
    db.from("artist_accounts").select("artist_id").eq("user_id", userId).eq("status", "ACTIVE"),
  ]);
  return {
    id: userId,
    email: user.data.user?.email ?? null,
    displayName: profile.data?.display_name ?? null,
    isPlatformAdmin: profile.data?.is_platform_admin ?? false,
    festivalRoles: (memberships.data ?? []).map((m) => ({ festivalId: m.festival_id, role: m.role })),
    brandRoles: (brandMemberships.data ?? []).map((m) => ({ brandId: m.brand_id, role: m.role })),
    artistIds: (artistLinks.data ?? []).map((a) => a.artist_id),
  };
}
