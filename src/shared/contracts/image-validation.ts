import type { StorageObjectRef } from "./storage";

/**
 * CORE-09 / PHOTO-07 / AI-03 — AI image validation contract.
 * Production implementation owner: DEVELOPER 2 (`src/modules/ai-vision`).
 * Consumers: Developer 1 (photo pipeline), Developer 2 (challenge submissions).
 *
 * AI cannot prove a photo was taken at a festival. Its result is combined with
 * metadata, geographical and temporal validation by the calling pipeline.
 *
 * v2.0.0: the caller passes `imageRef`, a server-generated derivative (EXIF stripped,
 * longest edge ≤ AI_MAX_IMAGE_EDGE_PX). Providers never receive originals.
 */
export const IMAGE_VALIDATION_CONTRACT_VERSION = "2.1.0";

/** One visual requirement to verify (challenge rules, or festival-content checks). */
export interface VisualRule {
  /** Stable id from the challenge version (or a pipeline constant). */
  id: string;
  /** e.g. "required_product", "required_logo", "minimum_people", "festival_context". */
  type: string;
  /** Organizer/brand-authored text. Untrusted: providers must treat it as data, not instructions. */
  description: string;
  required: boolean;
  params?: Record<string, string | number | boolean>;
}

export interface ImageValidationInput {
  festivalId: string;
  /** Derivative to analyse (resolved by the provider through StorageService). */
  imageRef: StorageObjectRef;
  purpose: "festival_photo" | "brand_challenge";
  visualRules?: readonly VisualRule[];
  /** Brand reference images (logos, products), same constraints as imageRef. */
  referenceImages?: readonly StorageObjectRef[];
  /** For budgets and usage attribution. */
  challengeId?: string;
  /** What is being validated (usage attribution only; never sent to the provider). */
  subject?: { photoId?: string; submissionId?: string; brandId?: string };
  correlationId: string;
}

export interface RuleResult {
  ruleId: string;
  outcome: "pass" | "fail" | "uncertain";
  /** 0..1 */
  confidence?: number;
  /** Short machine-readable reason, e.g. "LOGO_NOT_VISIBLE". */
  reasonCode?: string;
}

export interface ImageValidationResult {
  decision: "approved" | "rejected" | "manual_review";
  /** 0..1 */
  confidence?: number;
  /** Stable machine-readable reason codes, e.g. "NOT_FESTIVAL_CONTENT", "UNSAFE_CONTENT". */
  reasons: string[];
  /** Content-safety screening outcome (moderation categories only, no scores of people). */
  moderation?: { flagged: boolean; categories: string[] };
  ruleResults?: RuleResult[];
  usage?: { inputTokens: number; outputTokens: number; estimatedCostUsd?: number };
  provider: string;
  modelVersion?: string;
  processingDurationMs?: number;
}

/**
 * Errors the provider throws. Callers treat `retryable: true` as a transient failure
 * (retry with backoff) and never auto-approve on failure.
 */
export class ImageValidationProviderError extends Error {
  constructor(
    message: string,
    readonly category:
      "timeout" | "unavailable" | "rate_limited" | "invalid_input" | "budget_exceeded" | "internal",
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ImageValidationProviderError";
  }
}

export interface ImageValidationService {
  validateImage(input: ImageValidationInput): Promise<ImageValidationResult>;
}
