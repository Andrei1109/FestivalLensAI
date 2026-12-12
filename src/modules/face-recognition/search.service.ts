import { z } from "zod";
import { jobs, metadata, storage } from "@/infrastructure/services";
import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import type { Principal } from "@/shared/contracts/identity";
import { must } from "@/shared/database/errors";
import type { Database } from "@/shared/database/database.types";
import { errors } from "@/shared/errors/app-error";
import { decodeCursor, toPage } from "@/shared/http/pagination";
import { sha256Hex } from "@/shared/security/tokens";
import { derivativeRef } from "@/modules/photos/processing.service";
import { embeddings, faceModel } from "./provider";

export const FACE_DISCOVERY_CONTRACT_VERSION = "1.3.0";

type Session = Database["public"]["Tables"]["face_search_sessions"]["Row"];
const maxBytes = 10 * 1024 * 1024;
const mimeTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_SCAN_FRAMES = 5;
/** Every live-scan frame must resemble frame 0, so one session cannot search for several people (ADR-017). */
export const SCAN_CONSISTENCY_MIN = 0.4;
export const searchInput = z.object({
  consentAccepted: z.literal(true),
  consentVersion: z.string().max(32),
  frames: z.number().int().min(1).max(MAX_SCAN_FRAMES).default(1),
});
/** Frame 0 keeps the original single-selfie key; later live-scan frames are suffixed. */
const selfie = (festivalId: string, id: string, frame = 0) => ({
  area: "selfies-temp" as const,
  festivalId,
  key: `festivals/${festivalId}/searches/${id}/selfie${frame === 0 ? "" : `-${String(frame)}`}`,
});
/** Every possible frame object, so deletion never depends on the stored frame count. */
export const allSelfieFrames = (festivalId: string, id: string) =>
  Array.from({ length: MAX_SCAN_FRAMES }, (_, frame) => selfie(festivalId, id, frame));
const frameIndexes = (s: Pick<Session, "selfie_frames">) =>
  Array.from({ length: s.selfie_frames }, (_, i) => i);

export function cosine(a: readonly number[], b: readonly number[]) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  a.forEach((x, i) => {
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  });
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * True when every frame resembles frame 0. The synthetic mock provider derives unrelated vectors from
 * different bytes, so the check only applies to real providers (mock is refused in production).
 */
export function scanConsistent(vectors: readonly (readonly number[])[], provider: string) {
  const front = vectors[0];
  if (!front || provider === "mock") return true;
  return vectors.every((vector) => cosine(front, vector) >= SCAN_CONSISTENCY_MIN);
}

export function requireFaceSearch() {
  if (!getEnv().FEATURE_FACE_SEARCH_ENABLED) throw errors.notFound("Face search");
}

function owner(principal: Principal) {
  if (principal.kind === "user") return { id: principal.userId, column: "user_id" as const };
  if (principal.kind === "guest")
    return { id: principal.guestSessionId, column: "guest_session_id" as const };
  throw errors.unauthenticated();
}

async function loadOwned(festivalId: string, id: string, principal: Principal) {
  const caller = owner(principal);
  return must(
    await serviceDb()
      .from("face_search_sessions")
      .select("*")
      .eq("festival_id", festivalId)
      .eq("id", id)
      .eq(caller.column, caller.id)
      .maybeSingle(),
    "Face search",
  );
}

function present(s: Session) {
  return { searchId: s.id, status: s.status, expiresAt: s.expires_at, failureReason: s.failure_reason };
}

async function active(s: Session) {
  if (s.status === "DELETED" || s.status === "EXPIRED" || Date.parse(s.expires_at) <= Date.now()) {
    throw errors.notFound("Face search");
  }
  const consent = must(
    await serviceDb()
      .from("consent_records")
      .select("id, withdrawn_at")
      .eq("id", s.consent_record_id)
      .eq("festival_id", s.festival_id)
      .maybeSingle(),
    "Face search",
  );
  if (consent.withdrawn_at) throw errors.notFound("Face search");
}

