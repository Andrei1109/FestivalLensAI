import { createHash } from "node:crypto";
import sharp from "sharp";
import { imageValidation, storage } from "@/infrastructure/services";
import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import {
  ImageValidationProviderError,
  type ImageValidationResult,
} from "@/shared/contracts/image-validation";
import { RetryableJobError } from "@/shared/contracts/jobs";
import type { StorageObjectRef } from "@/shared/contracts/storage";
import type { Database } from "@/shared/database/database.types";
import { mapDbError, must } from "@/shared/database/errors";
import type { Logger } from "pino";
import { PostgisGeoValidationService } from "@/modules/geography/geo.service";
import {
  aiChecks,
  decide,
  duplicateCheck,
  fileCheck,
  hasHardFailure,
  locationCheck,
  timestampCheck,
  type CheckResult,
} from "./decision";
import { SharpExifMetadataService } from "./metadata.service";
import { originalRef } from "./uploads.service";

/**
 * PHOTO-03..10 — processing pipeline for one photo (runs in the `photo.process` job).
 * Idempotent: a COMPLETED photo is skipped; derivatives and results are upserted.
 */
const metadata = new SharpExifMetadataService();
const geo = new PostgisGeoValidationService();

type AssetKind = "THUMBNAIL" | "PREVIEW" | "DISPLAY";

export const derivativeRef = (festivalId: string, photoId: string, kind: AssetKind): StorageObjectRef => ({
  area: "festival-photos-derived",
  festivalId,
  key: `festivals/${festivalId}/photos/${photoId}/${kind.toLowerCase()}.${kind === "DISPLAY" ? "jpg" : "webp"}`,
});

/** Auto-orients, resizes and re-encodes. Output carries no EXIF/GPS (sharp strips metadata by default). */
async function renderDerivatives(bytes: Uint8Array, maxPixels: number) {
  const env = getEnv();
  const specs: { kind: AssetKind; edge: number; format: "webp" | "jpeg"; quality: number }[] = [
    { kind: "THUMBNAIL", edge: 400, format: "webp", quality: 72 },
    { kind: "PREVIEW", edge: env.AI_MAX_IMAGE_EDGE_PX, format: "webp", quality: 80 },
    { kind: "DISPLAY", edge: 2048, format: "jpeg", quality: 85 },
  ];
  return Promise.all(
    specs.map(async (s) => {
      const pipeline = sharp(bytes, { limitInputPixels: maxPixels })
        .rotate()
        .resize({ width: s.edge, height: s.edge, fit: "inside", withoutEnlargement: true });
      const { data, info } = await (
        s.format === "webp"
          ? pipeline.webp({ quality: s.quality })
          : pipeline.jpeg({ quality: s.quality, mozjpeg: true })
      ).toBuffer({ resolveWithObject: true });
      return { kind: s.kind, data: new Uint8Array(data), width: info.width, height: info.height };
    }),
  );
}

export interface ProcessContext {
  attempt: number;
  maxAttempts: number;
  correlationId: string;
  log: Logger;
}

export type ProcessOutcome =
  | { status: "skipped"; reason: string }
  | { status: "completed"; moderationStatus: string; reasonCodes: string[] };

