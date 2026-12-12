import { randomUUID } from "node:crypto";
import { z } from "zod";
import { jobs, storage } from "@/infrastructure/services";
import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import type { Principal } from "@/shared/contracts/identity";
import type { StorageObjectRef } from "@/shared/contracts/storage";
import { mapDbError, maybe, must } from "@/shared/database/errors";
import { AppError, errors } from "@/shared/errors/app-error";

/**
 * PHOTO-02 — direct, multiple, idempotent uploads.
 *   1. init: creates an upload session + one photo row per file, returns signed upload URLs
 *   2. the client PUTs each file straight to Storage (bytes never pass through the API)
 *   3. complete: verifies every object (exists, size), queues processing jobs
 */
export const ALLOWED_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const initUploadSchema = z.object({
  files: z
    .array(z.object({ contentType: z.enum(ALLOWED_CONTENT_TYPES), sizeBytes: z.number().int().positive() }))
    .min(1),
  termsAccepted: z.literal(true),
  termsVersion: z.string().min(1).max(32),
  allowArtistPublication: z.boolean().default(false),
});
export type InitUploadInput = z.infer<typeof initUploadSchema>;

type Uploader = { kind: "user"; userId: string } | { kind: "guest"; guestSessionId: string };

export function uploaderOf(principal: Principal): Uploader {
  if (principal.kind === "user") return { kind: "user", userId: principal.userId };
  if (principal.kind === "guest") return { kind: "guest", guestSessionId: principal.guestSessionId };
  throw errors.unauthenticated("A user or guest session is required to upload.");
}

const ownerColumns = (u: Uploader) =>
  u.kind === "user"
    ? { uploader_user_id: u.userId, guest_session_id: null }
    : { uploader_user_id: null, guest_session_id: u.guestSessionId };

export const originalRef = (festivalId: string, photoId: string): StorageObjectRef => ({
  area: "festival-photos-original",
  festivalId,
  key: `festivals/${festivalId}/photos/${photoId}/original`,
});

async function assertAcceptingUploads(festivalId: string) {
  const env = getEnv();
  const { data, error } = await serviceDb().rpc("festival_upload_window", {
    p_festival_id: festivalId,
    p_grace: `${String(env.UPLOAD_GRACE_HOURS)} hours`,
  });
  if (error) throw mapDbError(error, "Festival");
  const w = data[0];
  if (!w) throw errors.notFound("Festival");
  const now = Date.now();
  // Unpublished festivals do not exist for uploaders.
  if (!["PUBLISHED", "ACTIVE", "ENDED"].includes(w.status)) throw errors.notFound("Festival");
  if (now < new Date(w.opens_at).getTime() || now > new Date(w.closes_at).getTime()) {
    throw new AppError("FESTIVAL_NOT_ACCEPTING_UPLOADS", "This festival is not accepting uploads right now.");
  }
}

interface PhotoRow {
  id: string;
  declared_content_type: string;
  declared_size_bytes: number;
  processing_status: string;
}

async function issueUploadUrls(
  festivalId: string,
  session: { id: string; expires_at: string },
  photos: PhotoRow[],
) {
  const env = getEnv();
  const items = await Promise.all(
    photos.map(async (p) => {
      if (p.processing_status !== "AWAITING_UPLOAD") {
        return { photoId: p.id, status: p.processing_status, upload: null };
      }
      const auth = await storage().createUploadAuthorization({
        object: originalRef(festivalId, p.id),
        maxBytes: env.UPLOAD_MAX_FILE_BYTES,
        allowedContentTypes: ALLOWED_CONTENT_TYPES,
      });
      return {
        photoId: p.id,
        status: p.processing_status,
        upload: {
          method: "PUT",
          url: auth.uploadUrl,
          headers: { "content-type": p.declared_content_type, "x-upsert": "false" },
          maxBytes: env.UPLOAD_MAX_FILE_BYTES,
        },
      };
    }),
  );
  return { uploadId: session.id, expiresAt: session.expires_at, items };
}

const sameRequest = (photos: PhotoRow[], input: InitUploadInput) =>
  photos.length === input.files.length &&
  input.files.every(
    (f, i) =>
      photos[i]?.declared_content_type === f.contentType && photos[i].declared_size_bytes === f.sizeBytes,
  );

