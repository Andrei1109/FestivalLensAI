import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import {
  downloadMatch,
  createSearch,
  completeSearch,
  runSearch,
  searchResults,
  deleteSearch,
} from "@/modules/face-recognition/search.service";
import { indexPhoto } from "@/modules/face-recognition/jobs";
import { derivativeRef } from "@/modules/photos/processing.service";
import { PUT as setPolicy } from "@/app/api/v1/organizer/festivals/[festivalId]/photos/[photoId]/discovery/route";
import { resetEnvCacheForTests } from "@/shared/config/env";
import { overrideServices, storage } from "@/infrastructure/services";
import { InMemoryJobService } from "@/shared/contracts/testing/in-memory-jobs";
import { SEED } from "@tests/fixtures/seed-ids";
import { syntheticJpeg } from "@tests/fixtures/exif-builder";
import { accessToken, call, adminClient, festivalIdBySlug } from "./helpers/api";

const principal = { kind: "user", userId: SEED.users.fan, isPlatformAdmin: false } as const;
let festivalId: string;
beforeAll(async () => {
  vi.stubEnv("FEATURE_FACE_SEARCH_ENABLED", "true");
  vi.stubEnv("FACE_PROVIDER", "mock");
  resetEnvCacheForTests();
  overrideServices({ jobs: new InMemoryJobService() });
  festivalId = await festivalIdBySlug(SEED.festivals.a);
});
afterAll(() => {
  vi.unstubAllEnvs();
  resetEnvCacheForTests();
  overrideServices({});
});

