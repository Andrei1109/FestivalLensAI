import { describe, expect, it } from "vitest";
import { EnvValidationError, parseEnv } from "@/shared/config/env";

const base = {
  APP_ENV: "local",
  APP_BASE_URL: "http://localhost:3000",
  PUBLIC_FRONTEND_URL: "http://localhost:3001",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  GUEST_SESSION_SECRET: "x".repeat(40),
  REWARD_CODE_SECRET: "r".repeat(40),
  INNGEST_DEV: "1",
};

describe("parseEnv", () => {
  it("accepts a valid local configuration and applies defaults", () => {
    const env = parseEnv(base);
    expect(env.APP_ENV).toBe("local");
    expect(env.INNGEST_DEV).toBe(true);
    expect(env.FEATURE_FACE_SEARCH_ENABLED).toBe(false);
    expect(env.PHOTO_MISSING_GPS_POLICY).toBe("manual_review");
    expect(env.UPLOAD_MAX_FILE_BYTES).toBe(25 * 1024 * 1024);
  });

  it("rejects missing required variables without echoing values", () => {
    const { SUPABASE_SERVICE_ROLE_KEY: _omit, ...rest } = base;
    try {
      parseEnv({ ...rest, GUEST_SESSION_SECRET: "too-short-secret-value" });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(EnvValidationError);
      const message = (err as Error).message;
      expect(message).toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(message).toContain("GUEST_SESSION_SECRET");
      expect(message).not.toContain("too-short-secret-value");
    }
  });

  it("refuses the mock AI provider and dev job server in production", () => {
    expect(() =>
      parseEnv({ ...base, APP_ENV: "production", IMAGE_VALIDATION_PROVIDER: "mock", INNGEST_DEV: "1" }),
    ).toThrow(/IMAGE_VALIDATION_PROVIDER[\s\S]*INNGEST_DEV|INNGEST_DEV[\s\S]*IMAGE_VALIDATION_PROVIDER/);
  });

  it("refuses mock face provider when face search is enabled in production", () => {
    expect(() =>
      parseEnv({
        ...base,
        APP_ENV: "production",
        IMAGE_VALIDATION_PROVIDER: "openai",
        OPENAI_API_KEY: "test-key",
        OPENAI_VISION_MODEL: "test-model",
        INNGEST_DEV: "0",
        INNGEST_SIGNING_KEY: "signkey",
        FEATURE_FACE_SEARCH_ENABLED: "true",
      }),
    ).toThrow(/FACE_PROVIDER/);
  });

  it("requires an Inngest signing key outside local development", () => {
    expect(() => parseEnv({ ...base, APP_ENV: "staging", INNGEST_DEV: "0" })).toThrow(/INNGEST_SIGNING_KEY/);
  });

  it("requires OpenAI credentials and a model when the OpenAI provider is selected", () => {
    expect(() => parseEnv({ ...base, IMAGE_VALIDATION_PROVIDER: "openai" })).toThrow(/OPENAI_API_KEY/);
    const env = parseEnv({
      ...base,
      IMAGE_VALIDATION_PROVIDER: "openai",
      OPENAI_API_KEY: "test-key",
      OPENAI_VISION_MODEL: "test-model",
    });
    expect(env.OPENAI_MODERATION_MODEL).toBe("omni-moderation-latest");
    expect(env.AI_MAX_IMAGE_EDGE_PX).toBe(1024);
  });

  it("requires distinct reward and guest secrets in production", () => {
    expect(() =>
      parseEnv({
        ...base,
        APP_ENV: "production",
        IMAGE_VALIDATION_PROVIDER: "openai",
        OPENAI_API_KEY: "test-key",
        OPENAI_VISION_MODEL: "test-model",
        INNGEST_DEV: "0",
        INNGEST_SIGNING_KEY: "signkey",
        REWARD_CODE_SECRET: "x".repeat(40),
      }),
    ).toThrow(/REWARD_CODE_SECRET/);
  });

  it("requires the service URL, secret and model version for the remote face provider", () => {
    const remote = { ...base, FEATURE_FACE_SEARCH_ENABLED: "true", FACE_PROVIDER: "remote" };
    expect(() => parseEnv(remote)).toThrow(/FACE_PROVIDER/);
    expect(() => parseEnv({ ...remote, FACE_SERVICE_SECRET: "short" })).toThrow(/FACE_SERVICE_SECRET/);
    const env = parseEnv({
      ...remote,
      FACE_SERVICE_URL: "https://example.test/api/face",
      FACE_SERVICE_SECRET: "s".repeat(40),
      FACE_MODEL_VERSION: "yunet-2023mar+sface-2021dec",
    });
    expect(env.FACE_PROVIDER).toBe("remote");
  });

  it("treats empty values as unset", () => {
    const env = parseEnv({ ...base, OPENAI_VISION_MODEL: "", OPENAI_API_KEY: "  " });
    expect(env.OPENAI_VISION_MODEL).toBeUndefined();
    expect(env.OPENAI_API_KEY).toBeUndefined();
  });
});