export async function createSearch(
  festivalId: string,
  principal: Principal,
  key: string,
  input: z.input<typeof searchInput>,
) {
  const env = getEnv();
  const frames = input.frames ?? 1;
  if (input.consentVersion !== env.FACE_CONSENT_VERSION) throw errors.conflict("Consent version changed.");
  const caller = owner(principal);
  const hash = sha256Hex(JSON.stringify([festivalId, caller.column, caller.id, key]));
  const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const now = Date.now();
  const sessionExpiry = Math.min(
    now + env.FACE_SEARCH_TTL_HOURS * 3_600_000,
    principal.kind === "guest" ? principal.expiresAt.getTime() : Infinity,
  );
  const existing = await serviceDb().from("face_search_sessions").select("id").eq("id", id).maybeSingle();
  if (existing.error) throw errors.dependencyUnavailable("Could not create face search.", existing.error);
  const { error } = await serviceDb().rpc("create_face_search", {
    p_id: id,
    p_festival: festivalId,
    p_owner: caller.id,
    p_guest: caller.column === "guest_session_id",
    p_version: input.consentVersion,
    p_expires: new Date(sessionExpiry).toISOString(),
    p_selfie_expires: new Date(
      Math.min(sessionExpiry, now + env.SELFIE_RETENTION_MINUTES * 60_000),
    ).toISOString(),
  });
  if (error) throw errors.dependencyUnavailable("Could not create face search.", error);
  let s = await loadOwned(festivalId, id, principal);
  await active(s);
  if (s.status !== "AWAITING_SELFIE") return { ...present(s), upload: null, uploads: [] };
  if (!s.selfie_expires_at || Date.parse(s.selfie_expires_at) <= now) throw errors.notFound("Face search");
  if (!existing.data && s.selfie_frames !== frames) {
    // The frame count is fixed by the request that created the session. The selfie_frames = 1 guard
    // keeps a concurrent first request from overwriting a count another one already set.
    const updated = await serviceDb()
      .from("face_search_sessions")
      .update({ selfie_frames: frames })
      .eq("id", id)
      .eq("status", "AWAITING_SELFIE")
      .eq("selfie_frames", 1)
      .select("*")
      .maybeSingle();
    if (updated.error) throw errors.dependencyUnavailable("Could not configure face scan.", updated.error);
    s = updated.data ?? (await loadOwned(festivalId, id, principal));
  }
  if (s.selfie_frames !== frames)
    throw errors.conflict("Idempotency-Key was used with a different frame count.");
  const expiresAt = s.selfie_expires_at;
  const uploads = await Promise.all(
    frameIndexes(s).map(async (frame) => {
      const auth = await storage().createUploadAuthorization({
        object: selfie(festivalId, id, frame),
        maxBytes,
        allowedContentTypes: mimeTypes,
      });
      return { frame, method: "PUT" as const, url: auth.uploadUrl, expiresAt };
    }),
  );
  const first = uploads[0];
  return {
    ...present(s),
    upload: first ? { method: first.method, url: first.url, expiresAt } : null,
    uploads,
  };
}

export async function completeSearch(
  festivalId: string,
  id: string,
  principal: Principal,
  correlationId: string,
) {
  const s = await loadOwned(festivalId, id, principal);
  await active(s);
  if (s.status !== "AWAITING_SELFIE" && s.status !== "PROCESSING") return present(s);
  if (!s.selfie_expires_at || Date.parse(s.selfie_expires_at) <= Date.now())
    throw errors.notFound("Face search");
  if (s.status === "AWAITING_SELFIE") {
    for (const frame of frameIndexes(s)) {
      const object = await storage().verifyUploadedObject(selfie(festivalId, id, frame));
      if (
        !object ||
        object.sizeBytes <= 0 ||
        object.sizeBytes > maxBytes ||
        !mimeTypes.some((type) => type === object.contentType)
      )
        throw errors.conflict(
          frame === 0 ? "Upload a valid selfie first." : "Upload every scan frame first.",
        );
    }
    const { error } = await serviceDb()
      .from("face_search_sessions")
      .update({ status: "PROCESSING" })
      .eq("id", id)
      .eq("status", "AWAITING_SELFIE");
    if (error) throw errors.dependencyUnavailable("Could not complete face upload.", error);
  }
  await jobs().enqueue({
    type: "face_search.process",
    payload: { searchId: id },
    idempotencyKey: id,
    festivalId,
    correlationId,
  });
  return { ...present(s), status: "PROCESSING" };
}