async function findSession(festivalId: string, uploader: Uploader, idempotencyKey: string) {
  let q = serviceDb()
    .from("upload_sessions")
    .select("id, status, expires_at")
    .eq("festival_id", festivalId)
    .eq("idempotency_key", idempotencyKey);
  q =
    uploader.kind === "user"
      ? q.eq("uploader_user_id", uploader.userId)
      : q.eq("guest_session_id", uploader.guestSessionId);
  return maybe(await q.maybeSingle());
}

async function sessionPhotos(sessionId: string): Promise<PhotoRow[]> {
  return must(
    await serviceDb()
      .from("photos")
      .select("id, declared_content_type, declared_size_bytes, processing_status, created_at")
      .eq("upload_session_id", sessionId)
      .order("created_at")
      .order("id"),
  );
}

export async function initUpload(
  principal: Principal,
  festivalId: string,
  input: InitUploadInput,
  idempotencyKey: string,
) {
  const env = getEnv();
  const uploader = uploaderOf(principal);
  if (input.files.length > env.UPLOAD_MAX_FILES_PER_SESSION) {
    throw errors.validation([
      { path: "files", message: `At most ${String(env.UPLOAD_MAX_FILES_PER_SESSION)} files per upload.` },
    ]);
  }
  const tooLarge = input.files.findIndex((f) => f.sizeBytes > env.UPLOAD_MAX_FILE_BYTES);
  if (tooLarge >= 0) {
    throw new AppError("PAYLOAD_TOO_LARGE", `File ${String(tooLarge)} exceeds the maximum size.`, {
      fieldIssues: [{ path: `files.${String(tooLarge)}.sizeBytes`, message: "Too large." }],
    });
  }
  if (input.termsVersion !== env.PHOTO_TERMS_VERSION) {
    throw errors.validation([{ path: "termsVersion", message: "Please accept the current upload terms." }]);
  }

  const existing = await findSession(festivalId, uploader, idempotencyKey);
  if (existing) return replay(festivalId, existing, input);

  await assertAcceptingUploads(festivalId);
  const db = serviceDb();
  const expiresAt = new Date(Date.now() + env.UPLOAD_URL_TTL_SECONDS * 1000).toISOString();
  const { data: session, error } = await db
    .from("upload_sessions")
    .insert({
      festival_id: festivalId,
      idempotency_key: idempotencyKey,
      expires_at: expiresAt,
      ...ownerColumns(uploader),
    })
    .select("id, status, expires_at")
    .single();
  if (error) {
    if (error.code === "23505") {
      const raced = await findSession(festivalId, uploader, idempotencyKey);
      if (raced) return replay(festivalId, raced, input);
    }
    throw mapDbError(error, "Upload");
  }

  const base = Date.now();
  const rows = input.files.map((f, i) => {
    const id = randomUUID();
    return {
      id,
      festival_id: festivalId,
      upload_session_id: session.id,
      storage_key: originalRef(festivalId, id).key,
      declared_content_type: f.contentType,
      declared_size_bytes: f.sizeBytes,
      terms_version: input.termsVersion,
      allow_artist_publication: input.allowArtistPublication,
      // Strictly increasing creation times keep the file order stable for replays.
      created_at: new Date(base + i).toISOString(),
      ...ownerColumns(uploader),
    };
  });
  const inserted = await db.from("photos").insert(rows);
  if (inserted.error) throw mapDbError(inserted.error, "Photo");
  return { created: true, ...(await issueUploadUrls(festivalId, session, await sessionPhotos(session.id))) };
}

async function replay(
  festivalId: string,
  session: { id: string; status: string; expires_at: string },
  input: InitUploadInput,
) {
  const photos = await sessionPhotos(session.id);
  if (!sameRequest(photos, input)) {
    throw errors.conflict("This Idempotency-Key was already used with a different request.");
  }
  if (session.status !== "OPEN" || new Date(session.expires_at).getTime() < Date.now()) {
    return {
      created: false,
      uploadId: session.id,
      expiresAt: session.expires_at,
      items: photos.map((p) => ({ photoId: p.id, status: p.processing_status, upload: null })),
    };
  }
  return { created: false, ...(await issueUploadUrls(festivalId, session, photos)) };
}

/** Completion is allowed until the session TTL plus this grace (slow mobile uploads). */
const COMPLETE_GRACE_MS = 15 * 60_000;

