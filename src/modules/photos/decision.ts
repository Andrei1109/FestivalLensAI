import type { CaptureTime, FileValidationErrorCode } from "@/shared/contracts/metadata";
import type { GeoValidationResult } from "@/shared/contracts/geo";
import type { ImageValidationResult } from "@/shared/contracts/image-validation";
import { resolveLocalTime, parseLocalDateTime } from "@/shared/time/zoned";

/**
 * PHOTO-08 — pure decision logic. Every check yields PASS / FAIL / REVIEW / UNKNOWN and an
 * optional public reason code. Any FAIL rejects; otherwise any REVIEW needs manual review;
 * otherwise the photo is approved. AI failures never auto-approve.
 */
export type CheckType = "FILE" | "DUPLICATE" | "LOCATION" | "TIMESTAMP" | "AI_MODERATION" | "AI_CONTENT";
export type Outcome = "PASS" | "FAIL" | "REVIEW" | "UNKNOWN";
export type PhotoReasonCode =
  | "INVALID_FILE"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FORMAT"
  | "OUTSIDE_FESTIVAL_ZONE"
  | "OUTSIDE_FESTIVAL_TIME"
  | "MISSING_GPS"
  | "MISSING_TIMESTAMP"
  | "CONTENT_REJECTED"
  | "DUPLICATE_IMAGE"
  | "AI_PROVIDER_UNAVAILABLE"
  | "MANUAL_REVIEW_REQUIRED";

export interface CheckResult {
  checkType: CheckType;
  outcome: Outcome;
  reasonCode?: PhotoReasonCode;
  details?: Record<string, string | number | boolean | null>;
}

export function fileCheck(code: FileValidationErrorCode | null): CheckResult {
  if (code === null) return { checkType: "FILE", outcome: "PASS" };
  const reasonCode: PhotoReasonCode =
    code === "UNSUPPORTED_FORMAT"
      ? "UNSUPPORTED_FORMAT"
      : code === "INVALID_FILE"
        ? "INVALID_FILE"
        : "FILE_TOO_LARGE";
  return { checkType: "FILE", outcome: "FAIL", reasonCode, details: { code } };
}

export function duplicateCheck(duplicate: "none" | "same_uploader" | "other_uploader"): CheckResult {
  if (duplicate === "none") return { checkType: "DUPLICATE", outcome: "PASS" };
  if (duplicate === "same_uploader")
    return { checkType: "DUPLICATE", outcome: "FAIL", reasonCode: "DUPLICATE_IMAGE" };
  // Same bytes from someone else: could be a shared photo; a human decides.
  return { checkType: "DUPLICATE", outcome: "REVIEW", reasonCode: "DUPLICATE_IMAGE" };
}

export function locationCheck(
  geo: GeoValidationResult,
  missingGpsPolicy: "manual_review" | "reject",
): CheckResult {
  if (geo.status === "inside") return { checkType: "LOCATION", outcome: "PASS" };
  if (geo.status === "outside")
    return { checkType: "LOCATION", outcome: "FAIL", reasonCode: "OUTSIDE_FESTIVAL_ZONE" };
  if (geo.reasonCode === "NO_ZONE_CONFIGURED") {
    return { checkType: "LOCATION", outcome: "UNKNOWN", details: { reason: "NO_ZONE_CONFIGURED" } };
  }
  return {
    checkType: "LOCATION",
    outcome: missingGpsPolicy === "reject" ? "FAIL" : "REVIEW",
    reasonCode: "MISSING_GPS",
    details: { reason: geo.reasonCode ?? "MISSING_COORDINATES" },
  };
}

export interface TimeWindow {
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  toleranceMinutes: number;
  /** Capture times after this instant (upload time + skew) are impossible. */
  notAfter: Date;
}

export interface TimeCheck extends CheckResult {
  capturedAt: Date | null;
}

