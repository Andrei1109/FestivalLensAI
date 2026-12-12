import type { ImageValidationResult, RuleResult, VisualRule } from "@/shared/contracts/image-validation";
import type { ModelOutput } from "./prompt";

/**
 * AI-05 — deterministic decision from per-rule outcomes. The model's `overall` is ignored.
 *   pass needs confidence ≥ PASS_MIN, fail needs ≥ FAIL_MIN, otherwise the rule is uncertain.
 *   any required fail → rejected; any required uncertain / suspected edit → manual_review.
 */
export const PASS_MIN = 0.6;
export const FAIL_MIN = 0.7;

export function decideFromModel(
  rules: readonly VisualRule[],
  output: ModelOutput,
): Pick<ImageValidationResult, "decision" | "confidence" | "reasons" | "ruleResults"> {
  const byId = new Map(output.rules.map((r) => [r.rule_id, r]));
  const ruleResults: RuleResult[] = rules.map((rule) => {
    const r = byId.get(rule.id);
    if (!r) return { ruleId: rule.id, outcome: "uncertain", reasonCode: "NOT_EVALUATED" };
    const outcome =
      r.outcome === "pass" && r.confidence >= PASS_MIN
        ? "pass"
        : r.outcome === "fail" && r.confidence >= FAIL_MIN
          ? "fail"
          : "uncertain";
    return { ruleId: rule.id, outcome, confidence: r.confidence, reasonCode: r.reason_code };
  });
  const required = rules.filter((r) => r.required).map((r) => r.id);
  const requiredResults = ruleResults.filter((r) => required.includes(r.ruleId));
  const failed = requiredResults.filter((r) => r.outcome === "fail");
  const uncertain = requiredResults.filter((r) => r.outcome === "uncertain");
  const reasons = [
    ...failed.map(() => "RULE_NOT_SATISFIED"),
    ...uncertain.map(() => "RULE_UNCERTAIN"),
    ...(output.screenshot_or_edited ? ["POSSIBLY_EDITED_OR_SCREENSHOT"] : []),
  ];
  const confidences = requiredResults.map((r) => r.confidence ?? 0);
  const confidence = confidences.length ? Math.min(...confidences) : undefined;
  const decision =
    failed.length > 0
      ? "rejected"
      : uncertain.length > 0 || output.screenshot_or_edited
        ? "manual_review"
        : "approved";
  return {
    decision,
    reasons: [...new Set(reasons)],
    ruleResults,
    ...(confidence !== undefined ? { confidence } : {}),
  };
}
