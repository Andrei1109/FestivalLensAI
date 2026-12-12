/** AUTH-01/04/05/06 through the real route handlers + local Supabase. */
import { beforeAll, describe, expect, it } from "vitest";
import * as login from "@/app/api/v1/auth/login/route";
import * as logout from "@/app/api/v1/auth/logout/route";
import * as me from "@/app/api/v1/auth/me/route";
import * as refresh from "@/app/api/v1/auth/refresh/route";
import * as register from "@/app/api/v1/auth/register/route";
import * as reset from "@/app/api/v1/auth/password/reset/route";
import * as guestSessions from "@/app/api/v1/festivals/[festivalId]/guest-sessions/route";
import * as guestSession from "@/app/api/v1/festivals/[festivalId]/guest-sessions/[sessionId]/route";
import * as invitations from "@/app/api/v1/festivals/[festivalId]/invitations/route";
import * as invitation from "@/app/api/v1/festivals/[festivalId]/invitations/[invitationId]/route";
import * as members from "@/app/api/v1/festivals/[festivalId]/members/route";
import * as member from "@/app/api/v1/festivals/[festivalId]/members/[memberId]/route";
import * as accept from "@/app/api/v1/invitations/accept/route";
import * as festivals from "@/app/api/v1/festivals/route";
import { SEED, SEED_PASSWORD } from "@tests/fixtures/seed-ids";
import { accessToken, call, festivalIdBySlug, uniqueEmail } from "./helpers/api";

let festivalA: string;
let festivalB: string;
let organizerA: string;
let organizerB: string;
let fan: string;

beforeAll(async () => {
  festivalA = await festivalIdBySlug(SEED.festivals.a);
  festivalB = await festivalIdBySlug(SEED.festivals.b);
  [organizerA, organizerB, fan] = await Promise.all([
    accessToken(SEED.emails.organizerA),
    accessToken(SEED.emails.organizerB),
    accessToken(SEED.emails.fan),
  ]);
});

describe("auth endpoints", () => {
  it("logs in, refreshes, reads /me and logs out", async () => {
    const bad = await call(login.POST, "POST", "/auth/login", {
      body: { email: SEED.emails.organizerA, password: "wrong-password-1" },
    });
    expect(bad.status).toBe(401);
    expect(bad.headers.get("content-type")).toContain("application/problem+json");

    const ok = await call<{ accessToken: string; refreshToken: string }>(login.POST, "POST", "/auth/login", {
      body: { email: SEED.emails.organizerA.toUpperCase(), password: SEED_PASSWORD },
    });
    expect(ok.status).toBe(200);

    const profile = await call<{ festivalRoles: { festivalId: string; role: string }[] }>(
      me.GET,
      "GET",
      "/auth/me",
      {
        token: ok.body.accessToken,
      },
    );
    expect(profile.status).toBe(200);
    expect(profile.body.festivalRoles).toContainEqual({ festivalId: festivalA, role: "ORGANIZER" });

    const refreshed = await call<{ accessToken: string }>(refresh.POST, "POST", "/auth/refresh", {
      body: { refreshToken: ok.body.refreshToken },
    });
    expect(refreshed.status).toBe(200);

    expect(
      (await call(logout.POST, "POST", "/auth/logout", { token: refreshed.body.accessToken })).status,
    ).toBe(204);
    expect((await call(me.GET, "GET", "/auth/me", { token: refreshed.body.accessToken })).status).toBe(401);
  });

  it("rejects missing or malformed credentials and invalid bodies", async () => {
    expect((await call(me.GET, "GET", "/auth/me")).status).toBe(401);
    expect((await call(me.GET, "GET", "/auth/me", { headers: { authorization: "Bearer x" } })).status).toBe(
      401,
    );
    const invalid = await call<{ code: string }>(login.POST, "POST", "/auth/login", {
      body: { email: "nope" },
    });
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe("VALIDATION_FAILED");
  });

  it("answers password reset requests generically", async () => {
    const res = await call(reset.POST, "POST", "/auth/password/reset", {
      body: { email: uniqueEmail("ghost") },
    });
    expect(res.status).toBe(202);
  });
});

describe("guest sessions", () => {
  it("creates a session for a published festival and lets the guest revoke it", async () => {
    const created = await call<{ sessionId: string; token: string }>(
      guestSessions.POST,
      "POST",
      `/festivals/${festivalA}/guest-sessions`,
      { params: { festivalId: festivalA } },
    );
    expect(created.status).toBe(201);
    const params = { festivalId: festivalA, sessionId: created.body.sessionId };
    const path = `/festivals/${festivalA}/guest-sessions/${created.body.sessionId}`;

    expect((await call(guestSession.DELETE, "DELETE", path, { params })).status).toBe(401);
    expect(
      (await call(guestSession.DELETE, "DELETE", path, { params, guest: created.body.token })).status,
    ).toBe(204);
    // Revoked token no longer authenticates.
    expect(
      (await call(guestSession.DELETE, "DELETE", path, { params, guest: created.body.token })).status,
    ).toBe(401);
  });

  it("hides draft and unknown festivals", async () => {
    const draft = await call(guestSessions.POST, "POST", "/x", { params: { festivalId: festivalB } });
    expect(draft.status).toBe(404);
    const malformed = await call(guestSessions.POST, "POST", "/x", { params: { festivalId: "not-a-uuid" } });
    expect(malformed.status).toBe(404);
  });
});