export async function processPhoto(photoId: string, ctx: ProcessContext): Promise<ProcessOutcome> {
  const env = getEnv();
  const db = serviceDb();

  const photo = must(
    await db
      .from("photos")
      .select(
        "id, festival_id, uploader_user_id, guest_session_id, processing_status, processing_attempts, moderation_status, uploaded_at, created_at",
      )
      .eq("id", photoId)
      .is("deleted_at", null)
      .maybeSingle(),
    "Photo",
  );
  if (!["QUEUED", "PROCESSING"].includes(photo.processing_status)) {
    return { status: "skipped", reason: photo.processing_status };
  }
  await db
    .from("photos")
    .update({
      processing_status: "PROCESSING",
      processing_stage: "file",
      processing_attempts: photo.processing_attempts + 1,
    })
    .eq("id", photoId);
  const stage = (name: string) => db.from("photos").update({ processing_stage: name }).eq("id", photoId);

  const festivalId = photo.festival_id;
  const { data: windowRows, error: windowError } = await db.rpc("festival_upload_window", {
    p_festival_id: festivalId,
    p_grace: `${String(env.UPLOAD_GRACE_HOURS)} hours`,
  });
  if (windowError) throw mapDbError(windowError, "Festival");
  const festival = windowRows[0];
  if (!festival) throw mapDbError({ code: "P0002", message: "festival missing" }, "Festival");

  // ---- 1. file
  const bytes = await storage().readObject(originalRef(festivalId, photoId), {
    maxBytes: env.UPLOAD_MAX_FILE_BYTES,
  });
  const file = await metadata.validateImageFile(bytes, {
    maxBytes: env.UPLOAD_MAX_FILE_BYTES,
    maxPixels: env.IMAGE_MAX_PIXELS,
  });
  const checks: CheckResult[] = [fileCheck(file.ok ? null : file.code)];
  const update: Database["public"]["Tables"]["photos"]["Update"] = { size_bytes: bytes.byteLength };

  if (file.ok) {
    // ---- 2. duplicate (exact bytes within the festival)
    await stage("duplicate");
    const hash = createHash("sha256").update(bytes).digest("hex");
    update.content_hash = hash;
    update.format = file.format;
    const { data: twins } = await db
      .from("photos")
      .select("id, uploader_user_id, guest_session_id, created_at")
      .eq("festival_id", festivalId)
      .eq("content_hash", hash)
      .neq("id", photoId)
      .is("deleted_at", null)
      .order("created_at")
      .limit(1);
    const twin = twins?.[0];
    const sameUploader =
      twin !== undefined &&
      ((photo.uploader_user_id !== null && twin.uploader_user_id === photo.uploader_user_id) ||
        (photo.guest_session_id !== null && twin.guest_session_id === photo.guest_session_id));
    checks.push(
      duplicateCheck(twin === undefined ? "none" : sameUploader ? "same_uploader" : "other_uploader"),
    );
    if (twin) {
      update.duplicate_of = twin.id;
      checks[checks.length - 1] = { ...(checks.at(-1) as CheckResult), details: { duplicateOf: twin.id } };
    }

    // ---- 3. metadata (from the ORIGINAL bytes)
    await stage("metadata");
    const meta = await metadata.extractMetadata(bytes);
    update.width = meta.width;
    update.height = meta.height;
    update.orientation = meta.orientation;
    update.capture_time_kind = meta.captureTime.kind;
    update.capture_local_time = meta.captureTime.kind === "local" ? meta.captureTime.localDateTime : null;
    update.gps = meta.gps
      ? `SRID=4326;POINT(${String(meta.gps.longitude)} ${String(meta.gps.latitude)})`
      : null;

    // ---- 4. location
    await stage("location");
    const where = await geo.checkPointInFestival({
      festivalId,
      latitude: meta.gps?.latitude ?? null,
      longitude: meta.gps?.longitude ?? null,
    });
    checks.push(locationCheck(where, env.PHOTO_MISSING_GPS_POLICY));

    // ---- 5. time
    await stage("timestamp");
    const uploadedAt = new Date(photo.uploaded_at ?? photo.created_at);
    const time = timestampCheck(meta.captureTime, {
      startsAt: new Date(festival.starts_at),
      endsAt: new Date(festival.ends_at),
      timezone: festival.timezone,
      toleranceMinutes: env.PHOTO_TIME_TOLERANCE_MINUTES,
      notAfter: new Date(uploadedAt.getTime() + 10 * 60_000),
    });
    const { capturedAt, ...timeResult } = time;
    checks.push(timeResult);
    update.captured_at = capturedAt?.toISOString() ?? null;

    // ---- 6. derivatives (stripped of EXIF/GPS) — also what the AI sees
    await stage("derivatives");
    const derivatives = await renderDerivatives(bytes, env.IMAGE_MAX_PIXELS);
    for (const d of derivatives) {
      const ref = derivativeRef(festivalId, photoId, d.kind);
      await storage().writeObject(ref, d.data, d.kind === "DISPLAY" ? "image/jpeg" : "image/webp");
      const { error } = await db.from("photo_assets").upsert(
        {
          photo_id: photoId,
          festival_id: festivalId,
          kind: d.kind,
          storage_key: ref.key,
          width: d.width,
          height: d.height,
          size_bytes: d.data.byteLength,
        },
        { onConflict: "photo_id,kind" },
      );
      if (error) throw mapDbError(error, "Photo asset");
    }

    // ---- 7. AI (skipped when a cheap check already rejects: saves cost)
    if (!hasHardFailure(checks)) {
      await stage("ai");
      let ai: ImageValidationResult | { error: "unavailable" };
      const started = Date.now();
      try {
        ai = await imageValidation().validateImage({
          festivalId,
          imageRef: derivativeRef(festivalId, photoId, "PREVIEW"),
          purpose: "festival_photo",
          subject: { photoId },
          visualRules: env.FESTIVAL_PHOTO_VISION_ENABLED
            ? [
                {
                  id: "festival_context",
                  type: "festival_context",
                  description: "The photo plausibly shows a live music festival, concert or event scene.",
                  required: true,
                },
              ]
            : [],
          correlationId: ctx.correlationId,
        });
      } catch (err) {
        const retryable = err instanceof ImageValidationProviderError && err.retryable;
        if (retryable && ctx.attempt + 1 < ctx.maxAttempts) {
          throw new RetryableJobError("AI provider temporarily unavailable", "AI_PROVIDER_UNAVAILABLE");
        }
        ctx.log.warn(
          { photoId, category: err instanceof ImageValidationProviderError ? err.category : "unknown" },
          "AI validation unavailable; sending photo to manual review",
        );
        ai = { error: "unavailable" };
      }
      const results = aiChecks(ai);
      for (const r of results) {
        if (!("error" in ai)) {
          Object.assign(r, { provider: ai.provider, modelVersion: ai.modelVersion ?? null });
        }
        r.details = { ...r.details, durationMs: Date.now() - started };
      }
      checks.push(...results);
    }
  }

  // ---- 8. decision + persistence
  await stage("decision");
  const decision = decide(checks);
  const rows = checks.map((c) => {
    const extra = c as CheckResult & { provider?: string; modelVersion?: string | null };
    return {
      photo_id: photoId,
      festival_id: festivalId,
      check_type: c.checkType,
      outcome: c.outcome,
      reason_code: c.reasonCode ?? null,
      details: c.details ?? {},
      provider: extra.provider ?? null,
      model_version: extra.modelVersion ?? null,
    };
  });
  const saved = await db.from("photo_validation_results").upsert(rows, { onConflict: "photo_id,check_type" });
  if (saved.error) throw mapDbError(saved.error, "Validation result");

  const faceIndex =
    env.FEATURE_FACE_SEARCH_ENABLED && decision.moderationStatus === "APPROVED" ? "PENDING" : "DISABLED";
  const finished = await db
    .from("photos")
    .update({
      ...update,
      moderation_status: decision.moderationStatus,
      reason_codes: decision.reasonCodes,
      processing_status: "COMPLETED",
      processing_stage: null,
      last_error_code: null,
      face_index_status: faceIndex,
      processed_at: new Date().toISOString(),
    })
    .eq("id", photoId);
  if (finished.error) throw mapDbError(finished.error, "Photo");

  if (photo.moderation_status !== decision.moderationStatus) {
    await db.from("photo_moderation_events").insert({
      photo_id: photoId,
      festival_id: festivalId,
      actor_type: "system",
      from_status: photo.moderation_status,
      to_status: decision.moderationStatus,
      reason: decision.reasonCodes.join(",") || null,
    });
  }
  if (decision.moderationStatus === "APPROVED") await matchArtists(photoId);
  ctx.log.info(
    { photoId, moderationStatus: decision.moderationStatus, reasonCodes: decision.reasonCodes },
    "photo processed",
  );
  return {
    status: "completed",
    moderationStatus: decision.moderationStatus,
    reasonCodes: decision.reasonCodes,
  };
}

/** ART-05 — links an approved photo to matching performances (idempotent). */
export async function matchArtists(photoId: string): Promise<number> {
  const tolerance = `${String(getEnv().ARTIST_MATCH_TOLERANCE_MINUTES)} minutes`;
  const { data, error } = await serviceDb().rpc("match_photo_artists", {
    p_photo_id: photoId,
    p_tolerance: tolerance,
  });
  if (error) throw mapDbError(error, "Photo");
  return data;
}

/** Called after the last retry failed. Never leaves photos stuck in PROCESSING. */
export async function markPhotoFailed(photoId: string, errorCode: string) {
  await serviceDb()
    .from("photos")
    .update({ processing_status: "FAILED", processing_stage: null, last_error_code: errorCode.slice(0, 64) })
    .eq("id", photoId)
    .in("processing_status", ["QUEUED", "PROCESSING"]);
}
