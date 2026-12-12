/** PHOTO-11/13, ART-03..09 on the local stack: gallery visibility, moderation, downloads, artist matching. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as festivals from "@/app/api/v1/festivals/route";
import * as publish from "@/app/api/v1/festivals/[festivalId]/publish/route";
import * as zones from "@/app/api/v1/festivals/[festivalId]/zones/route";
import * as stages from "@/app/api/v1/festivals/[festivalId]/stages/route";
import * as artists from "@/app/api/v1/festivals/[festivalId]/artists/route";
import * as performances from "@/app/api/v1/festivals/[festivalId]/performances/route";
import * as invitations from "@/app/api/v1/festivals/[festivalId]/invitations/route";
import * as accept from "@/app/api/v1/invitations/accept/route";
import * as guestSessions from "@/app/api/v1/festivals/[festivalId]/guest-sessions/route";
import * as uploads from "@/app/api/v1/festivals/[festivalId]/photos/uploads/route";
import * as complete from "@/app/api/v1/festivals/[festivalId]/photos/uploads/[uploadId]/complete/route";
import * as mine from "@/app/api/v1/festivals/[festivalId]/photos/mine/route";
import * as gallery from "@/app/api/v1/festivals/[festivalId]/gallery/route";
import * as download from "@/app/api/v1/festivals/[festivalId]/photos/[photoId]/download/route";
import * as moderation from "@/app/api/v1/organizer/festivals/[festivalId]/moderation/route";
import * as approve from "@/app/api/v1/organizer/festivals/[festivalId]/photos/[photoId]/approve/route";
import * as hide from "@/app/api/v1/organizer/festivals/[festivalId]/photos/[photoId]/hide/route";
import * as myPerformances from "@/app/api/v1/artists/me/performances/route";
import * as performancePhotos from "@/app/api/v1/artists/me/performances/[performanceId]/photos/route";
import * as favorites from "@/app/api/v1/artists/me/favorites/route";
import * as favorite from "@/app/api/v1/artists/me/favorites/[photoId]/route";
import * as publishPhoto from "@/app/api/v1/artists/me/photos/[photoId]/publish/route";
import * as artistDownload from "@/app/api/v1/artists/me/photos/[photoId]/download/route";
import * as statsOverview from "@/app/api/v1/organizer/festivals/[festivalId]/stats/overview/route";
import * as statsPhotos from "@/app/api/v1/organizer/festivals/[festivalId]/stats/photos/route";
import * as activityFeed from "@/app/api/v1/organizer/festivals/[festivalId]/activity/route";
import { overrideServices } from "@/infrastructure/services";
import { matchArtists, processPhoto } from "@/modules/photos/processing.service";
import { InMemoryJobService } from "@/shared/contracts/testing/in-memory-jobs";
import {
  MockImageValidationService,
  type MockDecision,
} from "@/shared/contracts/testing/mock-image-validation";
import { logger } from "@/shared/logging/logger";
import { SEED } from "@tests/fixtures/seed-ids";
import { syntheticJpeg } from "@tests/fixtures/exif-builder";
import { accessToken, call } from "./helpers/api";

const jobs = new InMemoryJobService();
const aiDecisions = new Map<string, MockDecision>();
const ai = new MockImageValidationService(
  (i) => aiDecisions.get(i.imageRef.key.split("/")[3] ?? "") ?? "approve",
);

const now = Date.now();
const exifTime = (offsetMs: number) =>
  new Date(now + offsetMs).toISOString().slice(0, 19).replace(/-/g, ":").replace("T", " ");
const square = (x: number, y: number, d: number) => ({
  type: "Polygon",
  coordinates: [
    [
      [x, y],
      [x + d, y],
      [x + d, y + d],
      [x, y + d],
      [x, y],
    ],
  ],
});

let festivalId: string;
let organizer: string;
let artist: string;
let fan: string;
let guest: string;
let otherGuest: string;
let performanceId: string;
let bandArtistId: string;
const asArtist = () => `/x?artistId=${bandArtistId}`;
const photo: Record<"onStage" | "offStage" | "reviewed", string> = {
  onStage: "",
  offStage: "",
  reviewed: "",
};

beforeAll(async () => {
  overrideServices({ jobs, imageValidation: ai });
  const admin = await accessToken(SEED.emails.superadmin);
  [organizer, artist, fan] = await Promise.all([
    accessToken(SEED.emails.organizerA),
    accessToken(SEED.emails.artistA),
    accessToken(SEED.emails.fan),
  ]);
  const created = await call<{ id: string }>(festivals.POST, "POST", "/festivals", {
    token: admin,
    body: {
      name: "Gallery Fest",
      slug: `it-gallery-${now.toString(36)}`,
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
    body: { kind: "FESTIVAL_BOUNDARY", name: "Site", geometry: square(26.0, 44.3, 0.2) },
  });
  const stageZone = await call<{ id: string }>(zones.POST, "POST", "/x", {
    params: p,
    token: organizer,
    body: { kind: "STAGE", name: "Main area", geometry: square(26.1, 44.42, 0.01) },
  });
  const stage = await call<{ id: string }>(stages.POST, "POST", "/x", {
    params: p,
    token: organizer,
    body: { name: "Main", zoneId: stageZone.body.id },
  });
  const band = await call<{ artistId: string }>(artists.POST, "POST", "/x", {
    params: p,
    token: organizer,
    body: { name: "Gallery Band" },
  });
  const perf = await call<{ id: string }>(performances.POST, "POST", "/x", {
    params: p,
    token: organizer,
    body: {
      stageId: stage.body.id,
      artistId: band.body.artistId,
      startsAt: new Date(now - 2 * 3600_000).toISOString(),
      endsAt: new Date(now - 600_000).toISOString(),
    },
  });
  performanceId = perf.body.id;
  bandArtistId = band.body.artistId;
  // Link the seed artist account to this artist profile through an invitation.
  const inv = await call<{ invitationToken: string }>(invitations.POST, "POST", "/x", {
    params: p,
    token: organizer,
    body: { email: SEED.emails.artistA, role: "ARTIST", artistId: band.body.artistId },
  });
  const accepted = await call(accept.POST, "POST", "/x", {
    token: artist,
    body: { token: inv.body.invitationToken },
  });
  expect(accepted.status).toBe(200);
  await call(publish.POST, "POST", "/x", { params: p, token: organizer });
  guest = (await call<{ token: string }>(guestSessions.POST, "POST", "/x", { params: p })).body.token;
  otherGuest = (await call<{ token: string }>(guestSessions.POST, "POST", "/x", { params: p })).body.token;

  const bodies = [
    await syntheticJpeg({
      seed: 11,
      exif: { gps: { latitude: 44.425, longitude: 26.105 }, dateTimeOriginal: exifTime(-3600_000) },
    }),
    await syntheticJpeg({
      seed: 12,
      exif: { gps: { latitude: 44.35, longitude: 26.05 } },
    }),
    await syntheticJpeg({
      seed: 13,
      exif: { gps: { latitude: 44.426, longitude: 26.104 }, dateTimeOriginal: exifTime(-1800_000) },
    }),
  ];
  const init = await call<{
    uploadId: string;
    items: { photoId: string; upload: { url: string; headers: Record<string, string> } }[];
  }>(uploads.POST, "POST", "/x", {
    params: p,
    guest,
    headers: { "idempotency-key": `it-gallery-${now.toString(36)}` },
    body: {
      files: bodies.map((b) => ({ contentType: "image/jpeg", sizeBytes: b.byteLength })),
      termsAccepted: true,
      termsVersion: "2026-12",
      allowArtistPublication: true,
    },
  });
  const ids = init.body.items.map((i) => i.photoId);
  [photo.onStage, photo.offStage, photo.reviewed] = ids as [string, string, string];
  aiDecisions.set(photo.reviewed, "review");
  for (const [i, item] of init.body.items.entries()) {
    const res = await fetch(item.upload.url, {
      method: "PUT",
      headers: item.upload.headers,
      body: Buffer.from(bodies[i] ?? []),
    });
    expect(res.status).toBeLessThan(300);
  }
  await call(complete.POST, "POST", "/x", { params: { festivalId, uploadId: init.body.uploadId }, guest });
  for (const id of ids)
    await processPhoto(id, { attempt: 0, maxAttempts: 5, correlationId: "it", log: logger });
});

afterAll(() => {
  overrideServices({});
});

type GalleryPage = { items: { photoId: string; thumbnailUrl: string | null }[]; nextCursor: string | null };

describe("gallery, moderation and downloads", () => {
  it("lets organizers review the queue and approve", async () => {
    const queue = await call<{ items: { photoId: string; checks: { type: string }[] }[] }>(
      moderation.GET,
      "GET",
      "/x",
      {
        params: { festivalId },
        token: organizer,
      },
    );
    expect(queue.body.items.map((i) => i.photoId)).toEqual([photo.reviewed]);
    expect(queue.body.items[0]?.checks.map((c) => c.type)).toContain("AI_CONTENT");
    expect((await call(moderation.GET, "GET", "/x", { params: { festivalId }, token: artist })).status).toBe(
      403,
    );

    const pending = await call(download.POST, "POST", "/x", {
      params: { festivalId, photoId: photo.reviewed },
      token: organizer,
    });
    expect(pending.status).toBe(404);
    const res = await call<{ moderationStatus: string }>(approve.POST, "POST", "/x", {
      params: { festivalId, photoId: photo.reviewed },
      token: organizer,
      body: { reason: "Looks fine" },
    });
    expect(res.body.moderationStatus).toBe("APPROVED");
  });

  it("shows the gallery to organizers (all approved) and artists (matched only)", async () => {
    const org = await call<GalleryPage>(gallery.GET, "GET", "/x", {
      params: { festivalId },
      token: organizer,
    });
    expect(org.body.items.map((i) => i.photoId).sort()).toEqual(
      [photo.onStage, photo.offStage, photo.reviewed].sort(),
    );
    expect(org.body.items.every((i) => i.thumbnailUrl?.startsWith("http"))).toBe(true);

    const art = await call<GalleryPage>(gallery.GET, "GET", "/x", { params: { festivalId }, token: artist });
    expect(art.body.items.map((i) => i.photoId).sort()).toEqual([photo.onStage, photo.reviewed].sort());

    // Pagination is stable.
    const first = await call<GalleryPage>(gallery.GET, "GET", "/x?limit=2", {
      params: { festivalId },
      token: organizer,
    });
    expect(first.body.items).toHaveLength(2);
    expect((await call(gallery.GET, "GET", "/x", { params: { festivalId }, token: fan })).status).toBe(404);
    expect((await call(gallery.GET, "GET", "/x", { params: { festivalId }, guest })).status).toBe(401);
  });

  it("lists the uploader's own photos and authorizes downloads", async () => {
    const own = await call<{ items: unknown[] }>(mine.GET, "GET", "/x", { params: { festivalId }, guest });
    expect(own.body.items).toHaveLength(3);
    expect(
      (await call<{ items: unknown[] }>(mine.GET, "GET", "/x", { params: { festivalId }, guest: otherGuest }))
        .body.items,
    ).toHaveLength(0);

    const dl = await call<{ url: string }>(download.POST, "POST", "/x", {
      params: { festivalId, photoId: photo.onStage },
      guest,
    });
    expect(dl.status).toBe(200);
    const file = await fetch(dl.body.url);
    expect(file.status).toBe(200);
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0xff, 0xd8]);

    expect(
      (
        await call(download.POST, "POST", "/x", {
          params: { festivalId, photoId: photo.onStage },
          guest: otherGuest,
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await call(download.POST, "POST", "/x", {
          params: { festivalId, photoId: photo.onStage },
          token: artist,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(download.POST, "POST", "/x", {
          params: { festivalId, photoId: photo.offStage },
          token: artist,
        })
      ).status,
    ).toBe(404);
  });
});

describe("artist portal", () => {
  it("lists performances with matched photos and their confidence", async () => {
    const perfs = await call<{
      items: { performanceId: string; matchedPhotos: number; stageName: string }[];
    }>(myPerformances.GET, "GET", "/x", { token: artist });
    const mineNow = perfs.body.items.find((p) => p.performanceId === performanceId);
    expect(mineNow).toMatchObject({ matchedPhotos: 2, stageName: "Main" });

    const photos = await call<{ items: { photoId: string; confidence: string; publishable: boolean }[] }>(
      performancePhotos.GET,
      "GET",
      "/x",
      { params: { performanceId }, token: artist },
    );
    expect(photos.body.items.map((i) => i.confidence)).toEqual(["LOW", "LOW"]);
    expect(photos.body.items.every((i) => i.publishable)).toBe(true);
    expect(
      (await call(performancePhotos.GET, "GET", "/x", { params: { performanceId }, token: organizer }))
        .status,
    ).toBe(404);
  });

  it("manages favorites, publication and downloads", async () => {
    const fav = await call(favorite.POST, "POST", asArtist(), {
      params: { photoId: photo.onStage },
      token: artist,
    });
    expect(fav.status).toBe(201);
    expect(
      (await call(favorite.POST, "POST", asArtist(), { params: { photoId: photo.onStage }, token: artist }))
        .status,
    ).toBe(201);
    expect(
      (await call(favorite.POST, "POST", asArtist(), { params: { photoId: photo.offStage }, token: artist }))
        .status,
    ).toBe(404);
    const list = await call<{ items: { photoId: string }[] }>(favorites.GET, "GET", asArtist(), {
      token: artist,
    });
    expect(list.body.items.map((i) => i.photoId)).toContain(photo.onStage);
    expect(
      (
        await call(favorite.DELETE, "DELETE", asArtist(), {
          params: { photoId: photo.onStage },
          token: artist,
        })
      ).status,
    ).toBe(204);

    const pub = await call<{ publicationId: string }>(publishPhoto.POST, "POST", asArtist(), {
      params: { photoId: photo.onStage },
      token: artist,
    });
    expect(pub.status).toBe(201);
    const again = await call<{ publicationId: string }>(publishPhoto.POST, "POST", asArtist(), {
      params: { photoId: photo.onStage },
      token: artist,
    });
    expect(again.body.publicationId).toBe(pub.body.publicationId);
    expect(
      (
        await call(publishPhoto.DELETE, "DELETE", asArtist(), {
          params: { photoId: photo.onStage },
          token: artist,
        })
      ).status,
    ).toBe(204);

    expect(
      (
        await call(artistDownload.POST, "POST", asArtist(), {
          params: { photoId: photo.reviewed },
          token: artist,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await call(artistDownload.POST, "POST", asArtist(), {
          params: { photoId: photo.onStage },
          token: fan,
        })
      ).status,
    ).toBe(404); // someone else's artist profile: not found, not "forbidden"
    // Without any linked artist profile the account is simply not an artist.
    expect(
      (await call(artistDownload.POST, "POST", "/x", { params: { photoId: photo.onStage }, token: fan }))
        .status,
    ).toBe(403);
  });

  it("removes artist access when the organizer hides a photo", async () => {
    await call(hide.POST, "POST", "/x", {
      params: { festivalId, photoId: photo.onStage },
      token: organizer,
      body: {},
    });
    const art = await call<GalleryPage>(gallery.GET, "GET", "/x", { params: { festivalId }, token: artist });
    expect(art.body.items.map((i) => i.photoId)).toEqual([photo.reviewed]);
    expect(
      (
        await call(artistDownload.POST, "POST", asArtist(), {
          params: { photoId: photo.onStage },
          token: artist,
        })
      ).status,
    ).toBe(404);
  });
});

describe("organizer statistics (STAT-01..03)", () => {
  it("aggregates photo outcomes without personal data", async () => {
    const res = await call<{
      photos: Record<string, number>;
      uploaders: { accounts: number; guests: number };
      artistMatchedPhotos: number;
      performances: number;
    }>(statsOverview.GET, "GET", "/x", { params: { festivalId }, token: organizer });
    expect(res.status).toBe(200);
    expect(res.body.photos).toMatchObject({
      total: 3,
      approved: 2,
      hidden: 1,
      rejected: 0,
      pendingReview: 0,
    });
    expect(res.body.uploaders).toEqual({ accounts: 0, guests: 1 });
    expect(res.body.artistMatchedPhotos).toBe(1);
    expect(res.body.performances).toBe(1);
    expect(JSON.stringify(res.body)).not.toMatch(/@|token|gps/i);
    expect(
      (await call(statsOverview.GET, "GET", "/x", { params: { festivalId }, token: artist })).status,
    ).toBe(403);
  });

  it("buckets uploads in a bounded range and breaks down checks", async () => {
    const from = new Date(now - 24 * 3600_000).toISOString();
    const to = new Date(now + 3600_000).toISOString();
    const res = await call<{ uploads: { count: number }[]; checks: Record<string, Record<string, number>> }>(
      statsPhotos.GET,
      "GET",
      `/x?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&bucket=hour`,
      { params: { festivalId }, token: organizer },
    );
    expect(res.status).toBe(200);
    expect(res.body.uploads.reduce((n, b) => n + b.count, 0)).toBe(3);
    expect(res.body.checks.FILE).toEqual({ PASS: 3 });
    const tooWide = await call(
      statsPhotos.GET,
      "GET",
      `/x?from=${encodeURIComponent(new Date(now - 30 * 24 * 3600_000).toISOString())}&to=${encodeURIComponent(to)}&bucket=hour`,
      { params: { festivalId }, token: organizer },
    );
    expect(tooWide.status).toBe(422);
  });

  it("pages through the audit-based activity feed", async () => {
    const first = await call<{ items: { action: string }[]; nextCursor: string | null }>(
      activityFeed.GET,
      "GET",
      "/x?limit=1&action=photo.moderated",
      { params: { festivalId }, token: organizer },
    );
    expect(first.body.items).toHaveLength(1);
    expect(first.body.nextCursor).not.toBeNull();
    const second = await call<{ items: { action: string }[] }>(
      activityFeed.GET,
      "GET",
      `/x?limit=5&action=photo.moderated&cursor=${first.body.nextCursor ?? ""}`,
      { params: { festivalId }, token: organizer },
    );
    expect(second.body.items.length).toBeGreaterThanOrEqual(1);
    expect(
      (await call(activityFeed.GET, "GET", "/x?cursor=garbage", { params: { festivalId }, token: organizer }))
        .status,
    ).toBe(400);
  });
});

it("withdraws time-only artist access when a second stage overlaps", async () => {
  const options = { params: { festivalId }, token: organizer };
  const stage = await call<{ id: string }>(stages.POST, "POST", "/x", {
    ...options,
    body: { name: "Second" },
  });
  const band = await call<{ artistId: string }>(artists.POST, "POST", "/x", {
    ...options,
    body: { name: "Other band" },
  });
  const perf = await call(performances.POST, "POST", "/x", {
    ...options,
    body: {
      stageId: stage.body.id,
      artistId: band.body.artistId,
      startsAt: new Date(now - 3600000).toISOString(),
      endsAt: new Date(now - 600000).toISOString(),
    },
  });
  expect(perf.status).toBe(201);
  expect(await matchArtists(photo.reviewed)).toBe(0);
  expect(
    (
      await call(download.POST, "POST", "/x", {
        params: { festivalId, photoId: photo.reviewed },
        token: artist,
      })
    ).status,
  ).toBe(404);
});
