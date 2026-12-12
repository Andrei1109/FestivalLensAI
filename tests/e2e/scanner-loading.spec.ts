import { chromium, expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

type CameraWindow = Window & { cameraTracks?: MediaStreamTrack[]; allowCamera?: () => void };
async function openCamera(page: Page, baseURL: string | undefined) {
  await page.goto(`${baseURL ?? ""}/f/festival-a/find-photos`);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Fă un selfie cu camera" }).click();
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
      const capture = page.getByRole("button", { name: "Fotografiază și caută" });
      if (state === "ready" || state === "disconnected") {
        await expect(capture).toBeEnabled({ timeout: 5000 });
        if (state === "disconnected") {
          await page.evaluate(() =>
            (window as CameraWindow).cameraTracks?.[0]?.dispatchEvent(new Event("ended")),
          );
          await expect(page.getByText("Camera s-a deconectat. Poți încerca din nou.")).toBeVisible();
          await stopped(page);
          await page.getByRole("button", { name: "Repornește camera" }).click();
          await expect(capture).toBeEnabled({ timeout: 5000 });
        }
        await page.getByRole("button", { name: "Încarcă o fotografie" }).click();
        await stopped(page);
      } else if (state === "late") {
        await expect
          .poll(() => page.evaluate(() => Boolean((window as CameraWindow).allowCamera)))
          .toBe(true);
        await expect(capture).toBeDisabled();
        await page.getByRole("button", { name: "Încarcă o fotografie" }).click();
        await page.evaluate(() => (window as CameraWindow).allowCamera?.());
        await stopped(page);
      } else {
        if (state === "blank") {
          await expect
            .poll(() => page.evaluate(() => Boolean((window as CameraWindow).cameraTracks?.length)))
            .toBe(true);
          await page.clock.fastForward(5100);
          await expect(page.getByText("Camera nu trimite imagine. Poți încerca din nou.")).toBeVisible();
          await stopped(page);
        } else {
          await expect(
            page.getByText(
              state === "denied"
                ? "Permite accesul la cameră în browser sau încarcă o fotografie."
                : state === "missing"
                  ? "Nu am găsit o cameră. Încarcă o fotografie."
                  : "Camera este folosită de altă aplicație. Închide aplicația și încearcă din nou.",
            ),
          ).toBeVisible();
        }
        await expect(capture).toBeDisabled();
        await expect(page.getByRole("button", { name: "Repornește camera" })).toBeVisible();
        await page.getByRole("button", { name: "Încarcă o fotografie" }).click();
      }
      await expect(page.getByLabel("Alege fotografia de referință")).toBeVisible();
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
    let creates = 0;
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().endsWith("/face-searches")) creates++;
    });
    await openCamera(page, baseURL);
    const capture = page.getByRole("button", { name: "Fotografiază și caută" });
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
    await expect(page.getByText("Procesat", { exact: true })).toBeVisible({ timeout: 45000 });
    await expect(page.getByRole("button", { name: /Retrage consimțământul/ })).toBeVisible();
    expect(creates).toBe(1);
    await page.reload();
    await expect(page.getByText("Procesat", { exact: true })).toBeVisible({ timeout: 10000 });
  } finally {
    await browser.close();
  }
});
