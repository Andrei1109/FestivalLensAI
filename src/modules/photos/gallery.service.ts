import { z } from "zod";
import { storage } from "@/infrastructure/services";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import type { Principal } from "@/shared/contracts/identity";
import type { Database } from "@/shared/database/database.types";
import { mapDbError, must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";
import { decodeCursor, keysetFilter, paginationQuery, toPage } from "@/shared/http/pagination";
import { derivativeRef, matchArtists } from "./processing.service";

/**
 * PHOTO-11 gallery (organizers + artists, owner decision 2026-12-10), "my photos" for
 * uploaders, PHOTO-13 organizer moderation and authorized downloads (DISPLAY derivative only).
 */
type ModerationStatus = Database["public"]["Enums"]["photo_moderation_status"];
type ProcessingStatus = Database["public"]["Enums"]["photo_processing_status"];

export const galleryQuery = paginationQuery.extend({
  performanceId: z.uuid().optional(),
  capturedFrom: z.iso.datetime({ offset: true }).optional(),
  capturedTo: z.iso.datetime({ offset: true }).optional(),
});
export const organizerPhotosQuery = paginationQuery.extend({
  moderationStatus: z.enum(["PENDING", "APPROVED", "REJECTED", "PENDING_REVIEW", "HIDDEN"]).optional(),
  processingStatus: z
    .enum(["AWAITING_UPLOAD", "QUEUED", "PROCESSING", "COMPLETED", "FAILED", "UPLOAD_MISSING"])
    .optional(),
});
export const moderationSchema = z.object({ reason: z.string().trim().max(1000).optional() });

const PHOTO_COLUMNS =
  "id, festival_id, uploader_user_id, guest_session_id, width, height, captured_at, created_at, processing_status, moderation_status, reason_codes";

type PhotoRow = Pick<
  Database["public"]["Tables"]["photos"]["Row"],
  | "id"
  | "festival_id"
  | "uploader_user_id"
  | "guest_session_id"
  | "width"
  | "height"
  | "captured_at"
  | "created_at"
  | "processing_status"
  | "moderation_status"
  | "reason_codes"
>;

async function withUrls(rows: PhotoRow[]) {
  const ttl = getEnv().DOWNLOAD_URL_TTL_SECONDS;
  const ids = rows.map((r) => r.id);
  const assets =
    ids.length > 0
      ? must(
          await serviceDb()
            .from("photo_assets")
            .select("photo_id, kind")
            .in("photo_id", ids)
            .in("kind", ["THUMBNAIL", "PREVIEW"]),
        )
      : [];
  const has = new Set(assets.map((a) => `${a.photo_id}:${a.kind}`));
  const refs = rows.flatMap((r) =>
    (["THUMBNAIL", "PREVIEW"] as const)
      .filter((k) => has.has(`${r.id}:${k}`))
      .map((k) => ({ id: r.id, kind: k, ref: derivativeRef(r.festival_id, r.id, k) })),
  );
  const urls = await storage().createTemporaryAccessUrls(
    refs.map((r) => r.ref),
    ttl,
  );
  const byKey = new Map(refs.map((r, i) => [`${r.id}:${r.kind}`, urls[i]?.url ?? null]));
  return (r: PhotoRow) => ({
    thumbnailUrl: byKey.get(`${r.id}:THUMBNAIL`) ?? null,
    previewUrl: byKey.get(`${r.id}:PREVIEW`) ?? null,
  });
}

const cursorKey = (r: { created_at: string; id: string }) => ({
  t: new Date(r.created_at).toISOString(),
  id: r.id,
});

export type GalleryViewer = { kind: "organizer" } | { kind: "artist"; artistIds: string[] };

export async function listGallery(
  festivalId: string,
  viewer: GalleryViewer,
  query: z.infer<typeof galleryQuery>,
) {
  if (viewer.kind === "artist" && viewer.artistIds.length === 0) return { items: [], nextCursor: null };
  const select =
    viewer.kind === "artist" || query.performanceId
      ? `${PHOTO_COLUMNS}, artist_photo_associations!inner(artist_id, performance_id)`
      : PHOTO_COLUMNS;
  let q = serviceDb()
    .from("photos")
    .select(select)
    .eq("festival_id", festivalId)
    .eq("moderation_status", "APPROVED")
    .is("deleted_at", null);
  if (viewer.kind === "artist") q = q.in("artist_photo_associations.artist_id", viewer.artistIds);
  if (query.performanceId) q = q.eq("artist_photo_associations.performance_id", query.performanceId);
  if (query.capturedFrom) q = q.gte("captured_at", query.capturedFrom);
  if (query.capturedTo) q = q.lte("captured_at", query.capturedTo);
  const filter = keysetFilter("created_at", decodeCursor(query.cursor));
  if (filter) q = q.or(filter);
  const rows = must(
    await q
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(query.limit + 1),
  ) as unknown as PhotoRow[];
  // An artist may be associated through several performances: de-duplicate.
  const unique = [...new Map(rows.map((r) => [r.id, r])).values()];
  const urls = await withUrls(unique);
  return toPage(
    unique,
    query.limit,
    (r) => ({
      photoId: r.id,
      width: r.width,
      height: r.height,
      capturedAt: r.captured_at,
      createdAt: r.created_at,
      ...urls(r),
    }),
    cursorKey,
  );
}

function ownerFilter(principal: Principal) {
  if (principal.kind === "user") return { column: "uploader_user_id" as const, value: principal.userId };
  if (principal.kind === "guest")
    return { column: "guest_session_id" as const, value: principal.guestSessionId };
  throw errors.unauthenticated();
}

/** Uploader's own photos, every status, with their public reason codes. */
export async function listMyPhotos(
  principal: Principal,
  festivalId: string,
  query: z.infer<typeof paginationQuery>,
) {
  const owner = ownerFilter(principal);
  let q = serviceDb()
    .from("photos")
    .select(PHOTO_COLUMNS)
    .eq("festival_id", festivalId)
    .eq(owner.column, owner.value)
    .is("deleted_at", null);
  const filter = keysetFilter("created_at", decodeCursor(query.cursor));
  if (filter) q = q.or(filter);
  const rows = must(
    await q
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(query.limit + 1),
  );
  const urls = await withUrls(rows);
  return toPage(
    rows,
    query.limit,
    (r) => ({
      photoId: r.id,
      processingStatus: r.processing_status,
      moderationStatus: r.moderation_status,
      reasonCodes: r.reason_codes,
      capturedAt: r.captured_at,
      createdAt: r.created_at,
      ...urls(r),
    }),
    cursorKey,
  );
}

/** PHOTO-13 — organizer listing (all statuses) with check outcomes. */
export async function listOrganizerPhotos(
  festivalId: string,
  query: z.infer<typeof organizerPhotosQuery> & {
    moderationStatus?: ModerationStatus;
    processingStatus?: ProcessingStatus;
  },
) {
  let q = serviceDb()
    .from("photos")
    .select(PHOTO_COLUMNS)
    .eq("festival_id", festivalId)
    .is("deleted_at", null);
  if (query.moderationStatus) q = q.eq("moderation_status", query.moderationStatus);
  if (query.processingStatus) q = q.eq("processing_status", query.processingStatus);
  const filter = keysetFilter("created_at", decodeCursor(query.cursor));
  if (filter) q = q.or(filter);
  const rows = must(
    await q
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(query.limit + 1),
  );
  const visible = rows.slice(0, query.limit);
  const checks =
    visible.length > 0
      ? must(
          await serviceDb()
            .from("photo_validation_results")
            .select("photo_id, check_type, outcome, reason_code")
            .in(
              "photo_id",
              visible.map((r) => r.id),
            ),
        )
      : [];
  const urls = await withUrls(visible);
  return toPage(
    rows,
    query.limit,
    (r) => ({
      photoId: r.id,
      uploaderKind: r.uploader_user_id ? "user" : r.guest_session_id ? "guest" : "unknown",
      processingStatus: r.processing_status,
      moderationStatus: r.moderation_status,
      reasonCodes: r.reason_codes,
      checks: checks
        .filter((c) => c.photo_id === r.id)
        .map((c) => ({ type: c.check_type, outcome: c.outcome, reasonCode: c.reason_code })),
      width: r.width,
      height: r.height,
      capturedAt: r.captured_at,
      createdAt: r.created_at,
      ...urls(r),
    }),
    cursorKey,
  );
}

export async function moderatePhoto(
  accessToken: string,
  festivalId: string,
  photoId: string,
  to: "APPROVED" | "REJECTED" | "HIDDEN",
  reason: string | undefined,
  correlationId: string,
) {
  must(
    await serviceDb()
      .from("photos")
      .select("id")
      .eq("id", photoId)
      .eq("festival_id", festivalId)
      .is("deleted_at", null)
      .maybeSingle(),
    "Photo",
  );
  const { data, error } = await userDb(accessToken).rpc("moderate_photo", {
    p_photo_id: photoId,
    p_to: to,
    p_reason: reason ?? (null as unknown as string),
    p_correlation_id: correlationId,
  });
  if (error) {
    if (error.hint === "PHOTO_NOT_PROCESSED") throw errors.conflict("The photo is still being processed.");
    throw mapDbError(error, "Photo");
  }
  // Approval adds artist associations; rejection/hiding removes them.
  await matchArtists(photoId);
  return { photoId, moderationStatus: data };
}

export interface DownloadRights {
  isOrganizer: boolean;
  artistIds: string[];
}

/** Signed URL to the DISPLAY derivative (never the original). */
export async function createDownload(
  principal: Principal,
  festivalId: string,
  photoId: string,
  rights: DownloadRights,
) {
  const db = serviceDb();
  const photo = must(
    await db
      .from("photos")
      .select("id, festival_id, uploader_user_id, guest_session_id, moderation_status, processing_status")
      .eq("id", photoId)
      .eq("festival_id", festivalId)
      .is("deleted_at", null)
      .maybeSingle(),
    "Photo",
  );
  if (photo.moderation_status !== "APPROVED") throw errors.notFound("Photo");
  const owns =
    (principal.kind === "user" && photo.uploader_user_id === principal.userId) ||
    (principal.kind === "guest" && photo.guest_session_id === principal.guestSessionId);
  let allowed = rights.isOrganizer || owns;
  if (!allowed && rights.artistIds.length > 0) {
    const { data } = await db
      .from("artist_photo_associations")
      .select("photo_id")
      .eq("photo_id", photoId)
      .in("artist_id", rights.artistIds)
      .limit(1);
    allowed = (data?.length ?? 0) > 0;
  }
  if (!allowed) throw errors.notFound("Photo");
  const asset = await db
    .from("photo_assets")
    .select("kind")
    .eq("photo_id", photoId)
    .eq("kind", "DISPLAY")
    .maybeSingle();
  if (!asset.data) throw errors.conflict("The photo has no downloadable version yet.");
  const ttl = getEnv().DOWNLOAD_URL_TTL_SECONDS;
  const url = await storage().createTemporaryAccessUrl(derivativeRef(festivalId, photoId, "DISPLAY"), ttl);
  return { photoId, url: url.url, expiresAt: url.expiresAt.toISOString() };
}
