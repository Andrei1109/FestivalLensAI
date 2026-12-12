/**
 * PHOTO-02..12 end-to-end on the local stack: signed direct uploads to Supabase Storage,
 * completion, processing (jobs run in-process), decisions and status. Mock AI.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as festivals from "@/app/api/v1/festivals/route";
import * as publish from "@/app/api/v1/festivals/[festivalId]/publish/route";
import * as zones from "@/app/api/v1/festivals/[festivalId]/zones/route";
import * as guestSessions from "@/app/api/v1/festivals/[festivalId]/guest-sessions/route";
import * as uploads from "@/app/api/v1/festivals/[festivalId]/photos/uploads/route";
import * as complete from "@/app/api/v1/festivals/[festivalId]/photos/uploads/[uploadId]/complete/route";
import * as photoStatus from "@/app/api/v1/festivals/[festivalId]/photos/[photoId]/status/route";
import { overrideServices, storage } from "@/infrastructure/services";
import { derivativeRef, processPhoto } from "@/modules/photos/processing.service";
import { SharpExifMetadataService } from "@/modules/photos/metadata.service";
import { InMemoryJobService } from "@/shared/contracts/testing/in-memory-jobs";
import {
  MockImageValidationService,
  type MockDecision,
} from "@/shared/contracts/testing/mock-image-validation";
import { logger } from "@/shared/logging/logger";
import { SEED } from "@tests/fixtures/seed-ids";
import { syntheticJpeg } from "@tests/fixtures/exif-builder";
import { accessToken, adminClient, call } from "./helpers/api";

const jobs = new InMemoryJobService();
const aiDecisions = new Map<string, MockDecision>();
const ai = new MockImageValidationService((input) => {
  const photoId = input.imageRef.key.split("/")[3] ?? "";
  return aiDecisions.get(photoId) ?? "approve";
});

const now = Date.now();
const exifTime = (offsetMs: number) => {
  // Festival timezone is UTC, so EXIF local time == UTC wall clock.
  const d = new Date(now + offsetMs);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${String(d.getUTCFullYear())}:${p(d.getUTCMonth() + 1)}:${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
};
const inside = { latitude: 44.4268, longitude: 26.1025 };

let festivalId: string;
let guest: string;
let otherGuest: string;

async function newGuest() {
  const res = await call<{ token: string }>(guestSessions.POST, "POST", "/x", { params: { festivalId } });
  return res.body.token;
}

async function putObject(upload: { url: string; headers: Record<string, string> }, body: Uint8Array) {
  const res = await fetch(upload.url, { method: "PUT", headers: upload.headers, body: Buffer.from(body) });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
}

type InitItem = {
  photoId: string;
  status: string;
  upload: { url: string; headers: Record<string, string> } | null;
};

beforeAll(async () => {
  overrideServices({ jobs, imageValidation: ai });
  const [admin, organizer] = await Promise.all([
    accessToken(SEED.emails.superadmin),
    accessToken(SEED.emails.organizerA),
  ]);
  const created = await call<{ id: string }>(festivals.POST, "POST", "/festivals", {
    token: admin,
    body: {
      name: "Pipeline Fest",
      slug: `it-pipeline-${now.toString(36)}`,
      timezone: "UTC",
      startsAt: new Date(now - 24 * 3600_000).toISOString(),
      endsAt: new Date(now + 24 * 3600_000).toISOString(),
      organizerUserId: SEED.users.organizerA,
    },
  });
  festivalId = created.body.id;
  await call(zones.POST, "POST", "/x", {
    params: { festivalId },
    token: organizer,
    body: {
      kind: "FESTIVAL_BOUNDARY",
      name: "Site",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [26.0, 44.3],
            [26.2, 44.3],
            [26.2, 44.5],
            [26.0, 44.5],
            [26.0, 44.3],
          ],
        ],
      },
    },
  });
  expect((await call(publish.POST, "POST", "/x", { params: { festivalId }, token: organizer })).status).toBe(
    200,
  );
  guest = await newGuest();
  otherGuest = await newGuest();
});

afterAll(() => {
  overrideServices({});
});

async function runQueuedJobs() {
  const results = [];
  for (const job of jobs.jobs.values()) {
    if (job.type !== "photo.process" || job.cancelled) continue;
    jobs.jobs.delete(job.jobId);
    results.push(
      await processPhoto(String(job.payload.photoId), {
        attempt: 4,
        maxAttempts: 5,
        correlationId: "it",
        log: logger,
      }),
    );
  }
  return results;
}

describe("photo upload pipeline", () => {
  it("rejects uploads without terms or a participant, and validates sizes", async () => {
    const p = { festivalId };
    const file = { contentType: "image/jpeg", sizeBytes: 1000 };
    const headers = { "idempotency-key": "it-terms-0001" };
    const noAuth = await call(uploads.POST, "POST", "/x", { params: p, headers, body: { files: [file] } });
    expect(noAuth.status).toBe(401);
    const noTerms = await call(uploads.POST, "POST", "/x", {
      params: p,
      guest,
      headers,
      body: { files: [file] },
    });
    expect(noTerms.status).toBe(422);
    const huge = await call<{ code: string }>(uploads.POST, "POST", "/x", {
      params: p,
      guest,
      headers,
      body: { files: [{ ...file, sizeBytes: 999_000_000 }], termsAccepted: true, termsVersion: "2026-12" },
    });
    expect(huge.body.code).toBe("PAYLOAD_TOO_LARGE");
    const noKey = await call(uploads.POST, "POST", "/x", {
      params: p,
      guest,
      body: { files: [file], termsAccepted: true, termsVersion: "2026-12" },
    });
    expect(noKey.status).toBe(422);
  });

  it("uploads, verifies, processes and decides every photo", async () => {
    const approved = await syntheticJpeg({
      seed: 1,
      exif: { gps: inside, dateTimeOriginal: exifTime(-3600_000) },
    });
    const outside = await syntheticJpeg({
      seed: 2,
      exif: { gps: { latitude: 47.15, longitude: 27.58 }, dateTimeOriginal: exifTime(-3600_000) },
    });
    const noExif = await syntheticJpeg({ seed: 3 });
    const tooOld = await syntheticJpeg({
      seed: 4,
      exif: { gps: inside, dateTimeOriginal: exifTime(-5 * 24 * 3600_000) },
    });
    const aiReview = await syntheticJpeg({
      seed: 5,
      exif: { gps: inside, dateTimeOriginal: exifTime(-1800_000) },
    });
    const aiDown = await syntheticJpeg({
      seed: 6,
      exif: { gps: inside, dateTimeOriginal: exifTime(-1800_000) },
    });
    const fake = new TextEncoder().encode("this is not an image at all, just text pretending to be a jpeg");
    const bodies = [approved, outside, noExif, tooOld, aiReview, aiDown, fake, approved];

    const body = {
      files: bodies.map((b) => ({ contentType: "image/jpeg", sizeBytes: b.byteLength })),
      termsAccepted: true,
      termsVersion: "2026-12",
    };
    const headers = { "idempotency-key": `it-batch-${now.toString(36)}` };
    const init = await call<{ uploadId: string; items: InitItem[] }>(uploads.POST, "POST", "/x", {
      params: { festivalId },
      guest,
      headers,
      body,
    });
    expect(init.status).toBe(201);
    expect(init.body.items).toHaveLength(bodies.length);

    // Same key + same body → same session; same key + different body → 409.
    const replay = await call<{ uploadId: string }>(uploads.POST, "POST", "/x", {
      params: { festivalId },
      guest,
      headers,
      body,
    });
    expect(replay.status).toBe(200);
    expect(replay.body.uploadId).toBe(init.body.uploadId);
    const conflict = await call(uploads.POST, "POST", "/x", {
      params: { festivalId },
      guest,
      headers,
      body: { ...body, files: body.files.slice(1) },
    });
    expect(conflict.status).toBe(409);

    const ids = init.body.items.map((i) => i.photoId);
    aiDecisions.set(ids[4] ?? "", "review");
    aiDecisions.set(ids[5] ?? "", "timeout");
    // Upload all but the duplicate first, so the twin of photo 0 is unambiguous.
    for (const [i, item] of init.body.items.entries()) {
      if (!item.upload) throw new Error("missing upload URL");
      await putObject(item.upload, bodies[i] ?? new Uint8Array());
    }

    const done = await call<{ items: { photoId: string; status: string }[] }>(complete.POST, "POST", "/x", {
      params: { festivalId, uploadId: init.body.uploadId },
      guest,
    });
    expect(done.status).toBe(202);
    expect(done.body.items.every((i) => i.status === "QUEUED")).toBe(true);
    expect([...jobs.jobs.values()].filter((j) => j.type === "photo.process")).toHaveLength(bodies.length);

    // Process the original before its duplicate.
    const first = [...jobs.jobs.values()].find((j) => j.payload.photoId === ids[0]);
    if (!first) throw new Error("job missing");
    jobs.jobs.delete(first.jobId);
    await processPhoto(ids[0] ?? "", { attempt: 0, maxAttempts: 5, correlationId: "it", log: logger });
    await runQueuedJobs();

    const status = async (photoId: string) =>
      (
        await call<{ processingStatus: string; moderationStatus: string; reasonCodes: string[] }>(
          photoStatus.GET,
          "GET",
          "/x",
          { params: { festivalId, photoId }, guest },
        )
      ).body;

    expect(await status(ids[0] ?? "")).toMatchObject({
      processingStatus: "COMPLETED",
      moderationStatus: "APPROVED",
      reasonCodes: [],
    });
    for (const id of ids.slice(1, 4)) {
      expect(await status(id)).toMatchObject({ moderationStatus: "APPROVED", reasonCodes: [] });
    }
    expect(ai.calls.every((c) => c.visualRules?.length === 0)).toBe(true);
    expect(await status(ids[4] ?? "")).toMatchObject({ moderationStatus: "PENDING_REVIEW" });
    expect((await status(ids[5] ?? "")).reasonCodes).toEqual([
      "AI_PROVIDER_UNAVAILABLE",
      "MANUAL_REVIEW_REQUIRED",
    ]);
    expect(await status(ids[6] ?? "")).toMatchObject({
      moderationStatus: "REJECTED",
      reasonCodes: ["INVALID_FILE"],
    });
    expect(await status(ids[7] ?? "")).toMatchObject({
      moderationStatus: "REJECTED",
      reasonCodes: ["DUPLICATE_IMAGE"],
    });

    // AI is never called for photos already rejected by cheap checks.
    const aiPhotoIds = new Set(ai.calls.map((c) => c.imageRef.key.split("/")[3]));
    expect(aiPhotoIds.has(ids[1])).toBe(true);
    expect(aiPhotoIds.has(ids[6])).toBe(false);
    expect(ai.calls.every((c) => c.imageRef.area === "festival-photos-derived")).toBe(true);

    // Derivatives exist and carry no EXIF/GPS.
    const preview = await storage().readObject(derivativeRef(festivalId, ids[0] ?? "", "PREVIEW"));
    const meta = await new SharpExifMetadataService().extractMetadata(preview);
    expect(meta.gps).toBeNull();
    expect(meta.captureTime.kind).toBe("missing");
    const { data: assets } = await adminClient()
      .from("photo_assets")
      .select("kind")
      .eq("photo_id", ids[0] ?? "");
    expect(assets?.map((a) => a.kind).sort()).toEqual(["DISPLAY", "PREVIEW", "THUMBNAIL"]);

    // Re-running a completed job is a no-op; completing again is idempotent.
    expect(
      await processPhoto(ids[0] ?? "", { attempt: 0, maxAttempts: 5, correlationId: "it", log: logger }),
    ).toEqual({
      status: "skipped",
      reason: "COMPLETED",
    });
    const again = await call(complete.POST, "POST", "/x", {
      params: { festivalId, uploadId: init.body.uploadId },
      guest,
    });
    expect(again.status).toBe(202);

    // Another guest cannot see the photo.
    const foreign = await call(photoStatus.GET, "GET", "/x", {
      params: { festivalId, photoId: ids[0] ?? "" },
      guest: otherGuest,
    });
    expect(foreign.status).toBe(404);
  });

  it("accepts a 49-file organizer batch without EXIF and runs only safety moderation", async () => {
    const token = await accessToken(SEED.emails.organizerA);
    const files = await Promise.all(
      Array.from({ length: 49 }, (_, index) => syntheticJpeg({ seed: 200 + index, width: 128, height: 96 })),
    );
    const init = await call<{ uploadId: string; items: InitItem[] }>(uploads.POST, "POST", "/x", {
      params: { festivalId },
      token,
      headers: { "idempotency-key": `batch49-${now.toString(36)}` },
      body: {
        files: files.map((file) => ({ contentType: "image/jpeg", sizeBytes: file.length })),
        termsAccepted: true,
        termsVersion: "2026-12",
      },
    });
    expect(init.status).toBe(201);
    expect(init.body.items).toHaveLength(49);
    for (const [index, item] of init.body.items.entries()) {
      const file = files[index];
      if (!file || !item.upload) throw new Error("Missing file or upload");
      await putObject(item.upload, file);
    }
    const before = ai.calls.length;
    expect(
      (
        await call(complete.POST, "POST", "/x", {
          params: { festivalId, uploadId: init.body.uploadId },
          token,
        })
      ).status,
    ).toBe(202);
    const results = await runQueuedJobs();
    expect(results).toHaveLength(49);
    for (const result of results)
      expect(result).toMatchObject({ status: "completed", moderationStatus: "APPROVED" });
    expect(ai.calls.slice(before)).toHaveLength(49);
    expect(ai.calls.slice(before).every((c) => c.visualRules?.length === 0)).toBe(true);
    const stored = await adminClient()
      .from("photos")
      .select("gps,captured_at")
      .eq("upload_session_id", init.body.uploadId);
    expect(stored.data).toHaveLength(49);
    expect(stored.data?.every((photo) => photo.gps === null && photo.captured_at === null)).toBe(true);
  }, 90000);

  it("marks photos whose upload never arrived", async () => {
    const init = await call<{ uploadId: string; items: InitItem[] }>(uploads.POST, "POST", "/x", {
      params: { festivalId },
      guest: otherGuest,
      headers: { "idempotency-key": `it-missing-${now.toString(36)}` },
      body: {
        files: [{ contentType: "image/png", sizeBytes: 1234 }],
        termsAccepted: true,
        termsVersion: "2026-12",
      },
    });
    expect(init.status).toBe(201);
    const done = await call<{ items: { status: string }[] }>(complete.POST, "POST", "/x", {
      params: { festivalId, uploadId: init.body.uploadId },
      guest: otherGuest,
    });
    expect(done.body.items[0]?.status).toBe("UPLOAD_MISSING");
    // The upload session belongs to its owner only.
    const foreign = await call(complete.POST, "POST", "/x", {
      params: { festivalId, uploadId: init.body.uploadId },
      guest,
    });
    expect(foreign.status).toBe(404);
  });
});
