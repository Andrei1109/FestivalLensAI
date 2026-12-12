import { z } from "zod";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import { mapDbError, must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";
import { decodeCursor, paginationQuery, toPage } from "@/shared/http/pagination";
import { storage } from "@/infrastructure/services";
import { derivativeRef } from "@/modules/photos/processing.service";

/**
 * ART-03 performances, ART-06 matched photos, ART-07 favorites, ART-08 publication,
 * ART-09 download. Every query is scoped to the caller's linked artist profiles.
 */
export const artistScopeQuery = z.object({ artistId: z.uuid().optional() });

/** Picks the artist profile to act as: explicit `artistId` (must be linked) or the only linked one. */
export function resolveArtist(linked: string[], requested: string | undefined): string {
  if (requested) {
    if (!linked.includes(requested)) throw errors.notFound("Artist");
    return requested;
  }
  const [only, ...rest] = linked;
  if (!only) throw errors.forbidden("This account is not linked to an artist profile.");
  if (rest.length > 0)
    throw errors.validation([{ path: "artistId", message: "Several artist profiles: choose one." }]);
  return only;
}

export async function listMyPerformances(artistIds: string[]) {
  if (artistIds.length === 0) return [];
  const db = serviceDb();
  const rows = must(
    await db
      .from("performances")
      .select("id, festival_id, stage_id, artist_id, starts_at, ends_at, status")
      .in("artist_id", artistIds)
      .order("starts_at"),
  );
  // Only festivals where the artist role is still active.
  const festivalIds = [...new Set(rows.map((r) => r.festival_id))];
  const [festivals, stages, counts] = await Promise.all([
    festivalIds.length
      ? db.from("festivals").select("id, name, timezone").in("id", festivalIds)
      : { data: [], error: null },
    rows.length
      ? db
          .from("stages")
          .select("id, name")
          .in("id", [...new Set(rows.map((r) => r.stage_id))])
      : { data: [], error: null },
    rows.length
      ? db
          .from("artist_photo_associations")
          .select("performance_id")
          .in(
            "performance_id",
            rows.map((r) => r.id),
          )
      : { data: [], error: null },
  ]);
  const festivalName = new Map(must(festivals).map((f) => [f.id, f]));
  const stageName = new Map(must(stages).map((s) => [s.id, s.name]));
  const photoCount = new Map<string, number>();
  for (const c of must(counts)) photoCount.set(c.performance_id, (photoCount.get(c.performance_id) ?? 0) + 1);
  return rows.map((r) => ({
    performanceId: r.id,
    artistId: r.artist_id,
    festivalId: r.festival_id,
    festivalName: festivalName.get(r.festival_id)?.name ?? null,
    timezone: festivalName.get(r.festival_id)?.timezone ?? null,
    stageId: r.stage_id,
    stageName: stageName.get(r.stage_id) ?? null,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    status: r.status,
    matchedPhotos: photoCount.get(r.id) ?? 0,
  }));
}

export const performancePhotosQuery = paginationQuery.extend({
  confidence: z.enum(["HIGH", "LOW"]).optional(),
});

export async function listPerformancePhotos(
  festivalId: string,
  performanceId: string,
  artistId: string,
  query: z.infer<typeof performancePhotosQuery>,
) {
  let q = serviceDb()
    .from("artist_photo_associations")
    .select(
      "photo_id, confidence, stage_match, created_at, photos!inner(id, width, height, captured_at, moderation_status, allow_artist_publication, deleted_at)",
    )
    .eq("performance_id", performanceId)
    .eq("artist_id", artistId)
    .eq("festival_id", festivalId)
    .eq("photos.moderation_status", "APPROVED")
    .is("photos.deleted_at", null);
  if (query.confidence) q = q.eq("confidence", query.confidence);
  const cursor = decodeCursor(query.cursor);
  if (cursor) q = q.or(`created_at.lt.${cursor.t},and(created_at.eq.${cursor.t},photo_id.lt.${cursor.id})`);
  const rows = must(
    await q
      .order("created_at", { ascending: false })
      .order("photo_id", { ascending: false })
      .limit(query.limit + 1),
  );
  const visible = rows.slice(0, query.limit);
  const ttl = getEnv().DOWNLOAD_URL_TTL_SECONDS;
  const urls = await storage().createTemporaryAccessUrls(
    visible.map((r) => derivativeRef(festivalId, r.photo_id, "THUMBNAIL")),
    ttl,
  );
  const favorites = new Set(
    visible.length
      ? must(
          await serviceDb()
            .from("artist_photo_favorites")
            .select("photo_id")
            .eq("artist_id", artistId)
            .in(
              "photo_id",
              visible.map((r) => r.photo_id),
            ),
        ).map((f) => f.photo_id)
      : [],
  );
  const thumb = new Map(visible.map((r, i) => [r.photo_id, urls[i]?.url ?? null]));
  return toPage(
    rows,
    query.limit,
    (r) => ({
      photoId: r.photo_id,
      confidence: r.confidence,
      stageMatch: r.stage_match,
      capturedAt: r.photos.captured_at,
      width: r.photos.width,
      height: r.photos.height,
      publishable: r.photos.allow_artist_publication,
      favorite: favorites.has(r.photo_id),
      thumbnailUrl: thumb.get(r.photo_id) ?? null,
    }),
    (r) => ({ t: new Date(r.created_at).toISOString(), id: r.photo_id }),
  );
}

async function associatedPhoto(artistId: string, photoId: string) {
  const { data } = await serviceDb()
    .from("artist_photo_associations")
    .select("festival_id, photos!inner(id, moderation_status, allow_artist_publication, deleted_at)")
    .eq("artist_id", artistId)
    .eq("photo_id", photoId)
    .eq("photos.moderation_status", "APPROVED")
    .is("photos.deleted_at", null)
    .limit(1);
  const row = data?.[0];
  if (!row) throw errors.notFound("Photo");
  return { festivalId: row.festival_id, allowPublication: row.photos.allow_artist_publication };
}

/** ART-07 — written with the artist's own token: RLS re-checks the association. */
export async function addFavorite(accessToken: string, userId: string, artistId: string, photoId: string) {
  const photo = await associatedPhoto(artistId, photoId);
  const { error } = await userDb(accessToken)
    .from("artist_photo_favorites")
    .upsert(
      { artist_id: artistId, photo_id: photoId, festival_id: photo.festivalId, created_by: userId },
      { onConflict: "artist_id,photo_id", ignoreDuplicates: true },
    );
  if (error) throw mapDbError(error, "Photo");
  return { artistId, photoId, favorite: true };
}

export async function removeFavorite(accessToken: string, artistId: string, photoId: string) {
  const { error } = await userDb(accessToken)
    .from("artist_photo_favorites")
    .delete()
    .eq("artist_id", artistId)
    .eq("photo_id", photoId);
  if (error) throw mapDbError(error, "Photo");
}

export async function listFavorites(artistId: string) {
  const rows = must(
    await serviceDb()
      .from("artist_photo_favorites")
      .select("photo_id, festival_id, created_at")
      .eq("artist_id", artistId)
      .order("created_at", { ascending: false })
      .limit(500),
  );
  const urls = await storage().createTemporaryAccessUrls(
    rows.map((r) => derivativeRef(r.festival_id, r.photo_id, "THUMBNAIL")),
    getEnv().DOWNLOAD_URL_TTL_SECONDS,
  );
  return rows.map((r, i) => ({
    photoId: r.photo_id,
    festivalId: r.festival_id,
    favoritedAt: r.created_at,
    thumbnailUrl: urls[i]?.url ?? null,
  }));
}

/** ART-08 — only photos whose uploader allowed artist publication. */
export async function publishPhoto(userId: string, artistId: string, photoId: string) {
  const photo = await associatedPhoto(artistId, photoId);
  if (!photo.allowPublication) {
    throw errors.forbidden("The uploader did not allow artist publication for this photo.");
  }
  const db = serviceDb();
  const existing = await db
    .from("photo_publications")
    .select("id, published_at")
    .eq("artist_id", artistId)
    .eq("photo_id", photoId)
    .eq("status", "PUBLISHED")
    .maybeSingle();
  if (existing.data)
    return { publicationId: existing.data.id, photoId, artistId, publishedAt: existing.data.published_at };
  const { data, error } = await db
    .from("photo_publications")
    .insert({ photo_id: photoId, festival_id: photo.festivalId, artist_id: artistId, published_by: userId })
    .select("id, published_at")
    .single();
  if (error) throw mapDbError(error, "Publication");
  return { publicationId: data.id, photoId, artistId, publishedAt: data.published_at };
}

export async function unpublishPhoto(userId: string, artistId: string, photoId: string) {
  const { data, error } = await serviceDb()
    .from("photo_publications")
    .update({ status: "REVOKED", revoked_at: new Date().toISOString(), revoked_by: userId })
    .eq("artist_id", artistId)
    .eq("photo_id", photoId)
    .eq("status", "PUBLISHED")
    .select("id");
  if (error) throw mapDbError(error, "Publication");
  if (data.length === 0) throw errors.notFound("Publication");
}

/** ART-09 — DISPLAY derivative of an associated, approved photo. */
export async function artistDownload(artistId: string, photoId: string) {
  const photo = await associatedPhoto(artistId, photoId);
  const ttl = getEnv().DOWNLOAD_URL_TTL_SECONDS;
  const url = await storage().createTemporaryAccessUrl(
    derivativeRef(photo.festivalId, photoId, "DISPLAY"),
    ttl,
  );
  return { photoId, url: url.url, expiresAt: url.expiresAt.toISOString() };
}
