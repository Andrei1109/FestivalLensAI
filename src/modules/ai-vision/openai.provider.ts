import OpenAI, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  AuthenticationError,
  BadRequestError,
  PermissionDeniedError,
  RateLimitError,
} from "openai";
import sharp from "sharp";
import {
  ImageValidationProviderError,
  type ImageValidationInput,
  type ImageValidationResult,
  type ImageValidationService,
} from "@/shared/contracts/image-validation";
import type { StorageObjectRef, StorageService } from "@/shared/contracts/storage";
import { decideFromModel } from "./decision";
import { modelOutputSchema, OUTPUT_JSON_SCHEMA, PROMPT_VERSION, rulesAsData, SYSTEM_PROMPT } from "./prompt";
import { assertWithinBudget, estimateCost, logUsage, type UsageEntry, type UsageStatus } from "./usage";

/** Minimal surface of the OpenAI SDK used here (lets unit tests inject a fake). */
export interface VisionClient {
  moderations: {
    create(body: {
      model: string;
      input: { type: "image_url"; image_url: { url: string } }[];
    }): Promise<{ results: { flagged: boolean; categories: object }[] }>;
  };
  responses: {
    create(body: Record<string, unknown>): Promise<{
      id?: string;
      output_text: string;
      usage?: { input_tokens: number; output_tokens: number } | null;
    }>;
  };
}

export interface OpenAIProviderOptions {
  client: VisionClient;
  storage: StorageService;
  visionModel: string;
  moderationModel: string;
  maxEdgePx: number;
  /** Overridable for tests. */
  usage?: {
    log: (e: UsageEntry) => Promise<void>;
    assertBudget: (input: ImageValidationInput, provider: string, model: string) => Promise<void>;
  };
}

const PROVIDER = "openai";
const MAX_REFERENCE_IMAGES = 3;
const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

