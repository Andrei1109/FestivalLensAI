import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { resolve } from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { getEnv } from "@/shared/config/env";
import { errors } from "@/shared/errors/app-error";

const output = z.object({
  count: z.number().int().nonnegative(),
  vectors: z.array(z.array(z.number()).length(128)).max(200),
});

export function faceModel() {
  const env = getEnv();
  return { provider: env.FACE_PROVIDER, version: env.FACE_MODEL_VERSION ?? "synthetic-v1" };
}

/** Same YuNet/SFace code as the local script, served by the Vercel Python function api/face.py. */
async function remoteEmbeddings(image: Buffer, url: string | undefined, secret: string | undefined) {
  if (!url || !secret) throw errors.dependencyUnavailable("Face service is not configured.");
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "image/jpeg", "x-face-secret": secret },
      body: new Uint8Array(image),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`Face service HTTP ${response.status}`);
    return output.parse(await response.json());
  } catch {
    throw errors.dependencyUnavailable("Face processing failed.");
  }
}

export async function embeddings(bytes: Uint8Array, source: "selfie" | "display" = "selfie") {
  const env = getEnv();
  // DISPLAY is already oriented, stripped of metadata and bounded to 2048px.
  // Preserve small faces without another lossy encode. Keep mock hashes comparable.
  const image =
    source === "display" && env.FACE_PROVIDER !== "mock" && bytes.byteLength <= 4_000_000
      ? Buffer.from(bytes)
      : await sharp(bytes, { limitInputPixels: env.IMAGE_MAX_PIXELS })
          .rotate()
          .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
          .jpeg()
          .toBuffer();
  if (env.FACE_PROVIDER === "mock") {
    const digest = createHash("sha512").update(image).digest();
    const vector = Array.from({ length: 128 }, (_, i) => {
      const value = digest[Math.floor(i / 2)] ?? 0;
      return (i % 2 === 0 ? value & 15 : value >> 4) - 7.5;
    });
    return { count: 1, vectors: [vector] };
  }
  if (env.FACE_PROVIDER === "remote")
    return remoteEmbeddings(image, env.FACE_SERVICE_URL, env.FACE_SERVICE_SECRET);
  const { FACE_YUNET_MODEL: detector, FACE_SFACE_MODEL: recognizer } = env;
  if (!detector || !recognizer) throw errors.dependencyUnavailable("Face models are unavailable.");
  return new Promise<z.infer<typeof output>>((resolveOutput, reject) => {
    const child = execFile(
      env.FACE_PYTHON,
      [resolve("scripts/face-embeddings.py"), detector, recognizer],
      {
        timeout: 30_000,
        maxBuffer: 512_000,
        env: { PATH: process.env.PATH, NODE_ENV: process.env.NODE_ENV },
      },
      (error, stdout) => {
        try {
          if (error) throw new Error("Face process failed");
          resolveOutput(output.parse(JSON.parse(stdout)));
        } catch {
          reject(errors.dependencyUnavailable("Face processing failed."));
        }
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(image);
  });
}
