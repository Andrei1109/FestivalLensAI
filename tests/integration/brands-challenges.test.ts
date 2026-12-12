/**
 * Developer 2 end-to-end on the local stack: brands, invitations, assets, challenges with rule
 * versions, fan submissions (signed uploads + in-process jobs + mock AI), manual review,
 * rewards (allocation, stock, redemption), sponsor gallery, analytics and CSV export.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as festivals from "@/app/api/v1/festivals/route";
import * as publish from "@/app/api/v1/festivals/[festivalId]/publish/route";
import * as zones from "@/app/api/v1/festivals/[festivalId]/zones/route";
import * as festivalBrands from "@/app/api/v1/festivals/[festivalId]/brands/route";
import * as festivalChallenges from "@/app/api/v1/festivals/[festivalId]/challenges/route";
import * as acceptInvitation from "@/app/api/v1/invitations/accept/route";
import * as register from "@/app/api/v1/auth/register/route";
import * as myBrands from "@/app/api/v1/brands/me/route";
import * as brand from "@/app/api/v1/brands/[brandId]/route";
import * as brandInvitations from "@/app/api/v1/brands/[brandId]/invitations/route";
import * as brandAssets from "@/app/api/v1/brands/[brandId]/assets/route";
import * as completeAsset from "@/app/api/v1/brands/[brandId]/assets/[assetId]/complete/route";
import * as brandChallenges from "@/app/api/v1/brands/[brandId]/challenges/route";
import * as analytics from "@/app/api/v1/brands/[brandId]/analytics/route";
import * as exportsRoute from "@/app/api/v1/brands/[brandId]/exports/route";
import * as exportRoute from "@/app/api/v1/brands/[brandId]/exports/[exportId]/route";
import * as redeem from "@/app/api/v1/brands/[brandId]/rewards/redeem/route";
import * as challenge from "@/app/api/v1/challenges/[challengeId]/route";
import * as rules from "@/app/api/v1/challenges/[challengeId]/rules/route";
import * as status from "@/app/api/v1/challenges/[challengeId]/status/route";
import * as reward from "@/app/api/v1/challenges/[challengeId]/reward/route";
import * as sponsorPhotos from "@/app/api/v1/challenges/[challengeId]/sponsor-photos/route";
import * as daily from "@/app/api/v1/challenges/[challengeId]/stats/daily/route";
import * as publicChallenges from "@/app/api/v1/public/festivals/[slug]/challenges/route";
import * as submit from "@/app/api/v1/challenges/[challengeId]/submissions/route";
import * as completeSubmission from "@/app/api/v1/submissions/[submissionId]/complete/route";
import * as submission from "@/app/api/v1/submissions/[submissionId]/route";
import * as sponsorAccess from "@/app/api/v1/submissions/[submissionId]/sponsor-access/route";
import * as myRewards from "@/app/api/v1/me/rewards/route";
import * as reviewQueue from "@/app/api/v1/organizer/festivals/[festivalId]/submissions/route";
import * as review from "@/app/api/v1/organizer/festivals/[festivalId]/submissions/[submissionId]/review/route";
import { overrideServices } from "@/infrastructure/services";
import { buildExport } from "@/modules/brand-analytics/analytics.service";
import { processSubmission } from "@/modules/challenges/processing.service";
import { InMemoryJobService } from "@/shared/contracts/testing/in-memory-jobs";
import {
  MockImageValidationService,
  type MockDecision,
} from "@/shared/contracts/testing/mock-image-validation";
import type { ImageValidationInput } from "@/shared/contracts/image-validation";
import { logger } from "@/shared/logging/logger";
import { SEED } from "@tests/fixtures/seed-ids";
import { syntheticJpeg } from "@tests/fixtures/exif-builder";
import { adminClient, accessToken, call, uniqueEmail } from "./helpers/api";

const jobs = new InMemoryJobService();
const aiDecisions = new Map<string, MockDecision>();
const aiCalls: ImageValidationInput[] = [];
const ai = new MockImageValidationService((input) => {
  aiCalls.push(input);
  const submissionId = input.imageRef.key.split("/")[5] ?? "";
  return aiDecisions.get(submissionId) ?? "approve";
});

const now = Date.now();
const run = now.toString(36);
const p2 = (n: number) => String(n).padStart(2, "0");
const exifNow = () => {
  const d = new Date(now - 5 * 60_000);
  return `${String(d.getUTCFullYear())}:${p2(d.getUTCMonth() + 1)}:${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}`;
};
const atBooth = { latitude: 44.41, longitude: 26.11 };
const reading = () => ({ ...atBooth, observedAt: new Date().toISOString(), accuracyMeters: 8 });
const elsewhere = { latitude: 44.48, longitude: 26.18 };
const square = (x0: number, y0: number, x1: number, y1: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ],
  ],
});

type Upload = { url: string; headers: Record<string, string> };
async function put(upload: Upload, body: Uint8Array) {
  const res = await fetch(upload.url, { method: "PUT", headers: upload.headers, body: Buffer.from(body) });
  expect(res.status, await res.clone().text()).toBeLessThan(300);
}

let organizer: string;
let organizerB: string;
let brandUser: string;
let fan: string;
let fan2: string;
let fan3: string;
let festivalId: string;
let festivalSlug: string;
let boothZoneId: string;
let brandId: string;
let logoAssetId: string;
let challengeId: string;

async function runJobs() {
  const out = [];
  for (const job of jobs.jobs.values()) {
    if (job.cancelled) continue;
    jobs.jobs.delete(job.jobId);
    if (job.type === "challenge.process_submission") {
      out.push(
        await processSubmission(String(job.payload.submissionId), {
          attempt: 4,
          maxAttempts: 5,
          correlationId: "it",
          log: logger,
        }),
      );
    } else if (job.type === "brand.export") {
      out.push(await buildExport(String(job.payload.exportId)));
    }
  }
  return out;
}

async function newFan() {
  const res = await call<{ accessToken: string }>(register.POST, "POST", "/auth/register", {
    body: { email: uniqueEmail("fan"), password: "Synthetic-Passw0rd!", displayName: `Fan ${run}` },
  });
  expect(res.status).toBe(201);
  return res.body.accessToken;
}

/** Creates, uploads and completes a submission; returns its id after processing. */
async function participate(
  token: string,
  imagePromise: Promise<Uint8Array>,
  opts: { key: string; consent?: boolean; decision?: MockDecision },
) {
  const image = await imagePromise;
  const created = await call<{ submissionId: string; upload: Upload }>(submit.POST, "POST", "/x", {
    params: { challengeId },
    token,
    headers: { "idempotency-key": opts.key },
    body: {
      contentType: "image/jpeg",
      sizeBytes: image.byteLength,
      termsAccepted: true,
      termsVersion: "2026-12",
      location: reading(),
      sponsorPhotoAccessConsent: opts.consent ?? false,
    },
  });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  if (opts.decision) aiDecisions.set(created.body.submissionId, opts.decision);
  await put(created.body.upload, image);
  const done = await call<{ processingStatus: string }>(completeSubmission.POST, "POST", "/x", {
    params: { submissionId: created.body.submissionId },
    token,
  });
  expect(done.status).toBe(202);
  expect(done.body.processingStatus).toBe("QUEUED");
  await runJobs();
  return created.body.submissionId;
}

