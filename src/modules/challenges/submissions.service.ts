import { readStoredRules } from "./domain/rules";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { jobs, storage } from "@/infrastructure/services";
import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import type { StorageObjectRef } from "@/shared/contracts/storage";
import { mapDbError, must } from "@/shared/database/errors";
import { AppError, errors } from "@/shared/errors/app-error";
import { allocateForSubmission } from "@/modules/rewards/rewards.service";

/** SUB-01..04, SUB-09..12 — fan submissions, status, manual review and sponsor gallery. */

export const SUBMISSION_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const createSubmissionSchema = z.object({
  location: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracyMeters: z.number().positive().max(50),
    observedAt: z.iso.datetime(),
  }),
  contentType: z.enum(SUBMISSION_CONTENT_TYPES),
  sizeBytes: z.number().int().positive(),
  termsAccepted: z.literal(true),
  termsVersion: z.string().min(1).max(32),
  ageConfirmed: z.boolean().default(false),
  sponsorPhotoAccessConsent: z.boolean().default(false),
});

export const reviewSchema = z.object({
  decision: z.enum(["APPROVED", "REJECTED"]),
  reason: z.string().trim().max(1000).optional(),
});

type SubKind = "original" | "preview" | "thumbnail";
export function submissionRef(
  s: { festival_id: string; challenge_id: string; id: string },
  kind: SubKind,
): StorageObjectRef {
  const name = kind === "original" ? "original" : `${kind}.webp`;
  return {
    area: "challenge-submissions",
    festivalId: s.festival_id,
    key: `festivals/${s.festival_id}/challenges/${s.challenge_id}/submissions/${s.id}/${name}`,
  };
}

const OUTCOME_ERRORS: Record<string, () => AppError> = {
  LOCATION_INVALID: () =>
    new AppError("LOCATION_INVALID", "Obține o localizare recentă și precisă, apoi încearcă din nou."),
  OUTSIDE_ZONE: () =>
    new AppError("OUTSIDE_ZONE", "Ești în afara zonei provocării. Încearcă din nou din zona indicată."),
  LOCATION_UNAVAILABLE: () =>
    errors.dependencyUnavailable("Zona evenimentului nu poate fi verificată momentan."),
  CHALLENGE_NOT_FOUND: () => errors.notFound("Challenge"),
  CHALLENGE_NOT_ACTIVE: () =>
    new AppError("CHALLENGE_NOT_ACTIVE", "This challenge is not accepting submissions."),
  ELIGIBILITY_DECLARATION_REQUIRED: () =>
    new AppError("ELIGIBILITY_DECLARATION_REQUIRED", "Please confirm that you meet the age requirement."),
  PARTICIPATION_LIMIT_REACHED: () =>
    new AppError("PARTICIPATION_LIMIT_REACHED", "You have used all attempts for this challenge."),
  REWARD_ALREADY_RECEIVED: () =>
    new AppError("REWARD_ALREADY_RECEIVED", "You already received the reward for this challenge."),
};

const STATUS_COLUMNS =
  "id, festival_id, brand_id, challenge_id, challenge_version_id, user_id, location_checked_at, processing_status, validation_status, moderation_status, reward_status, reason_codes, declared_content_type, upload_expires_at, submitted_at, validated_at, created_at, sponsor_photo_access_consent, sponsor_access_revoked_at";

async function loadOwn(userId: string, submissionId: string) {
  return must(
    await serviceDb()
      .from("challenge_submissions")
      .select(STATUS_COLUMNS)
      .eq("id", submissionId)
      .eq("user_id", userId)
      .maybeSingle(),
    "Submission",
  );
}

async function uploadFor(s: {
  festival_id: string;
  challenge_id: string;
  id: string;
  declared_content_type: string;
}) {
  const env = getEnv();
  const auth = await storage().createUploadAuthorization({
    object: submissionRef(s, "original"),
    maxBytes: env.UPLOAD_MAX_FILE_BYTES,
    allowedContentTypes: SUBMISSION_CONTENT_TYPES,
  });
  return {
    method: "PUT",
    url: auth.uploadUrl,
    headers: { "content-type": s.declared_content_type, "x-upsert": "false" },
    maxBytes: env.UPLOAD_MAX_FILE_BYTES,
  };
}