describe("invitations and members", () => {
  it("invites, accepts with the bound email, lists and revokes a member", async () => {
    const email = uniqueEmail("coorganizer");
    const displayName = `Co Organizer ${email.split("@")[0] ?? ""}`;
    const p = { festivalId: festivalA };

    // Non-organizer member → 403, non-member → 404.
    const body = { email, role: "ORGANIZER" };
    expect((await call(invitations.POST, "POST", "/x", { params: p, token: fan, body })).status).toBe(403);
    expect((await call(invitations.POST, "POST", "/x", { params: p, token: organizerB, body })).status).toBe(
      404,
    );

    const inv = await call<{ invitationId: string; invitationToken: string }>(
      invitations.POST,
      "POST",
      "/x",
      {
        params: p,
        token: organizerA,
        body,
      },
    );
    expect(inv.status).toBe(201);
    expect((await call(invitations.POST, "POST", "/x", { params: p, token: organizerA, body })).status).toBe(
      409,
    );

    // A different account cannot use the token.
    const stolen = await call(accept.POST, "POST", "/invitations/accept", {
      token: fan,
      body: { token: inv.body.invitationToken },
    });
    expect(stolen.status).toBe(404);

    const reg = await call<{ status: string; accessToken: string }>(register.POST, "POST", "/auth/register", {
      body: { email, password: "Invitee-pass-2026", displayName },
    });
    expect(reg.status).toBe(201);
    const accepted = await call<{ festivalId: string; role: string }>(
      accept.POST,
      "POST",
      "/invitations/accept",
      {
        token: reg.body.accessToken,
        body: { token: inv.body.invitationToken },
      },
    );
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ festivalId: festivalA, role: "ORGANIZER" });
    const reuse = await call(accept.POST, "POST", "/invitations/accept", {
      token: reg.body.accessToken,
      body: { token: inv.body.invitationToken },
    });
    expect(reuse.status).toBe(404);

    const list = await call<{ items: { memberId: string; displayName: string | null; role: string }[] }>(
      members.GET,
      "GET",
      "/x",
      { params: p, token: organizerA },
    );
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toContain("@festivallens.test");
    const added = list.body.items.find((m) => m.displayName === displayName);
    expect(added?.role).toBe("ORGANIZER");

    const invList = await call<{ items: { id: string; status: string }[] }>(invitations.GET, "GET", "/x", {
      params: p,
      token: organizerA,
    });
    expect(invList.body.items.find((i) => i.id === inv.body.invitationId)?.status).toBe("ACCEPTED");

    const memberParams = { festivalId: festivalA, memberId: added?.memberId ?? "" };
    expect(
      (await call(member.DELETE, "DELETE", "/x", { params: memberParams, token: organizerA })).status,
    ).toBe(204);
    expect(
      (await call(member.DELETE, "DELETE", "/x", { params: memberParams, token: organizerA })).status,
    ).toBe(404);
  });

  it("revokes a pending invitation", async () => {
    const p = { festivalId: festivalA };
    const inv = await call<{ invitationId: string; invitationToken: string }>(
      invitations.POST,
      "POST",
      "/x",
      {
        params: p,
        token: organizerA,
        body: { email: uniqueEmail("artist"), role: "ARTIST" },
      },
    );
    expect(inv.status).toBe(201);
    const ip = { ...p, invitationId: inv.body.invitationId };
    expect((await call(invitation.DELETE, "DELETE", "/x", { params: ip, token: organizerA })).status).toBe(
      204,
    );
    expect((await call(invitation.DELETE, "DELETE", "/x", { params: ip, token: organizerA })).status).toBe(
      404,
    );
  });

  it("protects the last active organizer", async () => {
    // Fresh festival with a single organizer, so the seed festival is never touched.
    const admin = await accessToken(SEED.emails.superadmin);
    const created = await call<{ id: string }>(festivals.POST, "POST", "/festivals", {
      token: admin,
      body: {
        name: "Last Organizer Fest",
        slug: `it-last-org-${Date.now().toString(36)}`,
        timezone: "UTC",
        startsAt: "2027-09-01T10:00:00Z",
        endsAt: "2027-09-02T10:00:00Z",
        organizerUserId: SEED.users.organizerA,
      },
    });
    expect(created.status).toBe(201);
    const p = { festivalId: created.body.id };
    const list = await call<{ items: { memberId: string; userId: string; status: string }[] }>(
      members.GET,
      "GET",
      "/x",
      { params: p, token: organizerA },
    );
    const self = list.body.items.find((m) => m.userId === SEED.users.organizerA && m.status === "ACTIVE");
    expect(self).toBeDefined();
    const res = await call(member.DELETE, "DELETE", "/x", {
      params: { ...p, memberId: self?.memberId ?? "" },
      token: organizerA,
    });
    expect(res.status).toBe(409);
  });
});
