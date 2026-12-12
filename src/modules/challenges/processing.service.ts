import { createHash } from "node:crypto";
import sharp from "sharp";
import type { Logger } from "pino";
import { geo, imageValidation, metadata, storage } from "@/infrastructure/services";
import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import { ImageValidationProviderError, type VisualRule } from "@/shared/contracts/image-validation";
import { RetryableJobError } from "@/shared/contracts/jobs";
import type { CaptureTime, GpsCoordinates } from "@/shared/contracts/metadata";
import type { StorageObjectRef } from "@/shared/contracts/storage";
import { mapDbError, must } from "@/shared/database/errors";
import { allocateForSubmission } from "@/modules/rewards/rewards.service";
import { assetRef } from "@/modules/brands/brands.service";
import {
  decideSubmission,
  evaluateAll,
  evaluateDeterministic,
  hasRequiredFailure,
  type EvaluationInput,
  type GpsPolicy,
} from "./domain/evaluate";
import { rulesSchema, toVisualRule, VISUAL_TYPES, type ChallengeRule } from "./domain/rules";
import { submissionRef } from "./submissions.service";

/** SUB-05..08 — processing of one challenge submission (job `challenge.process_submission`). */

export interface SubmissionProcessContext {
  attempt: number;
  maxAttempts: number;
  correlationId: string;
  log: Logger;
}

async function render(bytes: Uint8Array, edge: number, maxPixels: number) {
  const data = await sharp(bytes, { limitInputPixels: maxPixels })
    .rotate()
    .resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 80 })
    .toBuffer();
  return new Uint8Array(data);
}