const image = (seed: number, gps: { latitude: number; longitude: number }) =>
  syntheticJpeg({ width: 640, height: 480, seed, exif: { gps, dateTimeOriginal: exifNow() } });

beforeAll(async () => {
  overrideServices({ jobs, imageValidation: ai });
  const admin = await accessToken(SEED.emails.superadmin);
  [organizer, organizerB, brandUser, fan] = await Promise.all([
    accessToken(SEED.emails.organizerA),
    accessToken(SEED.emails.organizerB),
    accessToken(SEED.emails.brandA),
    accessToken(SEED.emails.fan),
  ]);
  [fan2, fan3] = await Promise.all([newFan(), newFan()]);
  festivalSlug = `it-brands-${run}`;
  const created = await call<{ id: string }>(festivals.POST, "POST", "/festivals", {
    token: admin,
    body: {
      name: "Brands Fest",
      slug: festivalSlug,
      timezone: "UTC",
      startsAt: new Date(now - 24 * 3600_000).toISOString(),
      endsAt: new Date(now + 24 * 3600_000).toISOString(),
      organizerUserId: SEED.users.organizerA,
    },
  });
  festivalId = created.body.id;
  const p = { festivalId };
  await call(zones.POST, "POST", "/x", {
    params: p,
    token: organizer,
    body: { kind: "FESTIVAL_BOUNDARY", name: "Site", geometry: square(26.0, 44.3, 26.2, 44.5) },
  });
  const booth = await call<{ id: string }>(zones.POST, "POST", "/x", {
    params: p,
    token: organizer,
    body: { kind: "EXTERNAL", name: "Brand booth", geometry: square(26.1, 44.4, 26.12, 44.42) },
  });
  expect(booth.status).toBe(201);
  boothZoneId = booth.body.id;
  expect((await call(publish.POST, "POST", "/x", { params: p, token: organizer })).status).toBe(200);
});