/** SUB-02 — creates the submission (attempt limits enforced under a DB lock) and a direct-upload URL. */
export async function createSubmission(
  userId: string,
  challengeId: string,
  input: z.infer<typeof createSubmissionSchema>,
  idempotencyKey: string,
) {
  const env = getEnv();
  if (input.termsVersion !== env.CHALLENGE_TERMS_VERSION) {
    throw errors.validation([
      { path: "termsVersion", message: "Please accept the current challenge terms." },
    ]);
  }
  if (input.sizeBytes > env.UPLOAD_MAX_FILE_BYTES) {
    throw new AppError("PAYLOAD_TOO_LARGE", "The file exceeds the maximum size.");
  }
  if (idempotencyKey.length < 8) {
    throw errors.validation([{ path: "Idempotency-Key", message: "Must be at least 8 characters." }]);
  }
  const db = serviceDb();
  const { data: ch } = await db.from("challenges").select("festival_id").eq("id", challengeId).maybeSingle();
  if (!ch) throw errors.notFound("Challenge");
  const id = randomUUID();
  const { data, error } = await db.rpc("create_challenge_submission", {
    p_lat: input.location.latitude,
    p_lon: input.location.longitude,
    p_accuracy: input.location.accuracyMeters,
    p_observed: input.location.observedAt,
    p_submission_id: id,
    p_challenge_id: challengeId,
    p_user_id: userId,
    p_idempotency_key: idempotencyKey,
    p_storage_key: submissionRef({ festival_id: ch.festival_id, challenge_id: challengeId, id }, "original")
      .key,
    p_content_type: input.contentType,
    p_size_bytes: input.sizeBytes,
    p_terms_version: input.termsVersion,
    p_age_confirmed: input.ageConfirmed,
    p_sponsor_consent: input.sponsorPhotoAccessConsent,
    p_upload_ttl: `${String(env.UPLOAD_URL_TTL_SECONDS)} seconds`,
  });
  if (error) throw mapDbError(error, "Challenge");
  const row = data[0];
  if (!row) throw errors.notFound("Challenge");
  const toError = OUTCOME_ERRORS[row.outcome];
  if (toError) throw toError();
  const s = await loadOwn(userId, row.submission_id);
  if (
    !s.location_checked_at ||
    (s.processing_status === "AWAITING_UPLOAD" && Date.parse(s.upload_expires_at) <= Date.now())
  )
    throw new AppError("GONE", "Încercarea a expirat. Trimite din nou fotografia.");
  if (!row.created && s.declared_content_type !== input.contentType) {
    throw errors.conflict("This Idempotency-Key was already used with a different request.");
  }
  return {
    created: row.created,
    submissionId: s.id,
    status: s.processing_status,
    expiresAt: s.upload_expires_at,
    upload: s.processing_status === "AWAITING_UPLOAD" ? await uploadFor(s) : null,
  };
}