export async function getSearch(festivalId: string, id: string, principal: Principal) {
  const s = await loadOwned(festivalId, id, principal);
  await active(s);
  const pending = await serviceDb()
    .from("photos")
    .select("id", { count: "exact", head: true })
    .eq("festival_id", festivalId)
    .eq("face_search_eligible", true)
    .eq("moderation_status", "APPROVED")
    .is("deleted_at", null)
    .neq("face_index_status", "INDEXED");
  if (pending.error) throw errors.dependencyUnavailable("Could not load indexing status.", pending.error);
  return { ...present(s), pendingPhotos: pending.count ?? 0 };
}

function visibleMatches(festivalId: string, id: string, principal: Principal) {
  return serviceDb()
    .from("face_search_results")
    .select("photo_id, created_at, photos!inner(id)")
    .eq("search_id", id)
    .eq("festival_id", festivalId)
    .eq("photos.face_search_eligible", true)
    .eq("photos.moderation_status", "APPROVED")
    .is("photos.deleted_at", null)
    .or(
      `face_search_audience.cs.{festival},face_search_audience.cs.{${principal.kind === "user" ? `user:${principal.userId}` : `guest:${owner(principal).id}`}}`,
      { referencedTable: "photos" },
    );
}

/** Older deployments can serve matched previews before the download grant migration is applied. */
async function downloadPermissions(photoIds: string[]): Promise<Set<string>> {
  if (!photoIds.length) return new Set();
  const { data, error } = await serviceDb()
    .from("photos")
    .select("id,face_search_download")
    .in("id", photoIds);
  if (error?.code === "42703" || error?.code === "PGRST204") return new Set();
  if (error) throw errors.dependencyUnavailable("Could not load download permissions.", error);
  return new Set(data.filter((p) => p.face_search_download).map((p) => p.id));
}

export async function downloadMatch(festivalId: string, id: string, photoId: string, principal: Principal) {
  requireFaceSearch();
  async function authorize() {
    const session = await loadOwned(festivalId, id, principal);
    await active(session);
    if (session.status !== "COMPLETED") throw errors.notFound("Photo");
    const match = must(
      await visibleMatches(festivalId, id, principal).eq("photo_id", photoId).maybeSingle(),
      "Photo",
    );
    if (!(await downloadPermissions([match.photo_id])).has(photoId)) throw errors.notFound("Photo");
  }
  await authorize();
  const link = await storage().createTemporaryAccessUrl(
    derivativeRef(festivalId, photoId, "DISPLAY"),
    Math.min(60, getEnv().DOWNLOAD_URL_TTL_SECONDS),
  );
  await authorize();
  const url = new URL(link.url);
  url.searchParams.set("download", photoId + ".jpg");
  return { photoId, url: url.toString(), expiresAt: link.expiresAt.toISOString() };
}

