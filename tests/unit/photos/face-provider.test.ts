import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { embeddings } from "@/modules/face-recognition/provider";
import { resetEnvCacheForTests } from "@/shared/config/env";

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCacheForTests();
});

describe("synthetic face provider", () => {
  it("uses normalized pixels rather than treating all selfies as the same person", async () => {
    const image = (background: string) =>
      sharp({ create: { width: 64, height: 64, channels: 3, background } })
        .jpeg()
        .toBuffer();
    for (const [key, value] of Object.entries({
      APP_ENV: "local",
      APP_BASE_URL: "http://localhost:3000",
      PUBLIC_FRONTEND_URL: "http://localhost:3001",
      SUPABASE_URL: "http://127.0.0.1:54321",
      SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      GUEST_SESSION_SECRET: "x".repeat(40),
      REWARD_CODE_SECRET: "r".repeat(40),
      FACE_PROVIDER: "mock",
    }))
      vi.stubEnv(key, value);
    resetEnvCacheForTests();
    const first = await image("red");
    const same = await embeddings(first);
    const repeat = await embeddings(first);
    const other = await embeddings(await image("blue"));
    expect(same.vectors).toEqual(repeat.vectors);
    expect(same.vectors).not.toEqual(other.vectors);
    expect(same.vectors[0]).toHaveLength(128);
  });
});
