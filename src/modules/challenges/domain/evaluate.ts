import type { ImageValidationResult } from "@/shared/contracts/image-validation";
import type { CaptureTime, GpsCoordinates } from "@/shared/contracts/metadata";
import { parseLocalDateTime, resolveLocalTime } from "@/shared/time/zoned";
import { VISUAL_TYPES, type ChallengeRule } from "./rules";

/**
 * SUB-05..08 — pure evaluation of one submission against a challenge version.
 * Deterministic and geo/temporal rules run first; visual rules come from the AI result.
 * Any infrastructure uncertainty becomes UNCERTAIN (manual review), never PASS.
 */
export type RuleOutcome = "PASS" | "FAIL" | "UNCERTAIN" | "SKIPPED";
export type RuleCategory = "DETERMINISTIC" | "GEO_TEMPORAL" | "VISUAL" | "MODERATION";

export interface RuleEvaluation {
  ruleId: string;
  ruleType: string;
  category: RuleCategory;
  required: boolean;
  result: RuleOutcome;
  confidence?: number;
  reasonCode?: string;
}

export type GpsPolicy = "REQUIRED" | "MANUAL_REVIEW_IF_MISSING" | "NOT_REQUIRED";

export interface EvaluationInput {
  rules: ChallengeRule[];
  gpsPolicy: GpsPolicy;
  gps: GpsCoordinates | null;
  captureTime: CaptureTime;
  timezone: string;
  challengeWindow: { startsAt: Date; endsAt: Date };
  /** Submission arrival time: capture after it is impossible. */
  submittedAt: Date;
  /** zoneId → inside? (null = could not be checked). */
  zoneHits: Map<string, boolean | null>;
  ai: ImageValidationResult | { error: "unavailable" } | null;
}

function captureInstants(t: CaptureTime, timezone: string): Date[] | null {
  if (t.kind === "exact") return [t.instant];
  if (t.kind === "local") {
    const local = parseLocalDateTime(t.localDateTime);
    return local ? resolveLocalTime(local, timezone) : null;
  }
  return null;
}

function zoneRule(r: Extract<ChallengeRule, { type: "required_zone" }>, i: EvaluationInput): RuleEvaluation {
  const out = { ruleId: r.id, ruleType: r.type, category: "GEO_TEMPORAL" as const, required: r.required };
  if (!i.gps) {
    if (i.gpsPolicy === "NOT_REQUIRED") return { ...out, result: "SKIPPED", reasonCode: "GPS_NOT_REQUIRED" };
    return {
      ...out,
      result: i.gpsPolicy === "REQUIRED" ? "FAIL" : "UNCERTAIN",
      reasonCode: "MISSING_GPS",
    };
  }
  const hits = r.zoneIds.map((z) => i.zoneHits.get(z) ?? null);
  if (hits.some((h) => h === true)) return { ...out, result: "PASS", reasonCode: "INSIDE_ZONE" };
  if (hits.some((h) => h === null))
    return { ...out, result: "UNCERTAIN", reasonCode: "ZONE_CHECK_UNAVAILABLE" };
  return { ...out, result: "FAIL", reasonCode: "OUTSIDE_ZONE" };
}

function timeRule(
  r: Extract<ChallengeRule, { type: "capture_time_window" }>,
  i: EvaluationInput,
): RuleEvaluation {
  const out = { ruleId: r.id, ruleType: r.type, category: "GEO_TEMPORAL" as const, required: r.required };
  const instants = captureInstants(i.captureTime, i.timezone);
  if (instants === null) {
    return {
      ...out,
      result: "UNCERTAIN",
      reasonCode: i.captureTime.kind === "invalid" ? "INVALID_TIMESTAMP" : "MISSING_TIMESTAMP",
    };
  }
  if (instants.length === 0) return { ...out, result: "UNCERTAIN", reasonCode: "AMBIGUOUS_TIMESTAMP" };
  const tol = r.toleranceMinutes * 60_000;
  const from = (r.from ? Date.parse(r.from) : i.challengeWindow.startsAt.getTime()) - tol;
  const to = (r.to ? Date.parse(r.to) : i.challengeWindow.endsAt.getTime()) + tol;
  const notAfter = i.submittedAt.getTime() + 10 * 60_000;
  const verdicts = instants.map((d) => {
    const t = d.getTime();
    if (t > notAfter) return "FUTURE";
    return t >= from && t <= to ? "IN" : "OUT";
  });
  if (verdicts.every((v) => v === "IN")) return { ...out, result: "PASS", reasonCode: "IN_TIME_WINDOW" };
  if (verdicts.every((v) => v === "FUTURE"))
    return { ...out, result: "FAIL", reasonCode: "FUTURE_TIMESTAMP" };
  if (verdicts.every((v) => v === "OUT"))
    return { ...out, result: "FAIL", reasonCode: "OUTSIDE_TIME_WINDOW" };
  return { ...out, result: "UNCERTAIN", reasonCode: "AMBIGUOUS_TIMESTAMP" };
}

