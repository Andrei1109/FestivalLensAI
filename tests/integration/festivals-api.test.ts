/** FEST-02..09, ART-02 through the real route handlers + local Supabase. Creates a fresh festival per run. */
import { beforeAll, describe, expect, it } from "vitest";
import * as festivals from "@/app/api/v1/festivals/route";
import * as festival from "@/app/api/v1/festivals/[festivalId]/route";
import * as status from "@/app/api/v1/festivals/[festivalId]/status/route";
import * as publish from "@/app/api/v1/festivals/[festivalId]/publish/route";
import * as qr from "@/app/api/v1/festivals/[festivalId]/qr/route";
import * as zones from "@/app/api/v1/festivals/[festivalId]/zones/route";
import * as zone from "@/app/api/v1/festivals/[festivalId]/zones/[zoneId]/route";
import * as stages from "@/app/api/v1/festivals/[festivalId]/stages/route";
import * as stage from "@/app/api/v1/festivals/[festivalId]/stages/[stageId]/route";
import * as performances from "@/app/api/v1/festivals/[festivalId]/performances/route";
import * as performance from "@/app/api/v1/festivals/[festivalId]/performances/[performanceId]/route";
import * as artists from "@/app/api/v1/festivals/[festivalId]/artists/route";
import * as artist from "@/app/api/v1/festivals/[festivalId]/artists/[artistId]/route";
import * as publicFestival from "@/app/api/v1/public/festivals/[slug]/route";
import { SEED } from "@tests/fixtures/seed-ids";
import { accessToken, call } from "./helpers/api";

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

let admin: string;
let organizerA: string;
let organizerB: string;
let fan: string;
let festivalId: string;
const slug = `it-fest-${Date.now().toString(36)}`;

beforeAll(async () => {
  [admin, organizerA, organizerB, fan] = await Promise.all([
    accessToken(SEED.emails.superadmin),
    accessToken(SEED.emails.organizerA),
    accessToken(SEED.emails.organizerB),
    accessToken(SEED.emails.fan),
  ]);
});