export async function searchResults(
  festivalId: string,
  id: string,
  principal: Principal,
  limit: number,
  value?: string,
) {
  const s = await loadOwned(festivalId, id, principal);
  await active(s);
  if (s.status !== "COMPLETED") return { items: [], nextCursor: null };
  const cursor = decodeCursor(value);
  const query = visibleMatches(festivalId, id, principal)
    .order("created_at", { ascending: false })
    .order("photo_id", { ascending: false })
    .limit(limit + 1);
  if (cursor) query.or(`created_at.lt.${cursor.t},and(created_at.eq.${cursor.t},photo_id.lt.${cursor.id})`);
  const rows = must(await query);
  const downloadable = await downloadPermissions(rows.slice(0, limit).map((r) => r.photo_id));
  const urls = await storage().createTemporaryAccessUrls(
    rows.slice(0, limit).map((row) => derivativeRef(festivalId, row.photo_id, "PREVIEW")),
    getEnv().DOWNLOAD_URL_TTL_SECONDS,
  );
  await active(await loadOwned(festivalId, id, principal));
  const byPhoto = new Map(rows.slice(0, limit).map((row, index) => [row.photo_id, urls[index]?.url ?? null]));
  return toPage(
    rows,
    limit,
    (row) => ({
      photoId: row.photo_id,
      canDownload: downloadable.has(row.photo_id),
      previewUrl: byPhoto.get(row.photo_id) ?? null,
    }),
    (row) => ({ t: new Date(row.created_at).toISOString(), id: row.photo_id }),
  );
}

export async function removeSelfie(s: Pick<Session, "id" | "festival_id" | "selfie_deleted_at">) {
  if (s.selfie_deleted_at) return;
  await storage().deleteObjects(allSelfieFrames(s.festival_id, s.id));
  const { error } = await serviceDb()
    .from("face_search_sessions")
    .update({ selfie_deleted_at: new Date().toISOString() })
    .eq("id", s.id);
  if (error) throw errors.dependencyUnavailable("Could not record selfie deletion.", error);
}

export async function deleteSearch(festivalId: string, id: string, principal: Principal) {
  const s = await loadOwned(festivalId, id, principal);
  const { error } = await serviceDb().rpc("withdraw_face_search", { p_id: id });
  if (error) throw errors.dependencyUnavailable("Could not withdraw search.", error);
  await removeSelfie(s);
}

export async function runSearch(id: string) {
  if (!getEnv().FEATURE_FACE_SEARCH_ENABLED) return;
  const db = serviceDb();
  const s = must(await db.from("face_search_sessions").select("*").eq("id", id).maybeSingle(), "Face search");
  if (s.status !== "PROCESSING") return;
  await active(s);
  if (!s.selfie_expires_at || Date.parse(s.selfie_expires_at) <= Date.now()) return;
  const vectors: number[][] = [];
  let failure: "INVALID_SELFIE" | "INCONSISTENT_SCAN" | null = null;
  for (const frame of frameIndexes(s)) {
    const bytes = await storage().readObject(selfie(s.festival_id, id, frame), { maxBytes });
    const valid = await metadata().validateImageFile(bytes, {
      maxBytes,
      maxPixels: getEnv().IMAGE_MAX_PIXELS,
    });
    const found = valid.ok ? await embeddings(bytes) : null;
    const vector = found?.count === 1 && found.vectors.length === 1 ? found.vectors[0] : undefined;
    if (!vector) {
      failure = "INVALID_SELFIE";
      break;
    }
    vectors.push(vector);
  }
  if (!failure && !scanConsistent(vectors, faceModel().provider)) failure = "INCONSISTENT_SCAN";
  if (failure) {
    const { error } = await db
      .from("face_search_sessions")
      .update({ status: "FAILED", failure_reason: failure })
      .eq("id", id)
      .eq("status", "PROCESSING");
    if (error) throw errors.dependencyUnavailable("Could not record face search failure.", error);
  } else {
    const model = faceModel();
    const { error } = await db.rpc("complete_face_search_scan", {
      p_id: id,
      p_embeddings: vectors,
      p_provider: model.provider,
      p_model: model.version,
      p_threshold: getEnv().FACE_MATCH_THRESHOLD,
    });
    if (error) throw errors.dependencyUnavailable("Could not record matches.", error);
  }
  await removeSelfie(s);
}
