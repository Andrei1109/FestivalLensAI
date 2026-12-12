/**
 * Generates the images used by the Postman end-to-end collection into postman/images/ (git-ignored).
 *
 *   pnpm postman:images                        # synthetic images
 *   pnpm postman:images --photo my-scene.jpg   # use YOUR image for the festival photo and challenge photo
 *   pnpm postman:images --photo a.jpg --challenge b.jpg --logo logo.png
 *   pnpm postman:images --face-with a.jpg --face-without b.jpg --selfie s.jpg   # face search folder
 *
 * Every output is re-encoded (all original metadata removed) and then stamped with synthetic EXIF:
 * GPS inside the zones the collection creates and DateTimeOriginal = now (UTC, with offset).
 * Run it shortly before the collection, because the capture time must fall within the challenge window.
 * Use only images you are allowed to use; avoid identifiable people (no real biometric data).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import sharp from "sharp";
import { injectExif, syntheticJpeg, type SyntheticExif } from "../tests/fixtures/exif-builder";

// Must match the geometry in scripts/postman-collection.ts.
export const POINTS = {
  stage: { latitude: 44.41, longitude: 26.09 }, // inside the boundary and the main stage zone
  booth: { latitude: 44.4225, longitude: 26.1025 }, // inside the brand booth zone
  outside: { latitude: 44.5, longitude: 26.3 }, // outside the festival
};

const { values } = parseArgs({
  options: {
    photo: { type: "string" },
    challenge: { type: "string" },
    logo: { type: "string" },
    // Face search: a festival photo WITH the searched person, one with someone else, and that person's selfie.
    "face-with": { type: "string" },
    "face-without": { type: "string" },
    selfie: { type: "string" },
    out: { type: "string", default: "postman/images" },
  },
});

const p2 = (n: number) => String(n).padStart(2, "0");
function exifNow(minutesAgo: number): Pick<SyntheticExif, "dateTimeOriginal" | "offsetTimeOriginal"> {
  const d = new Date(Date.now() - minutesAgo * 60_000);
  return {
    dateTimeOriginal: `${String(d.getUTCFullYear())}:${p2(d.getUTCMonth() + 1)}:${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`,
    offsetTimeOriginal: "+00:00",
  };
}

async function base(path: string | undefined, seed: number): Promise<Uint8Array> {
  if (!path) return syntheticJpeg({ width: 1280, height: 960, seed });
  // Re-encode: drops the original EXIF (and its real GPS) completely.
  const out = await sharp(readFileSync(resolve(path)))
    .rotate()
    .resize({ width: 2048, height: 2048, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
  return new Uint8Array(out);
}

async function main() {
  const dir = resolve(values.out);
  mkdirSync(dir, { recursive: true });
  const photo = await base(values.photo, 11);
  const challenge = values.challenge ? await base(values.challenge, 12) : photo;
  const files: Record<string, Uint8Array> = {
    "festival-photo.jpg": injectExif(photo, { gps: POINTS.stage, ...exifNow(5) }),
    // A different byte stream from festival-photo.jpg (distinct EXIF) so duplicate detection does not trigger.
    "challenge-photo.jpg": injectExif(challenge, { gps: POINTS.booth, ...exifNow(3) }),
    "outside-photo.jpg": injectExif(await base(undefined, 13), { gps: POINTS.outside, ...exifNow(4) }),
    "no-metadata-photo.jpg": await base(undefined, 14),
    "logo.jpg": await base(values.logo, 15),
  };
  const faceWith = values["face-with"];
  const faceWithout = values["face-without"];
  if (faceWith && faceWithout && values.selfie) {
    files["face-with-photo.jpg"] = injectExif(await base(faceWith, 16), { gps: POINTS.stage, ...exifNow(6) });
    files["face-without-photo.jpg"] = injectExif(await base(faceWithout, 17), {
      gps: POINTS.stage,
      ...exifNow(7),
    });
    // The selfie needs no capture metadata; it is only re-encoded.
    files["selfie.jpg"] = await base(values.selfie, 18);
  } else if (faceWith || faceWithout || values.selfie) {
    throw new Error("Face search images need all three: --face-with, --face-without and --selfie.");
  }
  for (const [name, bytes] of Object.entries(files)) writeFileSync(join(dir, name), bytes);
  process.stdout.write(`Wrote ${String(Object.keys(files).length)} images to ${dir}\n`);
}

void main();
