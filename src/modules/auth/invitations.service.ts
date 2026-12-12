import { z } from "zod";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import { mapDbError, must } from "@/shared/database/errors";
import { AppError, errors } from "@/shared/errors/app-error";
import { writeAudit } from "@/shared/audit/audit";
import { randomToken, sha256Hex } from "@/shared/security/tokens";

/**
 * AUTH-05 / BRAND-07 — Invitations. One generic table for festival roles and brand
 * members. Tokens are random (256 bits), stored as SHA-256, bound to an email and
 * returned once to the inviter for delivery (no email provider is configured yet).
 */

export const festivalInvitationSchema = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
  role: z.enum(["ORGANIZER", "ARTIST"]),
  artistId: z.uuid().optional(),
});

export const brandInvitationSchema = z.object({
  email: z
    .email()
    .max(320)
    .transform((e) => e.toLowerCase()),
  brandRole: z.enum(["OWNER", "MANAGER", "STAFF"]),
});

export const acceptInvitationSchema = z.object({ token: z.string().min(32).max(128) });

function expiry(): string {
  return new Date(Date.now() + getEnv().INVITATION_TTL_HOURS * 3600_000).toISOString();
}

function issued(id: string, token: string, expiresAt: string) {
  return { invitationId: id, invitationToken: token, expiresAt };
}

export async function createFestivalInvitation(
  festivalId: string,
  inviterId: string,
  input: z.infer<typeof festivalInvitationSchema>,
) {
  const db = serviceDb();
  if (input.artistId) {
    if (input.role !== "ARTIST")
      throw errors.validation([{ path: "artistId", message: "Only for role ARTIST." }]);
    const { data } = await db
      .from("festival_artists")
      .select("id")
      .eq("festival_id", festivalId)
      .eq("artist_id", input.artistId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (!data)
      throw errors.validation([{ path: "artistId", message: "Artist is not assigned to this festival." }]);
  }
  const token = randomToken(32);
  const expiresAt = expiry();
  const { data, error } = await db
    .from("invitations")
    .insert({
      kind: "FESTIVAL_ROLE",
      festival_id: festivalId,
      role: input.role,
      artist_id: input.artistId ?? null,
      email: input.email,
      token_hash: sha256Hex(token),
      invited_by: inviterId,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505")
      throw errors.conflict("A pending invitation already exists for this email and role.");
    throw mapDbError(error, "Invitation");
  }
  return issued(data.id, token, expiresAt);
}

export async function createBrandInvitation(
  brandId: string,
  inviterId: string,
  input: z.infer<typeof brandInvitationSchema>,
) {
  const token = randomToken(32);
  const expiresAt = expiry();
  const { data, error } = await serviceDb()
    .from("invitations")
    .insert({
      kind: "BRAND_MEMBER",
      brand_id: brandId,
      brand_role: input.brandRole,
      email: input.email,
      token_hash: sha256Hex(token),
      invited_by: inviterId,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") throw errors.conflict("A pending invitation already exists for this email.");
    throw mapDbError(error, "Invitation");
  }
  return issued(data.id, token, expiresAt);
}

export async function acceptInvitation(accessToken: string, token: string, correlationId: string) {
  const { data, error } = await userDb(accessToken).rpc("accept_invitation", {
    p_token_hash: sha256Hex(token),
    p_correlation_id: correlationId,
  });
  if (error) {
    if (error.hint === "INVALID_INVITATION") {
      throw new AppError(
        "NOT_FOUND",
        "The invitation is invalid, expired, revoked or for another email address.",
      );
    }
    throw mapDbError(error, "Invitation");
  }
  const row = data[0];
  if (!row) throw errors.notFound("Invitation");
  return {
    invitationId: row.invitation_id,
    kind: row.kind,
    festivalId: row.festival_id,
    role: row.role,
    brandId: row.brand_id,
    artistId: row.artist_id,
  };
}

export async function listFestivalInvitations(festivalId: string) {
  const rows = must(
    await serviceDb()
      .from("invitations")
      .select("id, role, artist_id, email, expires_at, accepted_at, revoked_at, created_at")
      .eq("festival_id", festivalId)
      .eq("kind", "FESTIVAL_ROLE")
      .order("created_at", { ascending: false })
      .limit(200),
  );
  return rows.map((r) => ({
    id: r.id,
    role: r.role,
    artistId: r.artist_id,
    email: r.email,
    status: r.revoked_at
      ? "REVOKED"
      : r.accepted_at
        ? "ACCEPTED"
        : new Date(r.expires_at) <= new Date()
          ? "EXPIRED"
          : "PENDING",
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  }));
}

export async function revokeInvitation(
  scope: { festivalId?: string; brandId?: string },
  invitationId: string,
) {
  let query = serviceDb()
    .from("invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", invitationId)
    .is("accepted_at", null)
    .is("revoked_at", null);
  if (scope.festivalId) query = query.eq("festival_id", scope.festivalId);
  if (scope.brandId) query = query.eq("brand_id", scope.brandId);
  const { data, error } = await query.select("id");
  if (error) throw mapDbError(error, "Invitation");
  if (data.length === 0) throw errors.notFound("Invitation");
}

export async function listFestivalMembers(festivalId: string) {
  const rows = must(
    await serviceDb()
      .from("festival_memberships")
      .select(
        "id, user_id, role, status, created_at, revoked_at, profiles!festival_memberships_user_id_fkey(display_name)",
      )
      .eq("festival_id", festivalId)
      .order("created_at", { ascending: true })
      .limit(1000),
  );
  return rows.map((r) => ({
    memberId: r.id,
    userId: r.user_id,
    displayName: r.profiles.display_name ?? null,
    role: r.role,
    status: r.status,
    createdAt: r.created_at,
    revokedAt: r.revoked_at,
  }));
}

export async function revokeFestivalMember(
  festivalId: string,
  memberId: string,
  actorId: string,
  correlationId: string,
) {
  const db = serviceDb();
  const { data, error } = await db
    .from("festival_memberships")
    .update({ status: "REVOKED", revoked_at: new Date().toISOString() })
    .eq("id", memberId)
    .eq("festival_id", festivalId)
    .eq("status", "ACTIVE")
    .select("id, user_id, role");
  if (error) {
    if (error.code === "23514") throw errors.conflict("A festival must keep at least one active organizer.");
    throw mapDbError(error, "Member");
  }
  const row = data[0];
  if (!row) throw errors.notFound("Member");
  await auditMembership(festivalId, actorId, row.id, row.role, correlationId);
}

async function auditMembership(
  festivalId: string,
  actorId: string,
  memberId: string,
  role: string,
  correlationId: string,
) {
  await writeAudit({
    actorUserId: actorId,
    festivalId,
    action: "membership.revoked",
    resourceType: "festival_membership",
    resourceId: memberId,
    correlationId,
    metadata: { role },
  });
}