/** SUB-03 — verifies the uploaded object and queues processing (202). */
export async function completeSubmission(userId: string, submissionId: string, correlationId: string) {
  const env = getEnv();
  const db = serviceDb();
  const s = await loadOwn(userId, submissionId);
  if (s.processing_status === "AWAITING_UPLOAD") {
    const ref = submissionRef(s, "original");
    const object = await storage().verifyUploadedObject(ref);
    const expired = !s.location_checked_at || Date.now() > Date.parse(s.upload_expires_at);
    if (!object && !expired) throw new AppError("CONFLICT", "The file has not been uploaded yet.");
    if (!object || expired) {
      const expiredRow = await db
        .from("challenge_submissions")
        .update({ processing_status: "UPLOAD_MISSING" })
        .eq("id", s.id)
        .eq("processing_status", "AWAITING_UPLOAD")
        .select("id")
        .maybeSingle();
      if (expiredRow.error) throw mapDbError(expiredRow.error, "Submission");
      if (object && expiredRow.data) await storage().deleteObjects([ref]);
      return getSubmission(userId, submissionId);
    }
    if (object.sizeBytes <= 0 || object.sizeBytes > env.UPLOAD_MAX_FILE_BYTES) {
      await db
        .from("challenge_submissions")
        .update({
          processing_status: "COMPLETED",
          validation_status: "REJECTED",
          moderation_status: "REJECTED",
          reward_status: "NOT_ELIGIBLE",
          reason_codes: ["FILE_TOO_LARGE"],
          submitted_at: new Date().toISOString(),
          validated_at: new Date().toISOString(),
        })
        .eq("id", s.id);
      await storage().deleteObjects([ref]);
      return getSubmission(userId, submissionId);
    }
    const { error } = await db
      .from("challenge_submissions")
      .update({ processing_status: "QUEUED", submitted_at: new Date().toISOString() })
      .eq("id", s.id)
      .eq("processing_status", "AWAITING_UPLOAD");
    if (error?.hint === "ENTRY_EXPIRED")
      throw new AppError("GONE", "Încercarea a expirat. Trimite din nou fotografia.");
    if (error) throw mapDbError(error, "Submission");
  }
  const current = await loadOwn(userId, submissionId);
  if (current.processing_status === "QUEUED") {
    await jobs().enqueue({
      type: "challenge.process_submission",
      payload: { submissionId },
      idempotencyKey: `challenge.process_submission:${submissionId}`,
      correlationId,
      festivalId: current.festival_id,
    });
  }
  return getSubmission(userId, submissionId);
}

type StatusRow = Awaited<ReturnType<typeof loadOwn>>;

async function present(s: StatusRow, withRules: boolean) {
  const rules = withRules
    ? must(
        await serviceDb()
          .from("challenge_submission_rule_results")
          .select("rule_id, rule_type, category, required, result, reason_code")
          .eq("submission_id", s.id)
          .order("rule_id"),
      )
    : [];
  return {
    submissionId: s.id,
    challengeId: s.challenge_id,
    festivalId: s.festival_id,
    processingStatus: s.processing_status,
    validationStatus: s.validation_status,
    moderationStatus: s.moderation_status,
    rewardStatus: s.reward_status,
    reasonCodes: s.reason_codes,
    sponsorPhotoAccess: s.sponsor_photo_access_consent && s.sponsor_access_revoked_at === null,
    submittedAt: s.submitted_at,
    validatedAt: s.validated_at,
    createdAt: s.created_at,
    rules: rules.map((r) => ({
      ruleId: r.rule_id,
      type: r.rule_type,
      category: r.category,
      required: r.required,
      result: r.result,
      reasonCode: r.reason_code,
    })),
  };
}

/** SUB-09 — the participant's own submission. */
export async function getSubmission(userId: string, submissionId: string) {
  return present(await loadOwn(userId, submissionId), true);
}

export async function listMySubmissions(userId: string, challengeId?: string) {
  let q = serviceDb().from("challenge_submissions").select(STATUS_COLUMNS).eq("user_id", userId);
  if (challengeId) q = q.eq("challenge_id", challengeId);
  const rows = must(await q.order("created_at", { ascending: false }).limit(100));
  return Promise.all(rows.map((r) => present(r, false)));
}

/** SUB-12 — the participant withdraws sponsor access to the photo (irreversible). */
export async function revokeSponsorAccess(userId: string, submissionId: string) {
  const s = await loadOwn(userId, submissionId);
  if (s.sponsor_access_revoked_at === null) {
    const { error } = await serviceDb()
      .from("challenge_submissions")
      .update({ sponsor_access_revoked_at: new Date().toISOString() })
      .eq("id", s.id);
    if (error) throw mapDbError(error, "Submission");
  }
}

// ---------------------------------------------------------------- organizer review (SUB-11)

export async function listFestivalSubmissions(
  festivalId: string,
  filter: {
    status?: "PENDING" | "APPROVED" | "REJECTED" | "MANUAL_REVIEW";
    challengeId?: string;
    limit: number;
  },
) {
  let q = serviceDb()
    .from("challenge_submissions")
    .select(STATUS_COLUMNS)
    .eq("festival_id", festivalId)
    .eq("processing_status", "COMPLETED");
  if (filter.status) q = q.eq("validation_status", filter.status);
  if (filter.challengeId) q = q.eq("challenge_id", filter.challengeId);
  const rows = must(await q.order("created_at", { ascending: true }).limit(filter.limit));
  const urls = await storage().createTemporaryAccessUrls(
    rows.map((r) => submissionRef(r, "preview")),
    getEnv().DOWNLOAD_URL_TTL_SECONDS,
  );
  return Promise.all(
    rows.map(async (r, i) => ({ ...(await present(r, true)), previewUrl: urls[i]?.url ?? null })),
  );
}

