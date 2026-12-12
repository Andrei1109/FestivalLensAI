import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import { ImageValidationProviderError, type ImageValidationInput } from "@/shared/contracts/image-validation";
import { logger } from "@/shared/logging/logger";

/** AI-08 — usage/cost log and request budgets. Logging failures never break validation. */
export type UsageStatus =
  "SUCCEEDED" | "FAILED" | "TIMEOUT" | "RATE_LIMITED" | "REFUSED" | "INVALID_RESPONSE" | "BUDGET_EXCEEDED";

export interface UsageEntry {
  input: ImageValidationInput;
  operation: "VISUAL_VALIDATION" | "MODERATION";
  provider: string;
  model: string;
  status: UsageStatus;
  requestId?: string | null;
  inputTokens?: number;
  outputTokens?: number;
  durationMs: number;
  errorCategory?: string;
}

export function estimateCost(inputTokens: number, outputTokens: number): number {
  const env = getEnv();
  return (
    (inputTokens * env.AI_PRICE_INPUT_PER_MTOK + outputTokens * env.AI_PRICE_OUTPUT_PER_MTOK) / 1_000_000
  );
}

export async function logUsage(e: UsageEntry): Promise<void> {
  const env = getEnv();
  const { error } = await serviceDb()
    .from("ai_usage_logs")
    .insert({
      festival_id: e.input.festivalId,
      brand_id: e.input.subject?.brandId ?? null,
      challenge_id: e.input.challengeId ?? null,
      submission_id: e.input.subject?.submissionId ?? null,
      photo_id: e.input.subject?.photoId ?? null,
      purpose: e.input.purpose,
      operation: e.operation,
      provider: e.provider,
      model: e.model,
      request_id: e.requestId ?? null,
      input_units: e.inputTokens ?? null,
      output_units: e.outputTokens ?? null,
      estimated_cost:
        e.inputTokens !== undefined || e.outputTokens !== undefined
          ? estimateCost(e.inputTokens ?? 0, e.outputTokens ?? 0)
          : null,
      pricing_version: env.AI_PRICING_VERSION,
      duration_ms: e.durationMs,
      status: e.status,
      error_category: e.errorCategory ?? null,
      correlation_id: e.input.correlationId.slice(0, 128),
    });
  if (error) logger.error({ code: error.code }, "ai usage log write failed");
}

/** Throws a non-retryable `budget_exceeded` error when a 24 h request budget is used up. */
export async function assertWithinBudget(
  input: ImageValidationInput,
  provider: string,
  model: string,
): Promise<void> {
  const env = getEnv();
  const { data, error } = await serviceDb().rpc("reserve_vision_request", {
    p_festival: input.festivalId,
    p_challenge: input.challengeId ?? (null as unknown as string),
    p_festival_limit: env.AI_MAX_REQUESTS_PER_FESTIVAL_24H,
    p_challenge_limit: env.AI_MAX_REQUESTS_PER_CHALLENGE_24H,
  });
  if (error) {
    throw new ImageValidationProviderError("budget reservation unavailable", "unavailable", true);
  }
  if (!data) {
    await logUsage({
      input,
      operation: "VISUAL_VALIDATION",
      provider,
      model,
      status: "BUDGET_EXCEEDED",
      durationMs: 0,
    });
    throw new ImageValidationProviderError("AI request budget exceeded", "budget_exceeded", false);
  }
}