export function timestampCheck(capture: CaptureTime, window: TimeWindow): TimeCheck {
  const tolerance = window.toleranceMinutes * 60_000;
  const inside = (d: Date) =>
    d.getTime() >= window.startsAt.getTime() - tolerance &&
    d.getTime() <= window.endsAt.getTime() + tolerance;
  const review = (reason: string): TimeCheck => ({
    checkType: "TIMESTAMP",
    outcome: "REVIEW",
    reasonCode: "MISSING_TIMESTAMP",
    details: { reason },
    capturedAt: null,
  });

  let candidates: Date[];
  if (capture.kind === "exact") candidates = [capture.instant];
  else if (capture.kind === "local") {
    const local = parseLocalDateTime(capture.localDateTime);
    if (!local) return review("INVALID_TIMESTAMP");
    candidates = resolveLocalTime(local, window.timezone);
    if (candidates.length === 0) return review("NONEXISTENT_LOCAL_TIME");
  } else return review(capture.kind === "missing" ? "MISSING_TIMESTAMP" : "INVALID_TIMESTAMP");

  if (candidates.every((d) => d.getTime() > window.notAfter.getTime()))
    return review("CAPTURE_TIME_IN_FUTURE");
  const insideCount = candidates.filter(inside).length;
  const capturedAt = candidates[0] ?? null;
  if (insideCount === candidates.length) {
    return {
      checkType: "TIMESTAMP",
      outcome: "PASS",
      capturedAt,
      details: { ambiguous: candidates.length > 1 },
    };
  }
  if (insideCount === 0) {
    return { checkType: "TIMESTAMP", outcome: "FAIL", reasonCode: "OUTSIDE_FESTIVAL_TIME", capturedAt };
  }
  return { ...review("AMBIGUOUS_LOCAL_TIME"), capturedAt };
}

export function aiChecks(
  result: ImageValidationResult | { error: "unavailable" } | { skipped: true },
): CheckResult[] {
  if ("skipped" in result) return [];
  if ("error" in result) {
    return [{ checkType: "AI_CONTENT", outcome: "REVIEW", reasonCode: "AI_PROVIDER_UNAVAILABLE" }];
  }
  const moderation: CheckResult = result.moderation?.flagged
    ? {
        checkType: "AI_MODERATION",
        outcome: "FAIL",
        reasonCode: "CONTENT_REJECTED",
        details: { categories: result.moderation.categories.join(",").slice(0, 200) },
      }
    : { checkType: "AI_MODERATION", outcome: "PASS" };
  const content: CheckResult =
    result.decision === "approved"
      ? { checkType: "AI_CONTENT", outcome: "PASS" }
      : result.decision === "rejected"
        ? { checkType: "AI_CONTENT", outcome: "FAIL", reasonCode: "CONTENT_REJECTED" }
        : { checkType: "AI_CONTENT", outcome: "REVIEW", reasonCode: "MANUAL_REVIEW_REQUIRED" };
  content.details = {
    reasons: result.reasons.join(",").slice(0, 200),
    confidence: result.confidence ?? null,
  };
  return [moderation, content];
}

/** True when the cheap checks already reject the photo (AI call can be skipped). */
export function hasHardFailure(checks: readonly CheckResult[]): boolean {
  return checks.some((c) => c.outcome === "FAIL");
}

export function decide(checks: readonly CheckResult[]): {
  moderationStatus: "APPROVED" | "REJECTED" | "PENDING_REVIEW";
  reasonCodes: PhotoReasonCode[];
} {
  const failed = checks.filter((c) => c.outcome === "FAIL");
  const review = checks.filter((c) => c.outcome === "REVIEW");
  const codes = (list: CheckResult[]) => [
    ...new Set(list.map((c) => c.reasonCode).filter((r): r is PhotoReasonCode => r !== undefined)),
  ];
  if (failed.length > 0) return { moderationStatus: "REJECTED", reasonCodes: codes(failed) };
  if (review.length > 0) {
    return {
      moderationStatus: "PENDING_REVIEW",
      reasonCodes: [...new Set([...codes(review), "MANUAL_REVIEW_REQUIRED" as const])],
    };
  }
  return { moderationStatus: "APPROVED", reasonCodes: [] };
}
