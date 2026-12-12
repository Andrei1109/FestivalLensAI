import { expect, test } from "@playwright/test";
import type { APIRequestContext, Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "../../src/shared/database/database.types";
import { syntheticJpeg } from "../fixtures/exif-builder";
import { SEED, SEED_PASSWORD } from "../fixtures/seed-ids";

async function login(page: Page, email: string) {
  await page.goto("/auth/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/account$/);
}
async function token(api: APIRequestContext, email: string) {
  const result = await api.post("/api/v1/auth/login", { data: { email, password: SEED_PASSWORD } });
  expect(result.ok()).toBe(true);
  return ((await result.json()) as { accessToken: string }).accessToken;
}

test("festival entry works at a mobile viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/f/festival-a");
  await page.getByRole("button", { name: "Skip introduction" }).click();
  await expect(page.locator(".fan-polaroid")).toHaveCount(3);
  await expect(page.getByLabel("Festival link or code")).toHaveCount(0);
  // Fan UI v2 (Figma section 220:20881) is in English.
  await expect(page.getByRole("heading", { name: /Find yourself/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Find my photos" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Upload\s+photos/ })).toBeVisible();
  await page.locator(".fan-find").click();
  await expect(page).toHaveURL(/\/f\/festival-a\/find-photos$/);
  await expect(page.getByRole("heading", { name: "Before your selfie" })).toBeVisible();
  await page.goto("/f/nonexistent-festival");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("This festival is not here");
});

test("organizer can sign in, reopen a workspace and sign out", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/auth\/login$/);
  await page.getByLabel("Email").fill(SEED.emails.organizerA);
  await page.getByLabel("Password").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/account$/);
  await page.getByRole("link", { name: "Organizer →" }).click();
  await expect(page.getByRole("heading", { name: "Festivals" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Festival A (seed)" })).toBeVisible();
  await page.goto("/account");
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/auth\/login$/);
  await page.goto("/organizer");
  await expect(page.getByRole("main").getByRole("link", { name: "Log in" })).toBeVisible();
});

test("guest upload, moderation and artist favorites use the real stack", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(85_000);
  const organizer = await token(request, SEED.emails.organizerA);
  const admin = await token(request, SEED.emails.superadmin);
  const slug = `e2e-${randomUUID().slice(0, 8)}`;
  const now = Date.now();
  const created = await request.post("/api/v1/festivals", {
    headers: { authorization: `Bearer ${admin}` },
    data: {
      name: "Festival E2E",
      slug,
      timezone: "UTC",
      startsAt: new Date(now - 3600000).toISOString(),
      endsAt: new Date(now + 3600000).toISOString(),
      organizerUserId: SEED.users.organizerA,
    },
  });
  expect(created.status()).toBe(201);
  const { id } = (await created.json()) as { id: string };
  const headers = { authorization: `Bearer ${organizer}` };
  const zone = await request.post(`/api/v1/festivals/${id}/zones`, {
    headers,
    data: {
      kind: "FESTIVAL_BOUNDARY",
      name: "Festival",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [26, 44.3],
            [26.2, 44.3],
            [26.2, 44.5],
            [26, 44.5],
            [26, 44.3],
          ],
        ],
      },
    },
  });
  expect(zone.ok()).toBe(true);
  const stageZone = await request.post(`/api/v1/festivals/${id}/zones`, {
    headers,
    data: {
      kind: "STAGE",
      name: "Scenă",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [26.08, 44.38],
            [26.12, 44.38],
            [26.12, 44.42],
            [26.08, 44.42],
            [26.08, 44.38],
          ],
        ],
      },
    },
  });
  expect(stageZone.ok()).toBe(true);
  const stage = await request.post(`/api/v1/festivals/${id}/stages`, {
    headers,
    data: { name: "Scena test", zoneId: ((await stageZone.json()) as { id: string }).id },
  });
  expect(stage.ok()).toBe(true);
  const artist = await request.post(`/api/v1/festivals/${id}/artists`, {
    headers,
    data: { name: "Artist E2E" },
  });
  expect(artist.ok()).toBe(true);
  const { artistId } = (await artist.json()) as { artistId: string };
  const performance = await request.post(`/api/v1/festivals/${id}/performances`, {
    headers,
    data: {
      stageId: ((await stage.json()) as { id: string }).id,
      artistId,
      startsAt: new Date(now - 900000).toISOString(),
      endsAt: new Date(now + 900000).toISOString(),
    },
  });
  expect(performance.ok()).toBe(true);
  const invite = await request.post(`/api/v1/festivals/${id}/invitations`, {
    headers,
    data: { email: SEED.emails.artistA, role: "ARTIST", artistId },
  });
  expect(invite.ok()).toBe(true);
  const { invitationToken } = (await invite.json()) as { invitationToken: string };
  expect((await request.post(`/api/v1/festivals/${id}/publish`, { headers })).ok()).toBe(true);
  await page.goto(`/f/${slug}/upload`);
  const exif = {
    dateTimeOriginal: new Date(now).toISOString().slice(0, 19).replace("T", " "),
    offsetTimeOriginal: "+00:00",
  };
  const images = await Promise.all(
    [
      { name: "needs-review.jpg", gps: undefined },
      { name: "inside.jpg", gps: { longitude: 26.1, latitude: 44.4 } },
      { name: "outside.jpg", gps: { longitude: 25.5, latitude: 44.4 } },
    ].map(async ({ name, gps }, index) => ({
      name,
      mimeType: "image/jpeg",
      buffer: Buffer.from(await syntheticJpeg({ seed: (now % 10000) + index, exif: { ...exif, gps } })),
    })),
  );
  await page.getByLabel("Choose photos").setInputFiles(images);
  await expect(page.getByRole("button", { name: /, selected \d$/ })).toHaveCount(3);
  await page.getByLabel("Artists may repost").check();
  await page.getByLabel("I may share these photos").check();
  let transfers = 0;
  let batches = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/photos/uploads")) batches++;
  });
  await page.route("**/storage/v1/**", async (route) => {
    if (route.request().method() === "PUT" && ++transfers === 2) await route.abort();
    else await route.continue();
  });
  const startUpload = page.getByRole("button", { name: "Upload 3 photos" });
  await startUpload.click();
  await expect(page.getByText(/Upload interrupted/)).toBeVisible();
  await startUpload.click();

  await expect(page.getByText("are live now")).toBeVisible({ timeout: 35000 });
  expect(transfers).toBe(4);
  expect(batches).toBe(1);
  await expect(page.getByRole("heading", { name: "3 photos" })).toBeVisible();
  await page.goto(`/f/${slug}/photos`);
  await expect(page.getByRole("img", { name: "Festival photo", exact: true })).toHaveCount(3, {
    timeout: 10000,
  });
  const context = await browser.newContext();
  try {
    const organizerPage = await context.newPage();
    await login(organizerPage, SEED.emails.organizerA);
    await organizerPage.goto(`/organizer/festivals/${id}/photos`);
    await organizerPage.getByRole("link", { name: "Upload photos", exact: true }).click();
    await expect(organizerPage.getByRole("heading", { name: "Upload photos" })).toBeVisible();
  } finally {
    await context.close();
  }
  if (process.env.FEATURE_FACE_SEARCH_ENABLED === "true" && process.env.FACE_PROVIDER === "mock") {
    const list = await request.get(`/api/v1/organizer/festivals/${id}/photos`, { headers });
    const { items } = (await list.json()) as { items: { photoId: string }[] };
    const photoId = items[0]?.photoId;
    if (!photoId) throw new Error("Missing synthetic upload");
    const grant = await request.put(`/api/v1/organizer/festivals/${id}/photos/${photoId}/discovery`, {
      headers,
      data: {
        eligible: true,
        rightsConfirmed: true,
        allowDownload: true,
        audience: [],
        publicMatching: true,
      },
    });
    expect(grant.ok()).toBe(true);
    // Searches are snapshots. Wait for the worker rather than racing the face index.
    const dbUrl = process.env.SUPABASE_URL;
    const dbKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!dbUrl || !dbKey) throw new Error("Missing local test database configuration");
    const db = createClient<Database>(dbUrl, dbKey);
    await expect
      .poll(
        async () => {
          const { data, error } = await db
            .from("photos")
            .select("face_index_status")
            .eq("id", photoId)
            .single();
          if (error) throw error;
          return data.face_index_status;
        },
        { timeout: 35000 },
      )
      .toBe("INDEXED");
    const display = await request.post(`/api/v1/festivals/${id}/photos/${photoId}/download`, { headers });
    const image = await request.get(((await display.json()) as { url: string }).url);
    expect(image.ok()).toBe(true);
    const fanContext = await browser.newContext();
    try {
      const viewer = await fanContext.newPage();
      // A fresh browser has no account session.
      await viewer.goto(`/f/${slug}/find-photos`);
      await viewer.getByRole("button", { name: "I agree, continue" }).click();
      await expect(viewer).toHaveURL(new RegExp(`/f/${slug}/find-photos/selfie$`));
      await viewer
        .getByLabel("Upload a selfie")
        .setInputFiles({ name: "synthetic.jpg", mimeType: "image/jpeg", buffer: await image.body() });
      await expect(viewer.getByRole("heading", { name: "1 photo of you" })).toBeVisible({
        timeout: 18000,
      });
      await viewer.getByRole("button", { name: "Select photos" }).click();
      await viewer.getByRole("button", { name: "Festival photo of you" }).click();
      await viewer.getByRole("button", { name: "Continue with 1" }).click();
      const download = viewer.waitForEvent("download");
      await viewer.getByRole("button", { name: "Download ZIP" }).click({ timeout: 18000 });
      const archive = await download;
      expect(archive.suggestedFilename()).toBe("FestivalLens-" + slug + ".zip");
      const entries = unzipSync(await readFile(await archive.path()));
      expect(Object.keys(entries)).toEqual(["festival-photo-001.jpg"]);
      expect(Buffer.from(entries["festival-photo-001.jpg"] ?? []).equals(await image.body())).toBe(true);
      await viewer.goto(`/f/${slug}/find-photos/privacy`);
      viewer.once("dialog", (dialog) => dialog.accept());
      await viewer.getByRole("button", { name: "Delete my face search" }).click();
      await expect(viewer.getByText("Your face search was deleted.")).toBeVisible();
    } finally {
      await fanContext.close();
    }
  }
  const artistContext = await browser.newContext();
  try {
    const portal = await artistContext.newPage();
    await login(portal, SEED.emails.artistA);
    await portal.goto(`/invite#token=${encodeURIComponent(invitationToken)}`);
    await portal.getByRole("button", { name: "Accept invite" }).click();
    await expect(portal).toHaveURL(new RegExp(`/artist\\?artist=${artistId}$`));
    await expect(portal.getByRole("heading", { name: "Your show", exact: true })).toBeVisible();
    await expect(portal.getByRole("img", { name: "Photo from your show" }).first()).toBeVisible();
    await portal.getByRole("link", { name: "Pick favorites" }).click();
    await expect(portal.getByRole("heading", { name: "Pick favorites" })).toBeVisible();
    await portal.getByRole("button", { name: "Photo 1", exact: true }).click();
    await expect(portal.getByText("1 selected")).toBeVisible();
    await portal.getByRole("switch", { name: /Show on festival page/ }).check();
    await portal.getByRole("button", { name: "Save favorites" }).click();
    await expect(portal).toHaveURL(new RegExp(`/artist/favorites\\?artist=${artistId}$`));
    await expect(portal.getByRole("heading", { name: "1 favorite" })).toBeVisible();
    await expect(portal.getByRole("button", { name: "Download 1 photo" })).toBeVisible();
  } finally {
    await artistContext.close();
  }
});

