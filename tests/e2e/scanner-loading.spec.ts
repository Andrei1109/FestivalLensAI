import { chromium, expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

type CameraWindow = Window & { cameraTracks?: MediaStreamTrack[]; allowCamera?: () => void };
async function openCamera(page: Page, baseURL: string | undefined) {
  await page.goto(`${baseURL ?? ""}/f/festival-a/find-photos`);
  await page.getByRole("button", { name: "I agree, continue" }).click();
  await expect(page).toHaveURL(/\/find-photos\/selfie$/);
}
async function rememberTracks(page: Page, late = false) {
  await page.addInitScript((delay) => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const stream = await original(constraints);
      (window as CameraWindow).cameraTracks = stream.getTracks();
      if (delay)
        await new Promise<void>((resolve) => {
          (window as CameraWindow).allowCamera = resolve;
        });
      return stream;
    };
  }, late);
}
async function chooseUpload(page: Page, name: string) {
  const chooser = page.waitForEvent("filechooser");
  await page.locator("button", { hasText: name }).click();
  expect((await chooser).isMultiple()).toBe(false);
}
async function stopped(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as CameraWindow).cameraTracks?.every((track) => track.readyState === "ended"),
      ),
    )
    .toBe(true);
}

for (const state of ["ready", "denied", "missing", "occupied", "blank", "late", "disconnected"]) {
  test(`native camera ${state}`, async ({ baseURL }) => {
    const browser = await chromium.launch({
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    });
    const page = await browser.newPage({ permissions: ["camera"] });
    try {
      let modelRequests = 0;
      await page.route("**/face-scan/**", async (route) => {
        modelRequests++;
        await route.abort();
      });
      await rememberTracks(page, state === "late");
      if (["denied", "missing", "occupied"].includes(state)) {
        await page.addInitScript(
          (name) => {
            navigator.mediaDevices.getUserMedia = () =>
              Promise.reject(new DOMException("Camera unavailable", name));
          },
          state === "denied" ? "NotAllowedError" : state === "missing" ? "NotFoundError" : "NotReadableError",
        );
      }
      if (state === "blank") {
        await page.clock.install();
        await page.addInitScript(() => {
          HTMLMediaElement.prototype.play = () => new Promise<void>(() => {});
          Object.defineProperty(HTMLMediaElement.prototype, "srcObject", {
            configurable: true,
            get: () => null,
            set: () => {},
          });
        });
      }
      await openCamera(page, baseURL);
      const capture = page.getByRole("button", { name: "Take selfie" });
      if (state === "ready" || state === "disconnected") {
        await expect(capture).toBeEnabled({ timeout: 5000 });
        if (state === "disconnected") {
          await page.evaluate(() =>
            (window as CameraWindow).cameraTracks?.[0]?.dispatchEvent(new Event("ended")),
          );
          await expect(page.getByText("The camera was disconnected. Try again.")).toBeVisible();
          await stopped(page);
          await page.getByRole("button", { name: "Try again" }).click();
          await expect(capture).toBeEnabled({ timeout: 5000 });
        }
        await chooseUpload(page, "Upload instead");
        await stopped(page);
        await expect(page.getByRole("button", { name: "Turn camera on" })).toBeEnabled();
      } else if (state === "late") {
        await expect
          .poll(() => page.evaluate(() => Boolean((window as CameraWindow).allowCamera)))
          .toBe(true);
        await expect(capture).toBeDisabled();
        await chooseUpload(page, "Upload instead");
        await page.evaluate(() => (window as CameraWindow).allowCamera?.());
        await stopped(page);
      } else {
        if (state === "blank") {
          await expect
            .poll(() => page.evaluate(() => Boolean((window as CameraWindow).cameraTracks?.length)))
            .toBe(true);
          await page.clock.fastForward(5100);
          await expect(page.getByText("The camera is not sending a picture. Try again.")).toBeVisible();
          await stopped(page);
        } else {
          await expect(
            page.getByText(
              state === "denied"
                ? "Allow camera access in your browser settings, then try again, or upload a selfie."
                : state === "missing"
                  ? "We couldn’t find a camera on this device. Upload a selfie instead."
                  : "Another app is using the camera. Close it and try again.",
            ),
          ).toBeVisible();
        }
        await expect(page.getByRole("heading", { name: "We can’t open your camera" })).toBeVisible();
        await expect(capture).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
        await chooseUpload(page, "Upload a selfie");
      }
      expect(modelRequests).toBe(0);
    } finally {
      await browser.close();
    }
  });
}

