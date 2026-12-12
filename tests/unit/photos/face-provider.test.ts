import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { embeddings } from "@/modules/face-recognition/provider";
import { resetEnvCacheForTests } from "@/shared/config/env";

afterEach(() => {
  vi.unstubAllGlobals();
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

describe("remote face provider", () => {
  const env = {
    APP_ENV: "staging",
    APP_BASE_URL: "https://example.test",
    PUBLIC_FRONTEND_URL: "https://example.test",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "service",
    GUEST_SESSION_SECRET: "x".repeat(40),
    REWARD_CODE_SECRET: "r".repeat(40),
    INNGEST_DEV: "1",
    FEATURE_FACE_SEARCH_ENABLED: "true",
    FACE_PROVIDER: "remote",
    FACE_SERVICE_URL: "https://faces.example.test/api/face",
    FACE_SERVICE_SECRET: "s".repeat(40),
    FACE_MODEL_VERSION: "yunet-2023mar+sface-2021dec",
  };
  const jpeg = () =>
    sharp({ create: { width: 32, height: 32, channels: 3, background: "green" } })
      .jpeg()
      .toBuffer();
  const configure = () => {
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    resetEnvCacheForTests();
  };

  it("posts the normalized JPEG with the shared secret and validates the response", async () => {
    configure();
    const vector = Array.from({ length: 128 }, (_, i) => i / 128);
    const fetchMock = vi.fn(() => Promise.resolve(Response.json({ count: 1, vectors: [vector] })));
    vi.stubGlobal("fetch", fetchMock);
    const result = await embeddings(await jpeg());
    expect(result).toEqual({ count: 1, vectors: [vector] });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(env.FACE_SERVICE_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({
      "content-type": "image/jpeg",
      "x-face-secret": env.FACE_SERVICE_SECRET,
    });
    vi.unstubAllGlobals();
  });

  it("preserves the DISPLAY JPEG for crowd indexing and still normalizes selfies", async () => {
    configure();
    const photo = await sharp({
      create: { width: 2048, height: 1024, channels: 3, background: "green" },
    })
      .jpeg()
      .toBuffer();
    const sent: Buffer[] = [];
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      sent.push(Buffer.from(init.body as Uint8Array));
      return Promise.resolve(Response.json({ count: 0, vectors: [] }));
    });
    await embeddings(photo, "display");
    await embeddings(photo);
    expect(sent[0]).toEqual(photo);
    expect((await sharp(sent[1]).metadata()).width).toBe(1600);
  });

  it("fails closed on HTTP errors and malformed vectors", async () => {
    configure();
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(new Response("{}", { status: 500 }))),
    );
    await expect(embeddings(await jpeg())).rejects.toMatchObject({ code: "DEPENDENCY_UNAVAILABLE" });
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.resolve(Response.json({ count: 1, vectors: [[1, 2]] }))),
    );
    await expect(embeddings(await jpeg())).rejects.toMatchObject({ code: "DEPENDENCY_UNAVAILABLE" });
    vi.unstubAllGlobals();
  });
});