export async function completeUpload(
  principal: Principal,
  festivalId: string,
  uploadId: string,
  correlationId: string,
) {
  const uploader = uploaderOf(principal);
  const db = serviceDb();
  let q = db
    .from("upload_sessions")
    .select("id, status, expires_at")
    .eq("id", uploadId)
    .eq("festival_id", festivalId);
  q =
    uploader.kind === "user"
      ? q.eq("uploader_user_id", uploader.userId)
      : q.eq("guest_session_id", uploader.guestSessionId);
  const session = must(await q.maybeSingle(), "Upload");
  const photos = await sessionPhotos(session.id);

  if (session.status === "OPEN") {
    const expired = Date.now() > new Date(session.expires_at).getTime() + COMPLETE_GRACE_MS;
    const env = getEnv();
    for (const photo of photos.filter((p) => p.processing_status === "AWAITING_UPLOAD")) {
      const object = await storage().verifyUploadedObject(originalRef(festivalId, photo.id));
      if (!object || expired) {
        await db.from("photos").update({ processing_status: "UPLOAD_MISSING" }).eq("id", photo.id);
        if (object) await storage().deleteObjects([object.object]);
        continue;
      }
      if (object.sizeBytes > env.UPLOAD_MAX_FILE_BYTES || object.sizeBytes <= 0) {
        await db
          .from("photos")
          .update({
            processing_status: "COMPLETED",
            moderation_status: "REJECTED",
            reason_codes: ["FILE_TOO_LARGE"],
            size_bytes: object.sizeBytes > 0 ? object.sizeBytes : null,
          })
          .eq("id", photo.id);
        await storage().deleteObjects([object.object]);
        continue;
      }
      const { error } = await db
        .from("photos")
        .update({
          processing_status: "QUEUED",
          size_bytes: object.sizeBytes,
          uploaded_at: new Date().toISOString(),
        })
        .eq("id", photo.id)
        .eq("processing_status", "AWAITING_UPLOAD");
      if (error) throw mapDbError(error, "Photo");
    }
    await db
      .from("upload_sessions")
      .update({ status: expired ? "EXPIRED" : "COMPLETED", completed_at: new Date().toISOString() })
      .eq("id", session.id)
      .eq("status", "OPEN");
  }

  // (Re-)enqueue processing for queued photos. Job ids are deterministic: duplicates are dropped.
  const final = await sessionPhotos(session.id);
  const queued = final.filter((p) => p.processing_status === "QUEUED");
  if (queued.length > 0) {
    await jobs().enqueueMany(
      queued.map((p) => ({
        type: "photo.process" as const,
        payload: { photoId: p.id },
        idempotencyKey: `photo.process:${p.id}`,
        correlationId,
        festivalId,
      })),
    );
  }
  return {
    uploadId: session.id,
    items: final.map((p) => ({ photoId: p.id, status: p.processing_status })),
  };
}

/** PHOTO-12 — status for the uploader (user or guest) or an organizer. */
export async function getPhotoStatus(
  principal: Principal,
  festivalId: string,
  photoId: string,
  isOrganizer: boolean,
) {
  const row = must(
    await serviceDb()
      .from("photos")
      .select(
        "id, festival_id, uploader_user_id, guest_session_id, processing_status, moderation_status, reason_codes, captured_at, width, height, created_at, processed_at",
      )
      .eq("id", photoId)
      .eq("festival_id", festivalId)
      .is("deleted_at", null)
      .maybeSingle(),
    "Photo",
  );
  const owns =
    (principal.kind === "user" && row.uploader_user_id === principal.userId) ||
    (principal.kind === "guest" && row.guest_session_id === principal.guestSessionId);
  if (!owns && !isOrganizer) throw errors.notFound("Photo");
  const checks = must(
    await serviceDb()
      .from("photo_validation_results")
      .select("check_type, outcome, reason_code")
      .eq("photo_id", photoId),
  );
  return {
    photoId: row.id,
    festivalId: row.festival_id,
    processingStatus: row.processing_status,
    moderationStatus: row.moderation_status,
    reasonCodes: row.reason_codes,
    checks: checks.map((c) => ({ type: c.check_type, outcome: c.outcome, reasonCode: c.reason_code })),
    capturedAt: row.captured_at,
    width: row.width,
    height: row.height,
    createdAt: row.created_at,
    processedAt: row.processed_at,
  };
}