test("platform admin creates a festival and can see it in the directory", async ({ page }) => {
  await login(page, SEED.emails.superadmin);
  await page.getByRole("link", { name: "Platform admin" }).click();
  const form = page.getByRole("heading", { name: "Add a festival" }).locator("..");
  const slug = `e2e-admin-${randomUUID().slice(0, 8)}`;
  await form.getByLabel("Name").fill(slug);
  await form.getByLabel("Public code").fill(slug);
  await form.getByLabel("IANA time zone").fill("UTC");
  await form.getByLabel("Starts (browser time)").fill("2027-06-10T12:00");
  await form.getByLabel("Ends (browser time)").fill("2027-06-11T12:00");
  await form.getByLabel("Organizer account ID").fill(SEED.users.organizerA);
  await form.getByRole("button", { name: "Create festival" }).click();
  await expect(page.getByRole("heading", { name: slug, exact: true })).toBeVisible();
});

test("brand owner publishes a challenge and redeems the earned reward", async ({
  page,
  browser,
  request,
}) => {
  test.setTimeout(100_000);
  const now = Date.now();
  const admin = await token(request, SEED.emails.superadmin);
  const organizer = await token(request, SEED.emails.organizerA);
  const slug = `e2e-challenge-${randomUUID().slice(0, 8)}`;
  const response = await request.post("/api/v1/festivals", {
    headers: { authorization: `Bearer ${admin}` },
    data: {
      name: "Festival Challenge E2E",
      slug,
      timezone: "UTC",
      startsAt: new Date(now - 7200000).toISOString(),
      endsAt: new Date(now + 7200000).toISOString(),
      organizerUserId: SEED.users.organizerA,
    },
  });
  expect(response.status()).toBe(201);
  const { id } = (await response.json()) as { id: string };
  const zone = await request.post(`/api/v1/festivals/${id}/zones`, {
    headers: { authorization: `Bearer ${organizer}` },
    data: {
      kind: "FESTIVAL_BOUNDARY",
      name: "Festival",
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [26, 44.3],
            [26.2, 44.3],
            [26.2, 44.5],
            [26, 44.5],
            [26, 44.3],
          ],
        ],
      },
    },
  });
  expect(zone.ok()).toBe(true);
  expect(
    (
      await request.post(`/api/v1/festivals/${id}/publish`, {
        headers: { authorization: `Bearer ${organizer}` },
      })
    ).ok(),
  ).toBe(true);
  await login(page, SEED.emails.organizerA);
  await page.goto(`/organizer/festivals/${id}/partners`);
  const name = `Brand E2E ${randomUUID().slice(0, 8)}`;
  await page.getByRole("button", { name: "Add brand", exact: true }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name").fill(name);
  await form.getByLabel("Brand code").fill(name.toLowerCase().replaceAll(" ", "-"));
  await form.getByRole("button", { name: "Add brand" }).click();
  await form.getByText("Operation complete.").waitFor();
  await form.getByRole("button", { name: "Close" }).click();
  const brand = page.locator(".rows .panel").filter({ hasText: name }).first();
  await expect(brand).toBeVisible();
  const href = await brand.getByRole("link", { name: "Brand workspace" }).getAttribute("href");
  expect(href).toMatch(/^\/brand\//);
  await page.goto(`${href ?? ""}/settings`);
  const invite = page.getByRole("heading", { name: "Invite a member" }).locator("..");
  await invite.getByLabel("Email").fill(SEED.emails.brandA);
  await invite.getByLabel("Role").selectOption("OWNER");
  const responsePromise = page.waitForResponse(
    (item) => item.url().endsWith("/invitations") && item.request().method() === "POST",
  );
  await invite.getByRole("button", { name: "Create invitation" }).click();
  const invited = await responsePromise;
  expect(invited.status()).toBe(201);
  const { invitationToken } = (await invited.json()) as { invitationToken: string };
  const ctx = await browser.newContext({ timezoneId: "UTC" });
  try {
    const owner = await ctx.newPage();
    await login(owner, SEED.emails.brandA);
    await owner.goto(`/invite#token=${encodeURIComponent(invitationToken)}`);
    await owner.getByRole("button", { name: "Accept invite" }).click();
    await expect(owner).toHaveURL(/\/brand\/[0-9a-f-]{36}$/);
    await owner.goto(`${href ?? ""}/challenges`);
    await expect(owner.getByRole("button", { name: /Product Photo/i })).toBeVisible();
    await owner.getByRole("button", { name: /Blank challenge/i }).click();
    const draft = owner.getByRole("heading", { name: "New challenge" }).locator("..");
    const title = `Challenge ${slug}`;
    await draft.getByLabel("Festival ID").fill(id);
    await draft.getByLabel("Title", { exact: true }).fill(title);
    await draft.getByLabel("Public code").fill(slug);
    await draft.getByLabel("Description", { exact: true }).fill("Încarcă o fotografie de la festival.");
    await draft.getByLabel("Starts (browser time)").fill(new Date(now - 3600000).toISOString().slice(0, 16));
    await draft.getByLabel("Ends (browser time)").fill(new Date(now + 3600000).toISOString().slice(0, 16));
    await draft.getByLabel("Rule type").selectOption("required_product");
    await draft.getByRole("button", { name: "Add rule" }).click();
    await draft.getByRole("textbox", { name: "Product name", exact: true }).fill("Fizzy");
    await draft.getByRole("button", { name: "Create draft" }).click();
    const card = owner.locator(".rows .panel").filter({ hasText: title }).first();
    await expect(card).toBeVisible();
    await card.getByRole("link", { name: "Open" }).click();
    const reward = owner.getByRole("heading", { name: "Reward", exact: true }).locator("..");
    const rewardTitle = `Bilet ${slug}`;
    await reward.getByLabel("Title", { exact: true }).fill(rewardTitle);
    await reward.getByLabel("Total stock").fill("2");
    await reward.getByRole("button", { name: "Save reward" }).click();
    await expect(reward.getByText("Operation complete.")).toBeVisible();
    const transition = owner.getByRole("heading", { name: "Publishing and rules" }).locator("..");
    await transition.getByRole("combobox", { name: "Status", exact: true }).selectOption("ACTIVE");
    await transition.getByRole("button", { name: "Change status" }).click();
    await expect(transition.getByText("Operation complete.")).toBeVisible();

    const fanContext = await browser.newContext({
      timezoneId: "UTC",
      permissions: ["geolocation"],
      geolocation: { latitude: 43, longitude: 26.1, accuracy: 5 },
    });
    try {
      const fan = await fanContext.newPage();
      await fan.goto(`/f/${slug}/challenges`);
      await fan.getByRole("link", { name: new RegExp(title) }).click({ timeout: 15_000 });
      await expect(fan.getByRole("heading", { name: title, exact: true })).toBeVisible();
      await fan.getByRole("button", { name: "Join challenge" }).click();
      await fan.getByRole("link", { name: "Log in with email" }).click();
      await fan.getByLabel("Email").fill(SEED.emails.fan);
      await fan.getByLabel("Password").fill(SEED_PASSWORD);
      await fan.getByRole("button", { name: "Log in" }).click();
      await expect(fan).toHaveURL(new RegExp("/f/" + slug + "/challenges/[^/]+/snap$"));
      const entry = async () => ({
        name: "entry.jpg",
        mimeType: "image/jpeg",
        buffer: Buffer.from(
          await syntheticJpeg({
            seed: now % 9999,
            exif: {
              dateTimeOriginal: new Date(now).toISOString().slice(0, 19).replace("T", " "),
              offsetTimeOriginal: "+00:00",
            },
          }),
        ),
      });
      const choose = async () => {
        await expect(fan.getByRole("heading", { name: "We can’t open your camera" })).toBeVisible();
        const opened = fan.waitForEvent("filechooser");
        await fan.locator("button", { hasText: "Choose a photo" }).click();
        await (await opened).setFiles(await entry());
      };
      // The headless fan has no camera, so the photo comes from "Choose a photo".
      await fanContext.setGeolocation({ latitude: 44.4, longitude: 26.1, accuracy: 100 });
      await choose();
      await expect(fan.getByText(/not precise enough/)).toBeVisible();
      await fanContext.setGeolocation({ latitude: 43, longitude: 26.1, accuracy: 5 });
      await choose();
      await expect(fan.getByRole("heading", { name: "You are outside the challenge zone" })).toBeVisible();
      await fanContext.setGeolocation({ latitude: 44.4, longitude: 26.1, accuracy: 5 });
      await fan.getByRole("button", { name: "Try again" }).click();
      await choose();
      await expect(fan).toHaveURL(/\/check\/[0-9a-f-]+$/);
      await expect(fan.getByRole("heading", { name: "Reward unlocked" })).toBeVisible({ timeout: 25_000 });
      await expect(fan.getByRole("heading", { name: rewardTitle })).toBeVisible();
      await expect(fan.getByLabel("Reward code")).not.toHaveText("…");
      const code = await fan.getByLabel("Reward code").innerText();
      await owner.goto(`${href ?? ""}/redeem`);
      await expect(owner.getByRole("heading", { name: "Validate reward" })).toBeVisible();
      const typeCode = async () => {
        // Headless Chromium usually has no BarcodeDetector, so the form is already open.
        if (!(await owner.getByLabel("Reward code").isVisible()))
          await owner.getByRole("button", { name: "Type the code instead" }).click();
        await owner.getByLabel("Reward code").fill(code);
        await owner.getByRole("button", { name: "Check", exact: true }).click();
        await owner.getByRole("button", { name: "Mark as used" }).click();
      };
      await typeCode();
      await expect(owner.getByText("Marked as used")).toBeVisible();
      await expect(owner.getByRole("heading", { name: rewardTitle })).toBeVisible();
      await owner.getByRole("button", { name: "Next code" }).click();
      await typeCode();
      await expect(owner.getByRole("heading", { name: "This code was already used." })).toBeVisible();
      await owner.goto(`${href ?? ""}/reports`);
      await owner.getByLabel("Format").selectOption("REPORT_CSV");
      await owner.getByLabel("Festival ID").fill(id);
      await owner.getByRole("button", { name: "Request export" }).click();
      await owner.getByRole("button", { name: "View export" }).first().click();
      await expect(owner.getByRole("link", { name: "Download export" })).toBeVisible({ timeout: 25_000 });
    } finally {
      await fanContext.close().catch(() => undefined);
    }
  } finally {
    await ctx.close().catch(() => undefined);
  }
});