export async function reviewSubmission(
  festivalId: string,
  submissionId: string,
  reviewer: string,
  input: z.infer<typeof reviewSchema>,
) {
  const db = serviceDb();
  const s = must(
    await db
      .from("challenge_submissions")
      .select(
        "id, festival_id, challenge_version_id, location_checked_at, processing_status, validation_status, reward_status",
      )
      .eq("id", submissionId)
      .eq("festival_id", festivalId)
      .maybeSingle(),
    "Submission",
  );
  if (!s.location_checked_at && input.decision === "APPROVED")
    throw errors.conflict("This submission has no verified entry location.");
  if (s.processing_status !== "COMPLETED") {
    throw errors.conflict("The submission has not been processed yet.", "INVALID_STATE_TRANSITION");
  }
  const version = must(
    await db.from("challenge_versions").select("rules").eq("id", s.challenge_version_id).single(),
    "Challenge version",
  );
  const rules = readStoredRules(version.rules);
  if (!rules.success || rules.data.some((rule) => rule.type === "product_held")) {
    throw errors.conflict("This submission uses automatic validation.", "INVALID_STATE_TRANSITION");
  }
  if (s.reward_status === "ALLOCATED" && input.decision === "REJECTED") {
    throw errors.conflict("A reward was already allocated for this submission.", "INVALID_STATE_TRANSITION");
  }
  if (s.validation_status !== input.decision) {
    const approved = input.decision === "APPROVED";
    const { error } = await db
      .from("challenge_submissions")
      .update({
        validation_status: input.decision,
        moderation_status: approved ? "PASSED" : "REJECTED",
        validated_at: new Date().toISOString(),
        ...(approved ? {} : { reward_status: "NOT_ELIGIBLE" as const }),
      })
      .eq("id", s.id);
    if (error) throw mapDbError(error, "Submission");
    await db.from("challenge_submission_review_events").insert({
      submission_id: s.id,
      festival_id: festivalId,
      challenge_version_id: s.challenge_version_id,
      reviewer_user_id: reviewer,
      from_status: s.validation_status,
      to_status: input.decision,
      reason: input.reason ?? null,
    });
  }
  const rewardOutcome = input.decision === "APPROVED" ? await allocateForSubmission(s.id) : "NOT_ELIGIBLE";
  return { submissionId: s.id, validationStatus: input.decision, rewardStatus: rewardOutcome };
}

// ---------------------------------------------------------------- sponsor gallery (SUB-12)

/** Approved, consented, not-revoked submissions only. No user identities. */
export async function listSponsorGallery(brandId: string, challengeId: string, limit: number) {
  const rows = must(
    await serviceDb()
      .from("challenge_submissions")
      .select("id, festival_id, challenge_id, validated_at")
      .eq("brand_id", brandId)
      .eq("challenge_id", challengeId)
      .eq("validation_status", "APPROVED")
      .eq("moderation_status", "PASSED")
      .eq("sponsor_photo_access_consent", true)
      .is("sponsor_access_revoked_at", null)
      .order("validated_at", { ascending: false })
      .limit(limit),
  );
  const ttl = getEnv().DOWNLOAD_URL_TTL_SECONDS;
  const [thumbs, previews] = await Promise.all([
    storage().createTemporaryAccessUrls(
      rows.map((r) => submissionRef(r, "thumbnail")),
      ttl,
    ),
    storage().createTemporaryAccessUrls(
      rows.map((r) => submissionRef(r, "preview")),
      ttl,
    ),
  ]);
  return rows.map((r, i) => ({
    submissionId: r.id,
    approvedAt: r.validated_at,
    thumbnailUrl: thumbs[i]?.url ?? null,
    previewUrl: previews[i]?.url ?? null,
  }));
}
