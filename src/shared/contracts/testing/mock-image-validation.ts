import {
  ImageValidationProviderError,
  type ImageValidationInput,
  type ImageValidationResult,
  type ImageValidationService,
} from "../image-validation";

export type MockDecision = "approve" | "reject" | "review" | "timeout" | "fail";

/**
 * MOCK — local development and tests only. Refused in production by env validation.
 *
 * Deterministic. The decision comes from the injected `decide` function, otherwise from a
 * delimited marker in `imageRef.key` ("reject", "review", "timeout", "fail"), otherwise "approve".
 * Every rule passes on approve, fails on reject and is uncertain on review.
 */
export class MockImageValidationService implements ImageValidationService {
  readonly calls: ImageValidationInput[] = [];

  constructor(private readonly decide?: (input: ImageValidationInput) => MockDecision) {}

  validateImage(input: ImageValidationInput): Promise<ImageValidationResult> {
    this.calls.push(input);
    const decision = this.decide?.(input) ?? markerDecision(input.imageRef.key);

    if (decision === "timeout") {
      return Promise.reject(new ImageValidationProviderError("mock timeout", "timeout", true));
    }
    if (decision === "fail") {
      return Promise.reject(new ImageValidationProviderError("mock failure", "internal", false));
    }
    const outcome = decision === "approve" ? "pass" : decision === "reject" ? "fail" : "uncertain";
    const base = {
      provider: "mock",
      modelVersion: "mock-2",
      processingDurationMs: 0,
      moderation: { flagged: false, categories: [] },
      ruleResults: (input.visualRules ?? []).map(
        (r) => ({ ruleId: r.id, outcome, confidence: 0.9 }) as const,
      ),
      usage: { inputTokens: 0, outputTokens: 0, estimatedCostUsd: 0 },
    };
    if (decision === "reject") {
      return Promise.resolve({ ...base, decision: "rejected", confidence: 0.99, reasons: ["MOCK_REJECTED"] });
    }
    if (decision === "review") {
      return Promise.resolve({
        ...base,
        decision: "manual_review",
        confidence: 0.5,
        reasons: ["MOCK_UNCERTAIN"],
      });
    }
    return Promise.resolve({ ...base, decision: "approved", confidence: 0.95, reasons: [] });
  }
}

function markerDecision(key: string): MockDecision {
  const segments = key.split(/[^a-z0-9]+/);
  for (const marker of ["timeout", "fail", "reject", "review"] as const) {
    if (segments.includes(marker)) return marker;
  }
  return "approve";
}
