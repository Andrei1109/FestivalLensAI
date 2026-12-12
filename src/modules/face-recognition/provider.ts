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

export async function embeddings(bytes: Uint8Array) {
  const env = getEnv();
  const image = await sharp(bytes, { limitInputPixels: env.IMAGE_MAX_PIXELS })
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