function visualRule(r: ChallengeRule, i: EvaluationInput): RuleEvaluation {
  const out = { ruleId: r.id, ruleType: r.type, category: "VISUAL" as const, required: r.required };
  if (i.ai === null) return { ...out, result: "SKIPPED", reasonCode: "NOT_EVALUATED" };
  if ("error" in i.ai) return { ...out, result: "UNCERTAIN", reasonCode: "AI_PROVIDER_UNAVAILABLE" };
  const rr = i.ai.ruleResults?.find((x) => x.ruleId === r.id);
  if (!rr) {
    const reason = i.ai.reasons.includes("AI_OUTPUT_INVALID") ? "AI_OUTPUT_INVALID" : "NOT_EVALUATED";
    return { ...out, result: "UNCERTAIN", reasonCode: reason };
  }
  return {
    ...out,
    result: rr.outcome === "pass" ? "PASS" : rr.outcome === "fail" ? "FAIL" : "UNCERTAIN",
    ...(rr.confidence !== undefined ? { confidence: rr.confidence } : {}),
    ...(rr.reasonCode ? { reasonCode: rr.reasonCode } : {}),
  };
}

/** Geo/temporal rules only (run before AI to skip paid calls on hard failures). */
export function evaluateDeterministic(i: EvaluationInput): RuleEvaluation[] {
  return i.rules.flatMap((r) => {
    if (r.type === "required_zone") return [zoneRule(r, i)];
    if (r.type === "capture_time_window") return [timeRule(r, i)];
    return [];
  });
}

export function evaluateAll(i: EvaluationInput): RuleEvaluation[] {
  const det = evaluateDeterministic(i);
  const visual = i.rules.filter((r) => VISUAL_TYPES.has(r.type)).map((r) => visualRule(r, i));
  const moderation: RuleEvaluation[] =
    i.ai && !("error" in i.ai) && i.ai.moderation
      ? [
          {
            ruleId: "_moderation",
            ruleType: "moderation",
            category: "MODERATION",
            required: true,
            result: i.ai.moderation.flagged ? "FAIL" : "PASS",
            reasonCode: i.ai.moderation.flagged ? "UNSAFE_CONTENT" : "SAFE",
          },
        ]
      : [];
  return [...det, ...visual, ...moderation];
}

export const hasRequiredFailure = (rs: RuleEvaluation[]) => rs.some((r) => r.required && r.result === "FAIL");

export interface SubmissionDecision {
  validationStatus: "APPROVED" | "REJECTED" | "MANUAL_REVIEW";
  moderationStatus: "PASSED" | "REJECTED" | "REVIEW";
  reasonCodes: string[];
}

export function decideSubmission(rs: RuleEvaluation[], preFailures: string[] = []): SubmissionDecision {
  const mod = rs.find((r) => r.category === "MODERATION");
  const moderationStatus = !mod ? "REVIEW" : mod.result === "FAIL" ? "REJECTED" : "PASSED";
  const failed = rs.filter((r) => r.required && r.result === "FAIL");
  const uncertain = rs.filter((r) => r.required && r.result === "UNCERTAIN");
  const reasonCodes = [
    ...preFailures,
    ...failed.map((r) => r.reasonCode ?? "RULE_FAILED"),
    ...uncertain.map((r) => r.reasonCode ?? "RULE_UNCERTAIN"),
  ];
  const unique = [...new Set(reasonCodes)];
  if (preFailures.length > 0 || failed.length > 0 || moderationStatus === "REJECTED") {
    return { validationStatus: "REJECTED", moderationStatus, reasonCodes: unique };
  }
  if (uncertain.length > 0 || moderationStatus === "REVIEW") {
    return { validationStatus: "MANUAL_REVIEW", moderationStatus, reasonCodes: unique };
  }
  return { validationStatus: "APPROVED", moderationStatus, reasonCodes: unique };
}
