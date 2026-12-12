import QRCode from "qrcode";
import { z } from "zod";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import type { Database } from "@/shared/database/database.types";
import { mapDbError, maybe, must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";

/** FEST-02/03/05/06/09 — festival records, lifecycle, public page and QR code. */

type FestivalRow = Database["public"]["Tables"]["festivals"]["Row"];
export type FestivalStatus = Database["public"]["Enums"]["festival_status"];

const FESTIVAL_COLUMNS =
  "id, name, slug, description, timezone, starts_at, ends_at, upload_opens_at, upload_closes_at, status, created_at, updated_at, archived_at";

const isoDateTime = z.iso.datetime({ offset: true });

export const createFestivalSchema = z.object({
  name: z.string().trim().min(2).max(200),
  slug: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  description: z.string().max(5000).optional(),
  timezone: z.string().min(1).max(64),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  organizerUserId: z.uuid(),
});

export const updateFestivalSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    description: z.string().max(5000).nullable(),
    timezone: z.string().min(1).max(64),
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    uploadOpensAt: isoDateTime.nullable(),
    uploadClosesAt: isoDateTime.nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: "At least one field is required." });

export const transitionSchema = z.object({
  status: z.enum(["DRAFT", "PUBLISHED", "ACTIVE", "ENDED", "ARCHIVED"]),
});

export function toFestival(row: Omit<FestivalRow, "created_by">) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    timezone: row.timezone,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    uploadOpensAt: row.upload_opens_at,
    uploadClosesAt: row.upload_closes_at,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

/** Festivals where the user holds an active role (all festivals for platform admins). */
export async function listMyFestivals(userId: string, isPlatformAdmin: boolean) {
  const db = serviceDb();
  if (isPlatformAdmin) {
    const rows = must(
      await db.from("festivals").select(FESTIVAL_COLUMNS).order("starts_at", { ascending: false }),
    );
    return rows.map((r) => ({ ...toFestival(r), myRoles: [] as string[] }));
  }
  const memberships = must(
    await db
      .from("festival_memberships")
      .select("festival_id, role")
      .eq("user_id", userId)
      .eq("status", "ACTIVE"),
  );
  const ids = [...new Set(memberships.map((m) => m.festival_id))];
  if (ids.length === 0) return [];
  const rows = must(
    await db
      .from("festivals")
      .select(FESTIVAL_COLUMNS)
      .in("id", ids)
      .order("starts_at", { ascending: false }),
  );
  return rows.map((r) => ({
    ...toFestival(r),
    myRoles: memberships.filter((m) => m.festival_id === r.id).map((m) => m.role),
  }));
}

/** ADR-002: only platform admins (or operators via SQL). The DB function re-checks the caller. */
export async function createFestival(
  accessToken: string,
  input: z.infer<typeof createFestivalSchema>,
  corr: string,
) {
  if (new Date(input.endsAt) <= new Date(input.startsAt)) {
    throw errors.validation([{ path: "endsAt", message: "Must be after startsAt." }]);
  }
  const { data, error } = await userDb(accessToken).rpc("admin_create_festival", {
    p_name: input.name,
    p_slug: input.slug,
    p_timezone: input.timezone,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_organizer_user_id: input.organizerUserId,
    p_description: input.description,
    p_correlation_id: corr,
  });
  if (error) {
    if (error.code === "42501") throw errors.forbidden("Only platform administrators can create festivals.");
    if (error.code === "23505") throw errors.conflict("A festival with this slug already exists.");
    throw mapDbError(error, "Festival");
  }
  return getFestival(data, []);
}

export async function getFestival(festivalId: string, myRoles: readonly string[]) {
  const row = must(
    await serviceDb().from("festivals").select(FESTIVAL_COLUMNS).eq("id", festivalId).maybeSingle(),
    "Festival",
  );
  return { ...toFestival(row), myRoles: [...myRoles] };
}