export async function processSubmission(submissionId: string, ctx: SubmissionProcessContext) {
  const env = getEnv();
  if (env.APP_ENV !== "local" && env.IMAGE_VALIDATION_PROVIDER === "mock") {
    throw new ImageValidationProviderError("Real challenge validation is required", "invalid_input", false);
  }
  const db = serviceDb();
  const s = must(
    await db
      .from("challenge_submissions")
      .select(
        "id, festival_id, brand_id, challenge_id, challenge_version_id, processing_status, validation_status, moderation_status, reward_status, submitted_at, created_at",
      )
      .eq("id", submissionId)
      .maybeSingle(),
    "Submission",
  );
  if (!["QUEUED", "PROCESSING"].includes(s.processing_status)) {
    if (
      s.processing_status === "COMPLETED" &&
      s.validation_status === "APPROVED" &&
      s.moderation_status === "PASSED" &&
      s.reward_status === "NOT_EVALUATED"
    ) {
      await allocateForSubmission(s.id);
    }
    return { status: "skipped" as const, reason: s.processing_status };
  }
  await db
    .from("challenge_submissions")
    .update({ processing_status: "PROCESSING", processing_stage: "file" })
    .eq("id", s.id);
  const stage = (name: string) =>
    db.from("challenge_submissions").update({ processing_stage: name }).eq("id", s.id);

  const [challenge, version, festival] = await Promise.all([
    db.from("challenges").select("starts_at, ends_at, gps_policy").eq("id", s.challenge_id).single(),
    db.from("challenge_versions").select("rules").eq("id", s.challenge_version_id).single(),
    db.from("festivals").select("timezone").eq("id", s.festival_id).single(),
  ]);
  if (challenge.error || version.error || festival.error) {
    throw mapDbError(challenge.error ?? version.error ?? festival.error ?? {}, "Challenge");
  }
  // Rules were validated on write; parse again so processing never trusts stored JSON blindly.
  const parsedRules = rulesSchema.safeParse(version.data.rules);
  const rules: ChallengeRule[] = parsedRules.success ? parsedRules.data : [];

  const automatic = rules.some((rule) => rule.type === "product_held");
  const preFailures: string[] = [];
  const riskFlags: string[] = [];
  const update: {
    content_hash?: string;
    captured_at?: string | null;
    capture_time_kind?: string;
    gps?: string | null;
  } = {};
  let gps: GpsCoordinates | null = null;
  let captureTime: CaptureTime = { kind: "missing" };

  if (!parsedRules.success) preFailures.push("CHALLENGE_RULES_INVALID");

  // ---- 1. file
  const bytes = await storage().readObject(submissionRef(s, "original"), {
    maxBytes: env.UPLOAD_MAX_FILE_BYTES,
  });
  const file = await metadata().validateImageFile(bytes, {
    maxBytes: env.UPLOAD_MAX_FILE_BYTES,
    maxPixels: env.IMAGE_MAX_PIXELS,
  });
  if (!file.ok) preFailures.push(file.code);

  if (file.ok) {
    // ---- 2. duplicate within the challenge (same bytes reused = fraud signal)
    await stage("duplicate");
    const hash = createHash("sha256").update(bytes).digest("hex");
    update.content_hash = hash;
    const claimed = await db.rpc("claim_submission_image", { p_id: s.id, p_hash: hash });
    if (claimed.error) throw mapDbError(claimed.error, "Submission image");
    if (!claimed.data) {
      preFailures.push("DUPLICATE_SUBMISSION");
      riskFlags.push("DUPLICATE_IMAGE");
      delete update.content_hash;
    }

    // ---- 3. metadata from the original
    await stage("metadata");
    const meta = await metadata().extractMetadata(bytes);
    gps = meta.gps;
    captureTime = meta.captureTime;
    update.capture_time_kind = meta.captureTime.kind;
    update.gps = gps ? `SRID=4326;POINT(${String(gps.longitude)} ${String(gps.latitude)})` : null;
    if (meta.captureTime.kind === "exact") update.captured_at = meta.captureTime.instant.toISOString();
    for (const issue of meta.issues) {
      if (issue === "LIKELY_SCREENSHOT" || issue === "LIKELY_MESSAGING_EXPORT") riskFlags.push(issue);
    }

    // ---- 4. derivatives (no EXIF/GPS): preview for AI + sponsor, thumbnail for galleries
    await stage("derivatives");
    const [preview, thumb] = await Promise.all([
      render(bytes, env.AI_MAX_IMAGE_EDGE_PX, env.IMAGE_MAX_PIXELS),
      render(bytes, 400, env.IMAGE_MAX_PIXELS),
    ]);
    await storage().writeObject(submissionRef(s, "preview"), preview, "image/webp");
    await storage().writeObject(submissionRef(s, "thumbnail"), thumb, "image/webp");
  }

  // ---- 5. geo / time rules
  await stage("rules");
  const zoneHits = new Map<string, boolean | null>();
  if (gps) {
    const zoneIds = [...new Set(rules.flatMap((r) => (r.type === "required_zone" ? r.zoneIds : [])))];
    for (const zoneId of zoneIds) {
      try {
        const res = await geo().checkPointInZone({
          zoneId,
          latitude: gps.latitude,
          longitude: gps.longitude,
        });
        zoneHits.set(zoneId, res.status === "unknown" ? null : res.status === "inside");
      } catch {
        zoneHits.set(zoneId, null);
      }
    }
  }
  const input: EvaluationInput = {
    rules,
    gpsPolicy: automatic ? "REQUIRED" : (challenge.data.gps_policy as GpsPolicy),
    gps,
    captureTime,
    timezone: festival.data.timezone,
    challengeWindow: {
      startsAt: new Date(challenge.data.starts_at),
      endsAt: new Date(challenge.data.ends_at),
    },
    submittedAt: new Date(s.submitted_at ?? s.created_at),
    zoneHits,
    ai: null,
  };

  // ---- 6. AI (only when nothing cheaper already rejects)
  const deterministic = evaluateDeterministic(input);
  if (
    preFailures.length === 0 &&
    !hasRequiredFailure(deterministic) &&
    (!automatic || deterministic.every((rule) => !rule.required || rule.result === "PASS"))
  ) {
    await stage("ai");
    const visualRules = rules
      .filter((r) => VISUAL_TYPES.has(r.type))
      .map(toVisualRule)
      .filter((r): r is VisualRule => r !== null);
    const referenceImages = await referenceRefs(s.challenge_version_id, s.brand_id, rules);
    if (automatic && referenceImages.length === 0) preFailures.push("PRODUCT_REFERENCE_UNAVAILABLE");
    else {
      try {
        input.ai = await imageValidation().validateImage({
          festivalId: s.festival_id,
          imageRef: submissionRef(s, "preview"),
          purpose: "brand_challenge",
          visualRules,
          referenceImages,
          challengeId: s.challenge_id,
          subject: { submissionId: s.id, brandId: s.brand_id },
          correlationId: ctx.correlationId,
        });
      } catch (err) {
        const retryable = err instanceof ImageValidationProviderError && err.retryable;
        if (retryable && ctx.attempt + 1 < ctx.maxAttempts) {
          throw new RetryableJobError("AI provider temporarily unavailable", "AI_PROVIDER_UNAVAILABLE");
        }
        if (automatic) throw err;
        ctx.log.warn(
          {
            submissionId: s.id,
            category: err instanceof ImageValidationProviderError ? err.category : "unknown",
          },
          "AI validation unavailable; submission goes to manual review",
        );
        input.ai = { error: "unavailable" };
      }
    }
  }

  // ---- 7. decision + persistence
  await stage("decision");
  const results = evaluateAll(input);
  let decision = decideSubmission(results, preFailures);
  if (decision.validationStatus === "APPROVED" && riskFlags.length > 0) {
    decision = {
      ...decision,
      validationStatus: "MANUAL_REVIEW",
      reasonCodes: [...decision.reasonCodes, ...riskFlags],
    };
  }
  if (automatic && decision.validationStatus === "MANUAL_REVIEW") {
    decision = {
      ...decision,
      validationStatus: "REJECTED",
      reasonCodes: [...new Set([...decision.reasonCodes, "RETAKE_PHOTO"])],
    };
  }
  if (results.length > 0) {
    const saved = await db.from("challenge_submission_rule_results").upsert(
      results.map((r) => ({
        submission_id: s.id,
        rule_id: r.ruleId,
        rule_type: r.ruleType,
        category: r.category,
        required: r.required,
        result: r.result,
        confidence: r.confidence ?? null,
        reason_code: r.reasonCode?.slice(0, 64) ?? null,
      })),
      { onConflict: "submission_id,rule_id" },
    );
    if (saved.error) throw mapDbError(saved.error, "Rule result");
  }
  const finished = await db
    .from("challenge_submissions")
    .update({
      ...update,
      processing_status: "COMPLETED",
      processing_stage: null,
      validation_status: decision.validationStatus,
      moderation_status: decision.moderationStatus,
      reason_codes: decision.reasonCodes,
      risk_flags: [...new Set(riskFlags)],
      validated_at: new Date().toISOString(),
      ...(decision.validationStatus === "REJECTED" ? { reward_status: "NOT_ELIGIBLE" as const } : {}),
    })
    .eq("id", s.id);
  if (finished.error) throw mapDbError(finished.error, "Submission");

  const reward =
    decision.validationStatus === "APPROVED" && decision.moderationStatus === "PASSED"
      ? await allocateForSubmission(s.id)
      : null;
  ctx.log.info(
    { submissionId: s.id, validation: decision.validationStatus, reasonCodes: decision.reasonCodes, reward },
    "submission processed",
  );
  return { status: "completed" as const, ...decision, reward };
}

async function referenceRefs(
  versionId: string,
  brandId: string,
  rules: ChallengeRule[],
): Promise<StorageObjectRef[]> {
  const product = rules.find((r) => r.type === "product_held");
  const required = rules.find((r) => r.type === "required_product" && r.productName === product?.productName);
  const ids = required?.type === "required_product" ? required.referenceAssetIds : undefined;
  let query = serviceDb()
    .from("challenge_reference_assets")
    .select("brand_asset_id, brand_assets!inner(status)")
    .eq("version_id", versionId)
    .eq("brand_assets.status", "READY")
    .order("brand_asset_id");
  if (ids?.length) query = query.in("brand_asset_id", ids);
  const { data, error } = await query.limit(3);
  if (error) throw mapDbError(error, "Product references");
  if (product && (!ids?.length || data.length !== ids.length)) return [];
  return data.map((r) => assetRef(brandId, r.brand_asset_id));
}

/** After the last retry: never leave a submission stuck in PROCESSING. */
export async function markSubmissionFailed(submissionId: string) {
  await serviceDb()
    .from("challenge_submissions")
    .update({ processing_status: "FAILED", processing_stage: null })
    .eq("id", submissionId)
    .in("processing_status", ["QUEUED", "PROCESSING"]);
}
