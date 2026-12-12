import type { ImageValidationResult } from "@/shared/contracts/image-validation";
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

export interface EvaluationInput {
  rules: ChallengeRule[];
  checkedAt: Date | null;
  matchedZoneIds: string[];
  ai: ImageValidationResult | { error: "unavailable" } | null;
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
  if (!i.checkedAt)
    return [
      {
        ruleId: "_presence",
        ruleType: "required_zone",
        category: "GEO_TEMPORAL",
        required: true,
        result: "FAIL",
        reasonCode: "LOCATION_UNVERIFIED",
      },
    ];
  const checkedAt = i.checkedAt.getTime();
  return i.rules.flatMap<RuleEvaluation>((r) => {
    const base = { ruleId: r.id, ruleType: r.type, required: r.required, category: "GEO_TEMPORAL" as const };
    if (r.type === "required_zone") {
      const inside = r.zoneIds.some((id) => i.matchedZoneIds.includes(id));
      return [
        { ...base, result: inside ? "PASS" : "FAIL", reasonCode: inside ? "INSIDE_ZONE" : "OUTSIDE_ZONE" },
      ];
    }
    // Historical interval rules apply to the server's admission time.
    if (r.type === "capture_time_window") {
      const tolerance = r.toleranceMinutes * 60000;
      const inside =
        (!r.from || checkedAt >= Date.parse(r.from) - tolerance) &&
        (!r.to || checkedAt <= Date.parse(r.to) + tolerance);
      return [
        {
          ...base,
          result: inside ? "PASS" : "FAIL",
          reasonCode: inside ? "IN_TIME_WINDOW" : "OUTSIDE_TIME_WINDOW",
        },
      ];
    }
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
