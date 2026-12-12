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

export const FACE_DISCOVERY_CONTRACT_VERSION = "1.2.0";

type Session = Database["public"]["Tables"]["face_search_sessions"]["Row"];
const maxBytes = 10 * 1024 * 1024;
const mimeTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const searchInput = z.object({ consentAccepted: z.literal(true), consentVersion: z.string().max(32) });
const selfie = (festivalId: string, id: string) => ({
  area: "selfies-temp" as const,
  festivalId,
  key: `festivals/${festivalId}/searches/${id}/selfie`,
});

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
  input: z.infer<typeof searchInput>,
) {
  const env = getEnv();
  if (input.consentVersion !== env.FACE_CONSENT_VERSION) throw errors.conflict("Consent version changed.");
  const caller = owner(principal);
  const hash = sha256Hex(JSON.stringify([festivalId, caller.column, caller.id, key]));
  const id = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  const now = Date.now();
  const sessionExpiry = Math.min(
    now + env.FACE_SEARCH_TTL_HOURS * 3_600_000,
    principal.kind === "guest" ? principal.expiresAt.getTime() : Infinity,
  );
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
  const s = await loadOwned(festivalId, id, principal);
  await active(s);
  if (s.status !== "AWAITING_SELFIE") return { ...present(s), upload: null };
  if (!s.selfie_expires_at || Date.parse(s.selfie_expires_at) <= now) throw errors.notFound("Face search");
  const auth = await storage().createUploadAuthorization({
    object: selfie(festivalId, id),
    maxBytes,
    allowedContentTypes: mimeTypes,
  });
  return { ...present(s), upload: { method: "PUT", url: auth.uploadUrl, expiresAt: s.selfie_expires_at } };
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
    const object = await storage().verifyUploadedObject(selfie(festivalId, id));
    if (
      !object ||
      object.sizeBytes <= 0 ||
      object.sizeBytes > maxBytes ||
      !mimeTypes.some((type) => type === object.contentType)
    )
      throw errors.conflict("Upload a valid selfie first.");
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
    .select("photo_id, created_at, photos!inner(id,face_search_download)")
    .eq("search_id", id)
    .eq("festival_id", festivalId)
    .eq("photos.face_search_eligible", true)
    .eq("photos.moderation_status", "APPROVED")
    .is("photos.deleted_at", null)
    .contains("photos.face_search_audience", [
      principal.kind === "user" ? `user:${principal.userId}` : `guest:${owner(principal).id}`,
    ]);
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
    if (!match.photos.face_search_download) throw errors.notFound("Photo");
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
      canDownload: row.photos.face_search_download,
      previewUrl: byPhoto.get(row.photo_id) ?? null,
    }),
    (row) => ({ t: new Date(row.created_at).toISOString(), id: row.photo_id }),
  );
}

export async function removeSelfie(s: Pick<Session, "id" | "festival_id" | "selfie_deleted_at">) {
  if (s.selfie_deleted_at) return;
  await storage().deleteObjects([selfie(s.festival_id, s.id)]);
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
  const bytes = await storage().readObject(selfie(s.festival_id, id), { maxBytes });
  const valid = await metadata().validateImageFile(bytes, { maxBytes, maxPixels: getEnv().IMAGE_MAX_PIXELS });
  const found = valid.ok ? await embeddings(bytes) : null;
  const vector = found?.count === 1 && found.vectors.length === 1 ? found.vectors[0] : undefined;
  if (!vector) {
    const { error } = await db
      .from("face_search_sessions")
      .update({ status: "FAILED", failure_reason: "INVALID_SELFIE" })
      .eq("id", id)
      .eq("status", "PROCESSING");
    if (error) throw errors.dependencyUnavailable("Could not record face search failure.", error);
  } else {
    const model = faceModel();
    const { error } = await db.rpc("complete_face_search", {
      p_id: id,
      p_embedding: JSON.stringify(vector),
      p_provider: model.provider,
      p_model: model.version,
      p_threshold: getEnv().FACE_MATCH_THRESHOLD,
    });
    if (error) throw errors.dependencyUnavailable("Could not record matches.", error);
  }
  await removeSelfie(s);
}