export async function updateFestival(
  accessToken: string,
  festivalId: string,
  input: z.infer<typeof updateFestivalSchema>,
  myRoles: readonly string[],
) {
  const patch: Database["public"]["Tables"]["festivals"]["Update"] = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description;
  if (input.timezone !== undefined) patch.timezone = input.timezone;
  if (input.startsAt !== undefined) patch.starts_at = input.startsAt;
  if (input.endsAt !== undefined) patch.ends_at = input.endsAt;
  if (input.uploadOpensAt !== undefined) patch.upload_opens_at = input.uploadOpensAt;
  if (input.uploadClosesAt !== undefined) patch.upload_closes_at = input.uploadClosesAt;
  const { data, error } = await userDb(accessToken)
    .from("festivals")
    .update(patch)
    .eq("id", festivalId)
    .select(FESTIVAL_COLUMNS);
  if (error) {
    if (error.code === "22023")
      throw errors.validation([{ path: "timezone", message: "Unknown IANA timezone." }]);
    if (error.code === "23514") {
      throw errors.validation([{ path: "endsAt", message: "The festival or upload window is invalid." }]);
    }
    throw mapDbError(error, "Festival");
  }
  const row = data[0];
  if (!row) throw errors.notFound("Festival");
  return { ...toFestival(row), myRoles: [...myRoles] };
}

export async function transitionFestival(
  accessToken: string,
  festivalId: string,
  to: FestivalStatus,
  corr: string,
) {
  const { data, error } = await userDb(accessToken).rpc("transition_festival_status", {
    p_festival_id: festivalId,
    p_to: to,
    p_correlation_id: corr,
  });
  if (error) {
    if (error.hint === "INVALID_TRANSITION") {
      throw errors.conflict(
        `The festival cannot move to ${to} from its current status.`,
        "INVALID_STATE_TRANSITION",
      );
    }
    throw mapDbError(error, "Festival");
  }
  return { festivalId, status: data };
}

const PUBLIC_STATUSES: readonly FestivalStatus[] = ["PUBLISHED", "ACTIVE", "ENDED"];

/** FEST-05 — public page data: no internal ids of people, no geometry, no counts. */
export async function getPublicFestival(slug: string) {
  const db = serviceDb();
  const festival = maybe(
    await db
      .from("festivals")
      .select("id, name, slug, description, timezone, starts_at, ends_at, status")
      .eq("slug", slug)
      .maybeSingle(),
  );
  if (!festival || !PUBLIC_STATUSES.includes(festival.status)) throw errors.notFound("Festival");
  const [stages, performances] = await Promise.all([
    db
      .from("stages")
      .select("id, name, description")
      .eq("festival_id", festival.id)
      .is("archived_at", null)
      .order("name"),
    db
      .from("performances")
      .select("id, stage_id, artist_id, starts_at, ends_at")
      .eq("festival_id", festival.id)
      .eq("status", "SCHEDULED")
      .order("starts_at"),
  ]);
  const performanceRows = must(performances);
  const artistIds = [...new Set(performanceRows.map((p) => p.artist_id))];
  const artistRows =
    artistIds.length > 0 ? must(await db.from("artists").select("id, name").in("id", artistIds)) : [];
  const artistName = new Map(artistRows.map((a) => [a.id, a.name]));
  return {
    id: festival.id,
    name: festival.name,
    slug: festival.slug,
    description: festival.description,
    timezone: festival.timezone,
    startsAt: festival.starts_at,
    endsAt: festival.ends_at,
    status: festival.status,
    stages: must(stages).map((s) => ({ id: s.id, name: s.name, description: s.description })),
    schedule: performanceRows.map((p) => ({
      performanceId: p.id,
      stageId: p.stage_id,
      artistName: artistName.get(p.artist_id) ?? null,
      startsAt: p.starts_at,
      endsAt: p.ends_at,
    })),
  };
}

/** FEST-06 — QR code pointing at the public festival page. */
export async function festivalQr(festivalId: string, format: "svg" | "png") {
  const row = must(
    await serviceDb().from("festivals").select("slug").eq("id", festivalId).maybeSingle(),
    "Festival",
  );
  const target = `${getEnv().PUBLIC_FRONTEND_URL}/f/${row.slug}`;
  if (format === "svg") {
    return {
      contentType: "image/svg+xml",
      body: await QRCode.toString(target, { type: "svg", margin: 2 }),
      target,
    };
  }
  const png = await QRCode.toBuffer(target, { type: "png", margin: 2, width: 1024 });
  return { contentType: "image/png", body: new Uint8Array(png), target };
}