describe("festival lifecycle and structure", () => {
  it("only platform admins create festivals", async () => {
    const body = {
      name: "Integration Fest",
      slug,
      timezone: "Europe/Bucharest",
      startsAt: "2027-08-01T12:00:00+03:00",
      endsAt: "2027-08-04T06:00:00+03:00",
      organizerUserId: SEED.users.organizerA,
    };
    expect((await call(festivals.POST, "POST", "/festivals", { token: organizerA, body })).status).toBe(403);
    const created = await call<{ id: string; status: string }>(festivals.POST, "POST", "/festivals", {
      token: admin,
      body,
    });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe("DRAFT");
    festivalId = created.body.id;
    expect((await call(festivals.POST, "POST", "/festivals", { token: admin, body })).status).toBe(409);

    const mine = await call<{ items: { id: string; myRoles: string[] }[] }>(
      festivals.GET,
      "GET",
      "/festivals",
      {
        token: organizerA,
      },
    );
    expect(mine.body.items.find((f) => f.id === festivalId)?.myRoles).toEqual(["ORGANIZER"]);
  });

  it("isolates festivals and validates updates", async () => {
    const p = { festivalId };
    expect((await call(festival.GET, "GET", "/x", { params: p, token: organizerB })).status).toBe(404);
    expect((await call(festival.GET, "GET", "/x", { params: p, token: fan })).status).toBe(404);
    const bad = await call(festival.PATCH, "PATCH", "/x", {
      params: p,
      token: organizerA,
      body: { timezone: "Mars/Olympus" },
    });
    expect(bad.status).toBe(422);
    const ok = await call<{ name: string }>(festival.PATCH, "PATCH", "/x", {
      params: p,
      token: organizerA,
      body: { name: "Integration Fest 2027", uploadOpensAt: "2027-08-01T10:00:00+03:00" },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.name).toBe("Integration Fest 2027");
  });

  it("manages zones with geometry validation", async () => {
    const p = { festivalId };
    const boundary = await call<{ id: string; geometry: { type: string } }>(zones.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { kind: "FESTIVAL_BOUNDARY", name: "Site", geometry: square(26, 44.4, 0.1) },
    });
    expect(boundary.status).toBe(201);
    expect(boundary.body.geometry.type).toBe("MultiPolygon");

    const bowtie = {
      type: "Polygon",
      coordinates: [
        [
          [0, 0],
          [1, 1],
          [1, 0],
          [0, 1],
          [0, 0],
        ],
      ],
    };
    const invalid = await call<{ fieldIssues: { message: string }[] }>(zones.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { kind: "STAGE", name: "Bad", geometry: bowtie },
    });
    expect(invalid.status).toBe(422);
    expect(JSON.stringify(invalid.body)).toContain("SELF_INTERSECTION");

    const second = await call(zones.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { kind: "FESTIVAL_BOUNDARY", name: "Again", geometry: square(26, 44.4, 0.1) },
    });
    expect(second.status).toBe(409);

    const moved = await call(zone.PATCH, "PATCH", "/x", {
      params: { festivalId, zoneId: boundary.body.id },
      token: organizerA,
      body: { geometry: square(26, 44.4, 0.2) },
    });
    expect(moved.status).toBe(200);
    expect((await call(zones.GET, "GET", "/x", { params: p, token: organizerB })).status).toBe(404);
  });

  it("schedules performances without stage overlaps", async () => {
    const p = { festivalId };
    const stageZone = await call<{ id: string }>(zones.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { kind: "STAGE", name: "Main area", geometry: square(26.05, 44.45, 0.01) },
    });
    const main = await call<{ id: string }>(stages.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { name: "Main", zoneId: stageZone.body.id },
    });
    expect(main.status).toBe(201);
    expect(
      (await call(stages.POST, "POST", "/x", { params: p, token: organizerA, body: { name: "main" } }))
        .status,
    ).toBe(409);

    const band = await call<{ artistId: string; hasLinkedAccount: boolean }>(artists.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { name: "Synthetic Band" },
    });
    expect(band.status).toBe(201);
    expect(band.body.hasLinkedAccount).toBe(false);

    const slot = {
      stageId: main.body.id,
      artistId: band.body.artistId,
      startsAt: "2027-08-02T20:00:00+03:00",
      endsAt: "2027-08-02T21:00:00+03:00",
    };
    const first = await call<{ id: string }>(performances.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: slot,
    });
    expect(first.status).toBe(201);
    const overlap = await call(performances.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { ...slot, startsAt: "2027-08-02T20:30:00+03:00", endsAt: "2027-08-02T21:30:00+03:00" },
    });
    expect(overlap.status).toBe(409);
    const outside = await call(performances.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { ...slot, startsAt: "2027-09-02T20:00:00+03:00", endsAt: "2027-09-02T21:00:00+03:00" },
    });
    expect(outside.status).toBe(422);

    const cancelled = await call<{ status: string }>(performance.PATCH, "PATCH", "/x", {
      params: { festivalId, performanceId: first.body.id },
      token: organizerA,
      body: { status: "CANCELLED" },
    });
    expect(cancelled.body.status).toBe("CANCELLED");
    // Slot is free again once cancelled.
    expect(
      (await call(performances.POST, "POST", "/x", { params: p, token: organizerA, body: slot })).status,
    ).toBe(201);

    const renamed = await call<{ name: string }>(artist.PATCH, "PATCH", "/x", {
      params: { festivalId, artistId: band.body.artistId },
      token: organizerA,
      body: { name: "Synthetic Band (live)" },
    });
    expect(renamed.body.name).toBe("Synthetic Band (live)");
    const archived = await call(stage.PATCH, "PATCH", "/x", {
      params: { festivalId, stageId: main.body.id },
      token: organizerA,
      body: { description: "Main stage" },
    });
    expect(archived.status).toBe(200);
  });

  it("publishes, exposes the public page and enforces transitions", async () => {
    const p = { festivalId };
    const publicPath = { slug };
    expect((await call(publicFestival.GET, "GET", "/x", { params: publicPath })).status).toBe(404);
    expect((await call(publish.POST, "POST", "/x", { params: p, token: organizerA })).status).toBe(200);
    const page = await call<{ stages: unknown[]; schedule: { artistName: string }[] }>(
      publicFestival.GET,
      "GET",
      "/x",
      { params: publicPath },
    );
    expect(page.status).toBe(200);
    expect(page.body.stages).toHaveLength(1);
    expect(page.body.schedule.map((s) => s.artistName)).toContain("Synthetic Band (live)");
    expect(JSON.stringify(page.body)).not.toMatch(/organizer|@festivallens/);

    const invalid = await call<{ code: string }>(status.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { status: "ENDED" },
    });
    expect(invalid.status).toBe(409);
    expect(invalid.body.code).toBe("INVALID_STATE_TRANSITION");
    const active = await call<{ status: string }>(status.POST, "POST", "/x", {
      params: p,
      token: organizerA,
      body: { status: "ACTIVE" },
    });
    expect(active.body.status).toBe("ACTIVE");
  });

  it("renders a QR code for organizers only", async () => {
    const svg = await qr.GET(
      new Request(`http://localhost/api/v1/festivals/${festivalId}/qr`, {
        headers: { authorization: `Bearer ${organizerA}` },
      }),
      { params: Promise.resolve({ festivalId }) },
    );
    expect(svg.status).toBe(200);
    expect(svg.headers.get("content-type")).toBe("image/svg+xml");
    expect(await svg.text()).toContain("<svg");
    const png = await qr.GET(
      new Request(`http://localhost/api/v1/festivals/${festivalId}/qr?format=png`, {
        headers: { authorization: `Bearer ${organizerA}` },
      }),
      { params: Promise.resolve({ festivalId }) },
    );
    const bytes = new Uint8Array(await png.arrayBuffer());
    expect([...bytes.slice(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect((await call(qr.GET, "GET", "/x", { params: { festivalId }, token: fan })).status).toBe(404);
  });
});