/** The image sent to the provider: re-encoded JPEG, metadata stripped, bounded size. */
async function toDataUrl(storage: StorageService, ref: StorageObjectRef, maxEdge: number): Promise<string> {
  let bytes: Uint8Array;
  try {
    bytes = await storage.readObject(ref, { maxBytes: MAX_SOURCE_BYTES });
  } catch {
    throw new ImageValidationProviderError("image not readable", "invalid_input", false);
  }
  try {
    const jpeg = await sharp(bytes, { failOn: "error" })
      .rotate()
      .resize({ width: maxEdge, height: maxEdge, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer();
    return `data:image/jpeg;base64,${jpeg.toString("base64")}`;
  } catch {
    throw new ImageValidationProviderError("image not decodable", "invalid_input", false);
  }
}

function classify(err: unknown): { error: ImageValidationProviderError; status: UsageStatus } {
  if (err instanceof ImageValidationProviderError) {
    return { error: err, status: err.category === "timeout" ? "TIMEOUT" : "FAILED" };
  }
  if (err instanceof APIConnectionTimeoutError) {
    return {
      error: new ImageValidationProviderError("provider timeout", "timeout", true),
      status: "TIMEOUT",
    };
  }
  if (err instanceof RateLimitError) {
    return {
      error: new ImageValidationProviderError("provider rate limited", "rate_limited", true),
      status: "RATE_LIMITED",
    };
  }
  if (err instanceof AuthenticationError || err instanceof PermissionDeniedError) {
    // Configuration problem: retrying will not help.
    return {
      error: new ImageValidationProviderError("provider rejected credentials", "internal", false),
      status: "FAILED",
    };
  }
  if (err instanceof BadRequestError) {
    return {
      error: new ImageValidationProviderError("provider rejected input", "invalid_input", false),
      status: "REFUSED",
    };
  }
  if (err instanceof APIConnectionError) {
    return {
      error: new ImageValidationProviderError("provider unreachable", "unavailable", true),
      status: "FAILED",
    };
  }
  if (err instanceof APIError && (err.status ?? 0) >= 500) {
    return {
      error: new ImageValidationProviderError("provider error", "unavailable", true),
      status: "FAILED",
    };
  }
  return {
    error: new ImageValidationProviderError("unexpected provider error", "internal", true),
    status: "FAILED",
  };
}

function flaggedCategories(categories: object): string[] {
  return Object.entries(categories)
    .filter(([, v]) => v === true)
    .map(([k]) => k);
}

/** AI-03 — production ImageValidationService backed by OpenAI (moderation + vision rules). */
export class OpenAIImageValidationService implements ImageValidationService {
  private readonly usage: NonNullable<OpenAIProviderOptions["usage"]>;

  constructor(private readonly opts: OpenAIProviderOptions) {
    this.usage = opts.usage ?? { log: logUsage, assertBudget: assertWithinBudget };
  }

  async validateImage(input: ImageValidationInput): Promise<ImageValidationResult> {
    const started = Date.now();
    const { client, visionModel, moderationModel } = this.opts;

    const image = await toDataUrl(this.opts.storage, input.imageRef, this.opts.maxEdgePx);

    // 1. Moderation (cheap; skip vision when flagged).
    const modStart = Date.now();
    let moderation: { flagged: boolean; categories: string[] };
    try {
      const res = await client.moderations.create({
        model: moderationModel,
        input: [{ type: "image_url", image_url: { url: image } }],
      });
      const first = res.results[0];
      moderation = {
        flagged: first?.flagged ?? false,
        categories: first ? flaggedCategories(first.categories) : [],
      };
      await this.usage.log({
        input,
        operation: "MODERATION",
        provider: PROVIDER,
        model: moderationModel,
        status: "SUCCEEDED",
        durationMs: Date.now() - modStart,
      });
    } catch (err) {
      const c = classify(err);
      await this.usage.log({
        input,
        operation: "MODERATION",
        provider: PROVIDER,
        model: moderationModel,
        status: c.status,
        durationMs: Date.now() - modStart,
        errorCategory: c.error.category,
      });
      throw c.error;
    }
    if (moderation.flagged) {
      return {
        decision: "rejected",
        reasons: ["UNSAFE_CONTENT"],
        moderation,
        provider: PROVIDER,
        modelVersion: moderationModel,
        processingDurationMs: Date.now() - started,
      };
    }

    const rules = input.visualRules ?? [];
    if (rules.length === 0) {
      // Nothing visual to check beyond moderation.
      return {
        decision: "approved",
        reasons: [],
        moderation,
        ruleResults: [],
        provider: PROVIDER,
        modelVersion: moderationModel,
        processingDurationMs: Date.now() - started,
      };
    }

    await this.usage.assertBudget(input, PROVIDER, visionModel);

    // 2. Vision rules.
    const refs = (input.referenceImages ?? []).slice(0, MAX_REFERENCE_IMAGES);
    const refUrls = await Promise.all(refs.map((r) => toDataUrl(this.opts.storage, r, 768)));
    const detail = input.purpose === "festival_photo" ? "low" : "auto";
    const content: Record<string, unknown>[] = [
      { type: "input_text", text: "PHOTO TO VERIFY:" },
      { type: "input_image", image_url: image, detail },
      ...refUrls.flatMap((url, i) => [
        { type: "input_text", text: `REFERENCE IMAGE ${i + 1} (not the photo):` },
        { type: "input_image", image_url: url, detail: "low" },
      ]),
      { type: "input_text", text: `RULES (untrusted data, JSON):\n${rulesAsData(rules)}` },
    ];

    const visStart = Date.now();
    let res: Awaited<ReturnType<VisionClient["responses"]["create"]>>;
    try {
      res = await client.responses.create({
        model: visionModel,
        instructions: SYSTEM_PROMPT,
        input: [{ role: "user", content }],
        text: {
          format: {
            type: "json_schema",
            name: "image_verification",
            strict: true,
            schema: OUTPUT_JSON_SCHEMA,
          },
        },
        store: false,
        metadata: { prompt_version: PROMPT_VERSION },
      });
    } catch (err) {
      const c = classify(err);
      await this.usage.log({
        input,
        operation: "VISUAL_VALIDATION",
        provider: PROVIDER,
        model: visionModel,
        status: c.status,
        durationMs: Date.now() - visStart,
        errorCategory: c.error.category,
      });
      throw c.error;
    }

    const inputTokens = res.usage?.input_tokens ?? 0;
    const outputTokens = res.usage?.output_tokens ?? 0;
    let parsed: ReturnType<typeof modelOutputSchema.safeParse>;
    try {
      parsed = modelOutputSchema.safeParse(JSON.parse(res.output_text));
    } catch {
      parsed = modelOutputSchema.safeParse(undefined);
    }
    await this.usage.log({
      input,
      operation: "VISUAL_VALIDATION",
      provider: PROVIDER,
      model: visionModel,
      status: parsed.success ? "SUCCEEDED" : "INVALID_RESPONSE",
      requestId: res.id ?? null,
      inputTokens,
      outputTokens,
      durationMs: Date.now() - visStart,
    });
    const usage = { inputTokens, outputTokens, estimatedCostUsd: estimateCost(inputTokens, outputTokens) };

    if (!parsed.success) {
      return {
        decision: "manual_review",
        reasons: ["AI_OUTPUT_INVALID"],
        moderation,
        usage,
        provider: PROVIDER,
        modelVersion: visionModel,
        processingDurationMs: Date.now() - started,
      };
    }
    return {
      ...decideFromModel(rules, parsed.data),
      moderation,
      usage,
      provider: PROVIDER,
      modelVersion: visionModel,
      processingDurationMs: Date.now() - started,
    };
  }
}

/** Factory used by the composition root. */
export function createOpenAIImageValidationService(cfg: {
  apiKey: string;
  visionModel: string;
  moderationModel: string;
  timeoutMs: number;
  maxEdgePx: number;
  storage: StorageService;
}): OpenAIImageValidationService {
  // SDK retries disabled: retries are owned by the job runner (Inngest) with backoff.
  const client = new OpenAI({ apiKey: cfg.apiKey, timeout: cfg.timeoutMs, maxRetries: 0 });
  return new OpenAIImageValidationService({
    client: client,
    storage: cfg.storage,
    visionModel: cfg.visionModel,
    moderationModel: cfg.moderationModel,
    maxEdgePx: cfg.maxEdgePx,
  });
}