afterAll(() => {
  overrideServices({});
});

describe("brands", () => {
  it("organizer creates a brand; other organizers cannot see it", async () => {
    const res = await call<{ id: string; slug: string }>(festivalBrands.POST, "POST", "/x", {
      params: { festivalId },
      token: organizer,
      body: { name: "Fizzy Drinks", slug: `fizzy-${run}`, websiteUrl: "https://fizzy.example" },
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    brandId = res.body.id;
    const dup = await call(festivalBrands.POST, "POST", "/x", {
      params: { festivalId },
      token: organizer,
      body: { name: "Fizzy Again", slug: `fizzy-${run}` },
    });
    expect(dup.status).toBe(409);
    expect((await call(brand.GET, "GET", "/x", { params: { brandId }, token: organizerB })).status).toBe(404);
    expect((await call(brand.GET, "GET", "/x", { params: { brandId }, token: fan })).status).toBe(404);
  });

  it("invited user becomes OWNER and manages the profile", async () => {
    const inv = await call<{ invitationToken: string }>(brandInvitations.POST, "POST", "/x", {
      params: { brandId },
      token: organizer,
      body: { email: SEED.emails.brandA, brandRole: "OWNER" },
    });
    expect(inv.status).toBe(201);
    const acc = await call(acceptInvitation.POST, "POST", "/x", {
      token: brandUser,
      body: { token: inv.body.invitationToken },
    });
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    const mine = await call<{ items: { id: string; myRole: string }[] }>(myBrands.GET, "GET", "/x", {
      token: brandUser,
    });
    expect(mine.body.items.find((b) => b.id === brandId)?.myRole).toBe("OWNER");
    const upd = await call<{ description: string }>(brand.PATCH, "PATCH", "/x", {
      params: { brandId },
      token: brandUser,
      body: { description: "Synthetic test brand" },
    });
    expect(upd.status).toBe(200);
    expect(upd.body.description).toBe("Synthetic test brand");
  });

  it("assets are verified: a real image becomes READY, garbage is REJECTED", async () => {
    const logo = await syntheticJpeg({ width: 256, height: 256, seed: 7 });
    const init = await call<{ assetId: string; upload: Upload }>(brandAssets.POST, "POST", "/x", {
      params: { brandId },
      token: brandUser,
      body: { kind: "LOGO", label: "Logo", contentType: "image/jpeg", sizeBytes: logo.byteLength },
    });
    expect(init.status).toBe(201);
    await put(init.body.upload, logo);
    const done = await call<{ status: string }>(completeAsset.POST, "POST", "/x", {
      params: { brandId, assetId: init.body.assetId },
      token: brandUser,
    });
    expect(done.body.status).toBe("READY");
    logoAssetId = init.body.assetId;

    const fake = new TextEncoder().encode("definitely not an image");
    const bad = await call<{ assetId: string; upload: Upload }>(brandAssets.POST, "POST", "/x", {
      params: { brandId },
      token: brandUser,
      body: { kind: "PRODUCT_REFERENCE", contentType: "image/jpeg", sizeBytes: fake.byteLength },
    });
    await put(bad.body.upload, fake);
    const rejected = await call<{ status: string }>(completeAsset.POST, "POST", "/x", {
      params: { brandId, assetId: bad.body.assetId },
      token: brandUser,
    });
    expect(rejected.body.status).toBe("REJECTED");
  });
});

describe("challenges", () => {
  const baseRules = () => [
    { id: "person", type: "minimum_people", count: 1, required: true },
    {
      id: "logo",
      type: "required_logo",
      brandName: "Fizzy",
      referenceAssetIds: [logoAssetId],
      required: true,
    },
    { id: "booth", type: "required_zone", zoneIds: [boothZoneId], required: true },
    { id: "time", type: "capture_time_window", required: true },
  ];

  it("validates rules against the template", async () => {
    const bad = await call<{ code: string }>(brandChallenges.POST, "POST", "/x", {
      params: { brandId },
      token: brandUser,
      body: {
        festivalId,
        templateId: "selfie_with_logo",
        title: "Selfie",
        slug: `selfie-bad-${run}`,
        description: "Missing logo rule",
        startsAt: new Date(now - 3600_000).toISOString(),
        endsAt: new Date(now + 20 * 3600_000).toISOString(),
        rules: [{ id: "person", type: "minimum_people", count: 1 }],
      },
    });
    expect(bad.status).toBe(422);
  });

  it("brand manager creates a DRAFT; organizer sees it, outsiders do not", async () => {
    const res = await call<{ id: string; status: string; currentVersion: { version: number } }>(
      brandChallenges.POST,
      "POST",
      "/x",
      {
        params: { brandId },
        token: brandUser,
        body: {
          festivalId,
          templateId: "selfie_with_logo",
          // Formula-looking title: must be neutralised in CSV exports.
          title: "=HYPERLINK selfie",
          slug: `selfie-${run}`,
          description: "Take a selfie with the Fizzy logo at the booth.",
          startsAt: new Date(now - 3600_000).toISOString(),
          endsAt: new Date(now + 20 * 3600_000).toISOString(),
          gpsPolicy: "REQUIRED",
          maxAttemptsPerUser: 3,
          rules: baseRules(),
        },
      },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.status).toBe("DRAFT");
    expect(res.body.currentVersion.version).toBe(1);
    challengeId = res.body.id;
    const orgList = await call<{ items: { id: string }[] }>(festivalChallenges.GET, "GET", "/x", {
      params: { festivalId },
      token: organizer,
    });
    expect(orgList.body.items.map((c) => c.id)).toContain(challengeId);
    expect((await call(challenge.GET, "GET", "/x", { params: { challengeId }, token: fan })).status).toBe(
      404,
    );
    expect(
      (await call(challenge.GET, "GET", "/x", { params: { challengeId }, token: organizerB })).status,
    ).toBe(404);
  });

  it("draft rules are edited in place; published rules get a new immutable version", async () => {
    const draft = await call<{ version: number }>(rules.PUT, "PUT", "/x", {
      params: { challengeId },
      token: brandUser,
      body: { rules: baseRules() },
    });
    expect(draft.body.version).toBe(1);
    const rw = await call<{ totalQuantity: number; remaining: number }>(reward.PUT, "PUT", "/x", {
      params: { challengeId },
      token: brandUser,
      body: { title: "Free drink", totalQuantity: 1, redemptionLocation: "Booth" },
    });
    expect(rw.status, JSON.stringify(rw.body)).toBe(200);
    expect(rw.body.remaining).toBe(1);
    const act = await call<{ status: string }>(status.POST, "POST", "/x", {
      params: { challengeId },
      token: brandUser,
      body: { status: "ACTIVE" },
    });
    expect(act.status, JSON.stringify(act.body)).toBe(200);
    const bad = await call<{ code: string }>(status.POST, "POST", "/x", {
      params: { challengeId },
      token: brandUser,
      body: { status: "DRAFT" },
    });
    expect(bad.status).toBe(409);
    expect(bad.body.code).toBe("INVALID_STATE_TRANSITION");
    const v2 = await call<{ version: number }>(rules.PUT, "PUT", "/x", {
      params: { challengeId },
      token: brandUser,
      body: { rules: baseRules() },
    });
    expect(v2.body.version).toBe(2);
    const slug = await call(challenge.PATCH, "PATCH", "/x", {
      params: { challengeId },
      token: brandUser,
      body: { slug: `renamed-${run}` },
    });
    expect(slug.status).toBe(409);
  });

  it("is listed publicly with reward availability", async () => {
    const res = await call<{
      items: { id: string; reward: { available: boolean } | null; ruleTypes: string[] }[];
    }>(publicChallenges.GET, "GET", "/x", { params: { slug: festivalSlug } });
    const item = res.body.items.find((c) => c.id === challengeId);
    expect(item?.reward?.available).toBe(true);
    expect(item?.ruleTypes).toContain("required_zone");
  });
});

describe("submissions and rewards", () => {
  let winnerSubmission: string;

  it("requires an Idempotency-Key and replays the same submission", async () => {
    const body = {
      location: reading(),
      contentType: "image/jpeg",
      sizeBytes: 1000,
      termsAccepted: true,
      termsVersion: "2026-12",
    };
    const noKey = await call(submit.POST, "POST", "/x", { params: { challengeId }, token: fan, body });
    expect(noKey.status).toBe(422);
    const headers = { "idempotency-key": `replay-${run}` };
    const a = await call<{ submissionId: string }>(submit.POST, "POST", "/x", {
      params: { challengeId },
      token: fan3,
      headers,
      body,
    });
    const b = await call<{ submissionId: string }>(submit.POST, "POST", "/x", {
      params: { challengeId },
      token: fan3,
      headers,
      body,
    });
    expect(a.status).toBe(201);
    expect(b.status).toBe(200);
    expect(b.body.submissionId).toBe(a.body.submissionId);
  });

  it("a valid photo at the booth is approved and wins the reward", async () => {
    winnerSubmission = await participate(fan, image(101, atBooth), { key: `win-${run}`, consent: true });
    const res = await call<{
      validationStatus: string;
      rewardStatus: string;
      rules: { ruleId: string; result: string }[];
    }>(submission.GET, "GET", "/x", { params: { submissionId: winnerSubmission }, token: fan });
    expect(res.body.validationStatus, JSON.stringify(res.body)).toBe("APPROVED");
    expect(res.body.rewardStatus).toBe("ALLOCATED");
    expect(res.body.rules.find((r) => r.ruleId === "booth")?.result).toBe("PASS");
    const lastAi = aiCalls.at(-1);
    expect(lastAi?.purpose).toBe("brand_challenge");
    expect(lastAi?.referenceImages).toHaveLength(1);
    // Other users cannot read it.
    expect(
      (await call(submission.GET, "GET", "/x", { params: { submissionId: winnerSubmission }, token: fan2 }))
        .status,
    ).toBe(404);
  });

  it("outside the zone is rejected without calling the AI", async () => {
    const before = aiCalls.length;
    for (const location of [
      undefined,
      { ...reading(), ...elsewhere },
      { ...reading(), latitude: 43 },
      { ...reading(), accuracyMeters: 120 },
      { ...reading(), observedAt: new Date(0).toISOString() },
    ]) {
      const res = await call(submit.POST, "POST", "/x", {
        params: { challengeId },
        token: fan2,
        headers: { "idempotency-key": `out-${run}` },
        body: {
          contentType: "image/jpeg",
          sizeBytes: 5000,
          termsAccepted: true,
          termsVersion: "2026-12",
          location,
        },
      });
      expect(res.status).toBe(422);
    }
    const rows = await adminClient()
      .from("challenge_submissions")
      .select("id")
      .eq("challenge_id", challengeId)
      .eq("idempotency_key", `out-${run}`);
    expect(rows.data).toEqual([]);
    expect(aiCalls.length).toBe(before);
  });

  it("re-using the same image is rejected as a duplicate", async () => {
    const id = await participate(fan2, image(101, atBooth), { key: `dup-${run}` });
    const res = await call<{ validationStatus: string; reasonCodes: string[] }>(submission.GET, "GET", "/x", {
      params: { submissionId: id },
      token: fan2,
    });
    expect(res.body.validationStatus).toBe("REJECTED");
    expect(res.body.reasonCodes).toContain("DUPLICATE_SUBMISSION");
  });

  it("uncertain AI goes to manual review; approval after stock is gone gives OUT_OF_STOCK", async () => {
    const id = await participate(fan2, image(303, atBooth), { key: `review-${run}`, decision: "review" });
    const queue = await call<{ items: { submissionId: string }[] }>(reviewQueue.GET, "GET", "/x", {
      params: { festivalId },
      token: organizer,
    });
    expect(queue.body.items.map((s) => s.submissionId)).toContain(id);
    expect(
      (await call(reviewQueue.GET, "GET", "/x", { params: { festivalId }, token: brandUser })).status,
    ).toBe(404);
    const decided = await call<{ rewardStatus: string }>(review.POST, "POST", "/x", {
      params: { festivalId, submissionId: id },
      token: organizer,
      body: { decision: "APPROVED", reason: "Logo visible on closer look" },
    });
    expect(decided.status).toBe(200);
    expect(decided.body.rewardStatus).toBe("OUT_OF_STOCK");
  });

  it("the winner sees a code; staff redeem it exactly once", async () => {
    const wallet = await call<{
      items: { code: string | null; status: string; challenge: { id: string } }[];
    }>(myRewards.GET, "GET", "/x", { token: fan });
    const mine = wallet.body.items.find((r) => r.challenge.id === challengeId);
    expect(mine?.status).toBe("ALLOCATED");
    expect(mine?.code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
    const code = mine?.code ?? "";
    const wrong = await call<{ code: string }>(redeem.POST, "POST", "/x", {
      params: { brandId },
      token: brandUser,
      body: { code: "0000-0000-0000-0000" },
    });
    expect(wrong.body.code).toBe("INVALID_REWARD_CODE");
    const ok = await call<{ outcome: string; rewardTitle: string }>(redeem.POST, "POST", "/x", {
      params: { brandId },
      token: brandUser,
      body: { code: code.toLowerCase() },
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.rewardTitle).toBe("Free drink");
    const again = await call<{ code: string }>(redeem.POST, "POST", "/x", {
      params: { brandId },
      token: brandUser,
      body: { code },
    });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("REWARD_ALREADY_REDEEMED");
    // Fans cannot redeem.
    expect(
      (await call(redeem.POST, "POST", "/x", { params: { brandId }, token: fan, body: { code } })).status,
    ).toBe(404);
  });

  it("sponsor gallery shows only consented photos until consent is withdrawn", async () => {
    const before = await call<{ items: { submissionId: string; thumbnailUrl: string | null }[] }>(
      sponsorPhotos.GET,
      "GET",
      "/x",
      { params: { challengeId }, token: brandUser },
    );
    expect(before.body.items.map((i) => i.submissionId)).toEqual([winnerSubmission]);
    expect(before.body.items[0]?.thumbnailUrl).toMatch(/^http/);
    const revoked = await call(sponsorAccess.DELETE, "DELETE", "/x", {
      params: { submissionId: winnerSubmission },
      token: fan,
    });
    expect(revoked.status).toBe(204);
    const after = await call<{ items: unknown[] }>(sponsorPhotos.GET, "GET", "/x", {
      params: { challengeId },
      token: brandUser,
    });
    expect(after.body.items).toHaveLength(0);
  });
});

describe("brand analytics", () => {
  it("aggregates per challenge", async () => {
    const res = await call<{
      challenges: {
        challengeId: string;
        submissions: number;
        approved: number;
        rejected: number;
        rewards: { allocated: number; redeemed: number; remaining: number };
      }[];
    }>(analytics.GET, "GET", "/x", { params: { brandId }, token: brandUser, headers: {} });
    expect(res.status).toBe(200);
    const c = res.body.challenges.find((x) => x.challengeId === challengeId);
    expect(c).toMatchObject({
      approved: 2,
      rejected: 1,
      rewards: { allocated: 1, redeemed: 1, remaining: 0 },
    });
    expect((await call(analytics.GET, "GET", "/x", { params: { brandId }, token: organizerB })).status).toBe(
      404,
    );
    const today = new Date(now).toISOString().slice(0, 10);
    const d = await call<{ days: { submissions: number }[] }>(
      daily.GET,
      "GET",
      `/x?from=${today}&to=${today}`,
      {
        params: { challengeId },
        token: brandUser,
      },
    );
    expect(d.status).toBe(200);
    expect(d.body.days[0]?.submissions).toBe(3);
  });

  it("CSV export is built asynchronously and neutralises formulas", async () => {
    const req = await call<{ exportId: string; status: string }>(exportsRoute.POST, "POST", "/x", {
      params: { brandId },
      token: brandUser,
      body: { kind: "REPORT_CSV", festivalId },
    });
    expect(req.status).toBe(202);
    await runJobs();
    const ready = await call<{ status: string; downloadUrl: string }>(exportRoute.GET, "GET", "/x", {
      params: { brandId, exportId: req.body.exportId },
      token: brandUser,
    });
    expect(ready.body.status).toBe("READY");
    const csv = await (await fetch(ready.body.downloadUrl)).text();
    expect(csv).toContain(`"'=HYPERLINK selfie"`);
    expect(csv).not.toContain(`"=HYPERLINK`);
  });
});

describe("automatic held-product pilot", () => {
  it("awards once, rejects uncertainty and blocks manual overrides", async () => {
    const previous = challengeId;
    const created = await call<{ id: string }>(brandChallenges.POST, "POST", "/x", {
      params: { brandId },
      token: brandUser,
      body: {
        festivalId,
        title: "Hold Fizzy",
        slug: `hold-${run}`,
        description: "Hold product visibly",
        startsAt: new Date(now - 3600_000).toISOString(),
        endsAt: new Date(now + 20 * 3600_000).toISOString(),
        gpsPolicy: "REQUIRED",
        maxAttemptsPerUser: 10,
        maxRewardsPerUser: 2,
        rules: [
          { id: "product", type: "required_product", productName: "Fizzy", referenceAssetIds: [logoAssetId] },
          { id: "held", type: "product_held", productName: "Fizzy" },
          { id: "zone", type: "required_zone", zoneIds: [boothZoneId] },
          { id: "time", type: "capture_time_window" },
        ],
      },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    challengeId = created.body.id;
    try {
      expect(
        (
          await call(reward.PUT, "PUT", "/x", {
            params: { challengeId },
            token: brandUser,
            body: { title: "Pilot prize", totalQuantity: 3, redemptionLocation: "Booth" },
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await call(status.POST, "POST", "/x", {
            params: { challengeId },
            token: brandUser,
            body: { status: "ACTIVE" },
          })
        ).status,
      ).toBe(200);
      const winner = await participate(fan, syntheticJpeg({ seed: 801 }), { key: `held-win-${run}` });
      const current = async (id: string) =>
        (
          await call<{ validationStatus: string; rewardStatus: string; reasonCodes: string[] }>(
            submission.GET,
            "GET",
            "/x",
            { params: { submissionId: id }, token: fan },
          )
        ).body;
      expect((await current(winner)).rewardStatus).toBe("ALLOCATED");
      await processSubmission(winner, { attempt: 0, maxAttempts: 5, correlationId: "retry", log: logger });
      expect((await current(winner)).rewardStatus).toBe("ALLOCATED");
      const unclear = await participate(fan, image(802, atBooth), {
        key: `held-review-${run}`,
        decision: "review",
      });
      expect((await current(unclear)).validationStatus).toBe("REJECTED");
      const override = await call(review.POST, "POST", "/x", {
        params: { festivalId, submissionId: unclear },
        token: organizer,
        body: { decision: "APPROVED" },
      });
      expect(override.status).toBe(409);
      const claimed = await Promise.all(
        [winner, unclear].map((id) =>
          adminClient().rpc("claim_submission_image", {
            p_id: id,
            p_hash: "f".repeat(64),
          }),
        ),
      );
      expect(claimed.every((result) => result.error === null)).toBe(true);
      expect(claimed.filter((result) => result.data === true)).toHaveLength(1);
      expect(claimed.filter((result) => result.data === false)).toHaveLength(1);
    } finally {
      challengeId = previous;
    }
  });
});