test("guest camera capture submits once and completes the real search pipeline", async ({ baseURL }) => {
  const browser = await chromium.launch({
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
  });
  const page = await browser.newPage({ permissions: ["camera"] });
  try {
    await rememberTracks(page);
    let releaseResults: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      releaseResults = resolve;
    });
    await page.route("**/face-searches/*/results?*", async (route) => {
      await gate;
      await route.continue();
    });
    let creates = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/face-searches")) creates++;
    });
    await openCamera(page, baseURL);
    const capture = page.getByRole("button", { name: "Take selfie" });
    await expect(capture).toBeEnabled({ timeout: 5000 });
    const created = page.waitForRequest(
      (request) => request.method() === "POST" && request.url().endsWith("/face-searches"),
    );
    await capture.evaluate((button) => {
      (button as HTMLButtonElement).click();
      (button as HTMLButtonElement).click();
    });
    expect(((await created).postDataJSON() as { frames: number }).frames).toBe(1);
    await stopped(page);
    await expect(page.getByRole("heading", { name: "Finding your photos" })).toBeVisible();
    await expect
      .poll(() =>
        page
          .locator(".scan-print img")
          .evaluateAll((nodes) =>
            nodes.some(
              (n) => n instanceof HTMLImageElement && n.src.startsWith("blob:") && n.naturalWidth > 0,
            ),
          ),
      )
      .toBe(true);
    await expect(page.getByText("Getting your gallery ready…")).toBeVisible({ timeout: 30000 });
    await expect(page.locator(".scan-print img")).toHaveAttribute("src", /^blob:/);
    releaseResults();
    // The fake camera shows no real face, so the server ends in "no photos" or "try that again".
    const finished = page.getByRole("heading", {
      name: /^(No photos yet|No photos found|Try that again|\d+ photos? of you)$/,
    });
    await expect(finished).toBeVisible({ timeout: 45000 });
    expect(creates).toBe(1);
    await page.getByRole("link", { name: "Take another selfie" }).click();
    await expect(capture).toBeEnabled();
    await page.goBack();
    await expect(finished).toBeVisible();
    await page.reload();
    await expect(finished).toBeVisible({ timeout: 10000 });
  } finally {
    await browser.close();
  }
});

test("large picker selfie retries completion without another transfer or a false empty gallery", async ({
  page,
  baseURL,
}) => {
  const sharp = (await import("sharp")).default;
  const buffer = await sharp({ create: { width: 3200, height: 2000, channels: 3, background: "#ff4db3" } })
    .png()
    .toBuffer();
  let puts = 0,
    completes = 0;
  const transfers: (Buffer | null)[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT") {
      puts++;
      transfers.push(r.postDataBuffer());
    }
  });
  await page.route("**/face-searches/*/complete", async (route) => {
    if (++completes === 1) await route.abort();
    else await route.continue();
  });
  await openCamera(page, baseURL);
  await page.getByLabel("Upload a selfie").setInputFiles({ name: "test.png", mimeType: "image/png", buffer });
  await expect(page.getByText("Upload paused")).toBeVisible();
  expect(puts).toBe(1);
  const sent = transfers[0];
  if (!sent) throw new Error("Missing transfer");
  const metadata = await sharp(sent).metadata();
  expect(metadata.width).toBe(3200);
  expect(sent.equals(buffer)).toBe(true);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(
    page.getByRole("heading", { name: /No photos|Try that again|[1-9]\d* photos? of you/ }),
  ).toBeVisible({ timeout: 45000 });
  expect(puts).toBe(1);
  expect(completes).toBe(2);
  await expect(page.getByRole("link", { name: "Take another selfie" })).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Upload a selfie" }).click();
  await (await chooser).setFiles({ name: "retry.png", mimeType: "image/png", buffer });
  await expect.poll(() => completes, { timeout: 15000 }).toBe(3);
  await expect(page).toHaveURL(/\/find-photos$/);
  expect(puts).toBe(2);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/selfie$/);
});