it("matches only eligible photos, enforces ownership and removes results on withdrawal", async () => {
  const db = adminClient();
  const uploadId = randomUUID();
  const photoId = randomUUID();
  const bytes = await syntheticJpeg({ width: 128, height: 128, seed: 33 });
  const session = await db.from("upload_sessions").insert({
    id: uploadId,
    festival_id: festivalId,
    uploader_user_id: SEED.users.organizerA,
    idempotency_key: uploadId,
    expires_at: new Date(Date.now() + 3600000).toISOString(),
  });
  expect(session.error).toBeNull();
  const photo = await db.from("photos").insert({
    id: photoId,
    festival_id: festivalId,
    upload_session_id: uploadId,
    uploader_user_id: SEED.users.organizerA,
    storage_key: `festivals/${festivalId}/photos/${photoId}/original`,
    declared_content_type: "image/jpeg",
    declared_size_bytes: bytes.length,
    terms_version: "2026-12",
    moderation_status: "APPROVED",
    processing_status: "COMPLETED",
  });
  expect(photo.error).toBeNull();
  const policy = { eligible: true, rightsConfirmed: true, audience: [`user:${principal.userId}`] };
  const params = { festivalId, photoId };
  const denied = await call(setPolicy, "PUT", "/discovery", {
    params,
    token: await accessToken(SEED.emails.fan),
    body: policy,
  });
  expect(denied.status).toBe(403);
  const authorized = await call(setPolicy, "PUT", "/discovery", {
    params,
    token: await accessToken(SEED.emails.organizerA),
    body: policy,
  });
  expect(authorized.status).toBe(200);
  await storage().writeObject(derivativeRef(festivalId, photoId, "DISPLAY"), bytes, "image/jpeg");
  await indexPhoto(photoId);
  const created = await createSearch(festivalId, principal, randomUUID(), {
    consentAccepted: true,
    consentVersion: "2026-12",
  });
  expect(created.upload).toBeTruthy();
  if (!created.upload) throw new Error("Missing signed selfie upload");
  const uploaded = await fetch(created.upload.url, {
    method: "PUT",
    headers: { "content-type": "image/jpeg" },
    body: Buffer.from(bytes),
  });
  expect(uploaded.ok).toBe(true);
  await completeSearch(festivalId, created.searchId, principal, "integration");
  await runSearch(created.searchId);
  const results = await searchResults(festivalId, created.searchId, principal, 30);
  expect(results.items.map((row) => row.photoId)).toContain(photoId);
  await expect(
    searchResults(festivalId, created.searchId, { ...principal, userId: SEED.users.organizerB }, 30),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  const download = () => downloadMatch(festivalId, created.searchId, photoId, principal);
  await expect(download()).rejects.toMatchObject({ code: "NOT_FOUND" });
  const enabled = await call(setPolicy, "PUT", "/discovery", {
    params,
    token: await accessToken(SEED.emails.organizerA),
    body: { ...policy, allowDownload: true },
  });
  expect(enabled.status).toBe(200);
  const response = await fetch((await download()).url);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-disposition")).toContain("attachment");
  expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from(bytes));
  await expect(downloadMatch(festivalId, created.searchId, randomUUID(), principal)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await expect(
    downloadMatch(festivalId, created.searchId, photoId, { ...principal, userId: SEED.users.organizerB }),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  const guestSession = await import("@/modules/auth/guest-sessions.service").then((m) =>
    m.createGuestSession(festivalId),
  );
  const guest = {
    kind: "guest" as const,
    guestSessionId: guestSession.sessionId,
    festivalId,
    expiresAt: new Date(guestSession.expiresAt),
  };
  const guestSearch = await createSearch(festivalId, guest, randomUUID(), {
    consentAccepted: true,
    consentVersion: "2026-12",
  });
  if (!guestSearch.upload) throw new Error("Missing guest upload");
  expect(
    (
      await fetch(guestSearch.upload.url, {
        method: "PUT",
        headers: { "content-type": "image/jpeg" },
        body: Buffer.from(bytes),
      })
    ).ok,
  ).toBe(true);
  await completeSearch(festivalId, guestSearch.searchId, guest, "guest-it");
  await runSearch(guestSearch.searchId);
  expect((await searchResults(festivalId, guestSearch.searchId, guest, 30)).items).toHaveLength(0);
  expect(
    (
      await call(setPolicy, "PUT", "/discovery", {
        params,
        token: await accessToken(SEED.emails.organizerA),
        body: { ...policy, audience: [], publicMatching: true, allowDownload: true },
      })
    ).status,
  ).toBe(200);
  expect(
    (await searchResults(festivalId, guestSearch.searchId, guest, 30)).items.map((r) => r.photoId),
  ).toContain(photoId);
  expect((await fetch((await downloadMatch(festivalId, guestSearch.searchId, photoId, guest)).url)).ok).toBe(
    true,
  );
  await expect(
    searchResults(festivalId, guestSearch.searchId, { ...guest, guestSessionId: randomUUID() }, 30),
  ).rejects.toMatchObject({ code: "NOT_FOUND" });
  await deleteSearch(festivalId, guestSearch.searchId, guest);
  await expect(downloadMatch(festivalId, guestSearch.searchId, photoId, guest)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
  await db.from("photos").update({ face_search_audience: [] }).eq("id", photoId);
  expect((await searchResults(festivalId, created.searchId, principal, 30)).items).toHaveLength(0);
  await expect(download()).rejects.toMatchObject({ code: "NOT_FOUND" });
  await db.from("photos").update({ face_search_eligible: false }).eq("id", photoId);
  expect((await searchResults(festivalId, created.searchId, principal, 30)).items).toHaveLength(0);
  await deleteSearch(festivalId, created.searchId, principal);
  const stored = await db
    .from("face_search_sessions")
    .select("consent_record_id, selfie_deleted_at")
    .eq("id", created.searchId)
    .single();
  expect(stored.error).toBeNull();
  if (!stored.data) throw new Error("Missing withdrawn session");
  expect(stored.data.selfie_deleted_at).toBeTruthy();
  const consent = await db
    .from("consent_records")
    .select("withdrawn_at")
    .eq("id", stored.data.consent_record_id)
    .single();
  expect(consent.data?.withdrawn_at).toBeTruthy();
  const removed = await db.from("face_search_sessions").delete().eq("id", created.searchId);
  expect(removed.error).toBeNull();
  const cleanup = await db
    .from("selfie_cleanup_tasks")
    .select("search_id")
    .eq("search_id", created.searchId)
    .single();
  expect(cleanup.data?.search_id).toBe(created.searchId);
  await expect(searchResults(festivalId, created.searchId, principal, 30)).rejects.toMatchObject({
    code: "NOT_FOUND",
  });
});

it("runs a live scan with several frames, requires every frame and deletes all of them", async () => {
  const db = adminClient();
  const uploadId = randomUUID();
  const photoId = randomUUID();
  const bytes = await syntheticJpeg({ width: 128, height: 128, seed: 41 });
  expect(
    (
      await db.from("upload_sessions").insert({
        id: uploadId,
        festival_id: festivalId,
        uploader_user_id: principal.userId,
        idempotency_key: uploadId,
        expires_at: new Date(Date.now() + 3600000).toISOString(),
      })
    ).error,
  ).toBeNull();
  expect(
    (
      await db.from("photos").insert({
        id: photoId,
        festival_id: festivalId,
        upload_session_id: uploadId,
        uploader_user_id: principal.userId,
        storage_key: `festivals/${festivalId}/photos/${photoId}/original`,
        declared_content_type: "image/jpeg",
        declared_size_bytes: bytes.length,
        terms_version: "2026-12",
        moderation_status: "APPROVED",
        processing_status: "COMPLETED",
        face_search_eligible: true,
        face_search_audience: [`user:${principal.userId}`],
      })
    ).error,
  ).toBeNull();
  await storage().writeObject(derivativeRef(festivalId, photoId, "DISPLAY"), bytes, "image/jpeg");
  await indexPhoto(photoId);

  const key = randomUUID();
  const input = { consentAccepted: true as const, consentVersion: "2026-12", frames: 3 };
  const created = await createSearch(festivalId, principal, key, input);
  expect(created.uploads.map((u) => u.frame)).toEqual([0, 1, 2]);
  expect(created.upload?.url).toBe(created.uploads[0]?.url);
  // An idempotent replay returns the same session; a different frame count is a conflict.
  const replay = await createSearch(festivalId, principal, key, input);
  expect(replay.searchId).toBe(created.searchId);
  expect(replay.uploads).toHaveLength(3);
  await expect(createSearch(festivalId, principal, key, { ...input, frames: 5 })).rejects.toMatchObject({
    code: "CONFLICT",
  });

  const put = (url: string) =>
    fetch(url, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: Buffer.from(bytes) });
  const [first, second, third] = created.uploads;
  if (!first || !second || !third) throw new Error("Missing frame uploads");
  expect((await put(first.url)).ok).toBe(true);
  expect((await put(second.url)).ok).toBe(true);
  await expect(completeSearch(festivalId, created.searchId, principal, "integration")).rejects.toMatchObject({
    code: "CONFLICT",
  });
  expect((await put(third.url)).ok).toBe(true);
  await completeSearch(festivalId, created.searchId, principal, "integration");
  await runSearch(created.searchId);

  const session = await db
    .from("face_search_sessions")
    .select("status, selfie_frames, selfie_deleted_at")
    .eq("id", created.searchId)
    .single();
  expect(session.data).toMatchObject({ status: "COMPLETED", selfie_frames: 3 });
  expect(session.data?.selfie_deleted_at).toBeTruthy();
  const results = await searchResults(festivalId, created.searchId, principal, 30);
  expect(results.items.map((row) => row.photoId)).toContain(photoId);
  for (const frame of [0, 1, 2]) {
    const object = await storage().verifyUploadedObject({
      area: "selfies-temp",
      festivalId,
      key: `festivals/${festivalId}/searches/${created.searchId}/selfie${frame === 0 ? "" : `-${String(frame)}`}`,
    });
    expect(object).toBeNull();
  }
  await deleteSearch(festivalId, created.searchId, principal);
});
