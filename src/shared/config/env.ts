import { z } from "zod";

/**
 * Server-side environment schema. Parsed once and cached.
 * Never import this module from client code: it contains the service-role key.
 */
const booleanFlag = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((v) => v === "true" || v === "1");

const envSchema = z
  .object({
    APP_ENV: z.enum(["local", "staging", "production"]).default("local"),
    APP_BASE_URL: z.url(),
    PUBLIC_FRONTEND_URL: z.url(),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

    SUPABASE_URL: z.url(),
    SUPABASE_ANON_KEY: z.string().min(1),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

    INNGEST_DEV: booleanFlag,
    INNGEST_EVENT_KEY: z.string().optional(),
    INNGEST_SIGNING_KEY: z.string().optional(),

    GUEST_SESSION_SECRET: z.string().min(32),
    GUEST_SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
    /** HMAC secret used to derive reward redemption codes. Rotating it invalidates unredeemed codes. */
    REWARD_CODE_SECRET: z.string().min(32),

    UPLOAD_MAX_FILE_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(25 * 1024 * 1024),
    UPLOAD_MAX_FILES_PER_SESSION: z.coerce.number().int().min(1).max(200).default(50),
    UPLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    DOWNLOAD_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),

    UPLOAD_GRACE_HOURS: z.coerce.number().int().min(0).max(720).default(72),
    IMAGE_MAX_PIXELS: z.coerce.number().int().min(1_000_000).max(200_000_000).default(60_000_000),
    PHOTO_TERMS_VERSION: z.string().min(1).max(32).default("2026-12"),
    CHALLENGE_TERMS_VERSION: z.string().min(1).max(32).default("2026-12"),

    PHOTO_MISSING_GPS_POLICY: z.enum(["manual_review", "reject"]).default("manual_review"),
    PHOTO_TIME_TOLERANCE_MINUTES: z.coerce.number().int().min(0).max(1440).default(60),
    ARTIST_MATCH_TOLERANCE_MINUTES: z.coerce.number().int().min(0).max(240).default(15),

    IMAGE_VALIDATION_PROVIDER: z.enum(["mock", "openai"]).default("mock"),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_VISION_MODEL: z.string().min(1).optional(),
    OPENAI_MODERATION_MODEL: z.string().min(1).default("omni-moderation-latest"),
    OPENAI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
    /** Estimated prices in USD per 1M tokens, used only for cost ESTIMATES (AI-08). */
    AI_PRICE_INPUT_PER_MTOK: z.coerce.number().min(0).default(0),
    AI_PRICE_OUTPUT_PER_MTOK: z.coerce.number().min(0).default(0),
    AI_PRICING_VERSION: z.string().default("unset"),
    AI_MAX_REQUESTS_PER_FESTIVAL_24H: z.coerce.number().int().min(1).default(2000),
    AI_MAX_REQUESTS_PER_CHALLENGE_24H: z.coerce.number().int().min(1).default(500),
    AI_MAX_IMAGE_EDGE_PX: z.coerce.number().int().min(256).max(2048).default(1024),

    FEATURE_FACE_SEARCH_ENABLED: booleanFlag,
    FESTIVAL_PHOTO_VISION_ENABLED: booleanFlag.optional().transform((v) => v ?? true),
    FACE_PYTHON: z.string().min(1).default("python3"),
    FACE_YUNET_MODEL: z.string().min(1).optional(),
    FACE_SFACE_MODEL: z.string().min(1).optional(),
    FACE_MODEL_VERSION: z.string().min(1).max(100).optional(),
    FACE_PROVIDER: z.enum(["mock", "opencv", "remote"]).default("mock"),
    /** FACE_PROVIDER=remote: URL of the OpenCV face function (api/face.py) and its shared secret. */
    FACE_SERVICE_URL: z.url().optional(),
    FACE_SERVICE_SECRET: z.string().min(32).optional(),
    FACE_MATCH_THRESHOLD: z.coerce.number().min(0.5).max(1).default(0.9),
    FACE_SEARCH_TTL_HOURS: z.coerce.number().int().min(1).max(168).default(24),
    FACE_CONSENT_VERSION: z.string().min(1).max(32).default("2026-12"),
    SELFIE_RETENTION_MINUTES: z.coerce
      .number()
      .int()
      .min(5)
      .max(24 * 60)
      .default(60),
  })
  .superRefine((env, ctx) => {
    if (
      env.FEATURE_FACE_SEARCH_ENABLED &&
      env.FACE_PROVIDER === "opencv" &&
      (!env.FACE_YUNET_MODEL || !env.FACE_SFACE_MODEL || !env.FACE_MODEL_VERSION)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["FACE_PROVIDER"],
        message: "OpenCV requires two model paths and a model version.",
      });
    }
    if (
      env.FEATURE_FACE_SEARCH_ENABLED &&
      env.FACE_PROVIDER === "remote" &&
      (!env.FACE_SERVICE_URL || !env.FACE_SERVICE_SECRET || !env.FACE_MODEL_VERSION)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["FACE_PROVIDER"],
        message:
          "The remote face provider requires FACE_SERVICE_URL, FACE_SERVICE_SECRET and a model version.",
      });
    }
    if (env.APP_ENV === "production") {
      if (env.IMAGE_VALIDATION_PROVIDER === "mock") {
        ctx.addIssue({
          code: "custom",
          path: ["IMAGE_VALIDATION_PROVIDER"],
          message: "The mock image validation provider is not allowed in production.",
        });
      }
      if ((env.FACE_PROVIDER as string) === "mock" && env.FEATURE_FACE_SEARCH_ENABLED) {
        ctx.addIssue({
          code: "custom",
          path: ["FACE_PROVIDER"],
          message: "The mock face provider is not allowed when face search is enabled in production.",
        });
      }
      if (env.REWARD_CODE_SECRET === env.GUEST_SESSION_SECRET) {
        ctx.addIssue({
          code: "custom",
          path: ["REWARD_CODE_SECRET"],
          message: "Must differ from GUEST_SESSION_SECRET.",
        });
      }
      if (env.INNGEST_DEV) {
        ctx.addIssue({
          code: "custom",
          path: ["INNGEST_DEV"],
          message: "INNGEST_DEV must be off in production.",
        });
      }
    }
    if (env.IMAGE_VALIDATION_PROVIDER === "openai" && (!env.OPENAI_API_KEY || !env.OPENAI_VISION_MODEL)) {
      ctx.addIssue({
        code: "custom",
        path: ["OPENAI_API_KEY"],
        message: "OPENAI_API_KEY and OPENAI_VISION_MODEL are required when IMAGE_VALIDATION_PROVIDER=openai.",
      });
    }
    if (env.APP_ENV !== "local" && !env.INNGEST_DEV && !env.INNGEST_SIGNING_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["INNGEST_SIGNING_KEY"],
        message: "INNGEST_SIGNING_KEY is required outside local development.",
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

let cached: Env | undefined;

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    // Only variable names and messages: never echo values (they may be secrets).
    super(`Invalid environment configuration:\n - ${issues.join("\n - ")}`);
    this.name = "EnvValidationError";
  }
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  // Empty values (e.g. `OPENAI_API_KEY=` in a dotenv file) mean "not set".
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ""),
  );
  const result = envSchema.safeParse(cleaned);
  if (!result.success) {
    throw new EnvValidationError(result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  }
  return result.data;
}

export function getEnv(): Env {
  cached ??= parseEnv(process.env);
  return cached;
}

/** Test helper: reset the cache after mutating process.env. */
export function resetEnvCacheForTests(): void {
  cached = undefined;
}
