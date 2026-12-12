import { chromium, expect, test } from "@playwright/test";

for (const state of ["ready", "parallel", "missing", "stalled"]) {
  const unavailable = state === "missing" || state === "stalled";
  test(`scanner startup ${state}`, async ({ baseURL }) => {
    const browser = await chromium.launch({
      args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"],
    });
    const context = await browser.newContext({ permissions: ["camera"] });
    const page = await context.newPage();
    try {
      if (state === "parallel") {
        // The model cannot finish until the WASM request starts: sequential loading fails here.
        const wasm = page.waitForRequest((request) => request.url().endsWith(".wasm"), { timeout: 15000 });
        await page.route("**/face-scan/face_landmarker.task", async (route) => {
          await wasm;
          await route.continue();
        });
      }
      if (state === "missing")
        await page.route("**/face-scan/face_landmarker.task", (route) =>
          route.fulfill({ status: 503, body: "Unavailable" }),
        );
      if (state === "stalled") {
        await page.clock.install();
        await page.route("**/face-scan/face_landmarker.task", () => {});
      }
      await page.goto(`${baseURL ?? ""}/f/festival-a/find-photos`);
      await page.getByRole("checkbox").check();
      await page.getByRole("button", { name: "Scanează fața cu camera" }).click();
      if (state === "stalled") {
        await expect(page.getByText("Se încarcă modelul de scanare…")).toBeVisible({ timeout: 30000 });
        await page.clock.fastForward(91000);
      }
      if (unavailable) {
        await expect(
          page.getByText(
            state === "stalled"
              ? "Încărcarea scanerului durează prea mult. Poți continua cu un selfie încărcat din telefon."
              : "Modelul de scanare nu este disponibil. Încarcă un selfie din telefon.",
          ),
        ).toBeVisible({ timeout: 30000 });
        const stopped = await page
          .locator("video")
          .evaluate(
            (video) =>
              (video as HTMLVideoElement).srcObject instanceof MediaStream &&
              ((video as HTMLVideoElement).srcObject as MediaStream)
                .getTracks()
                .every((t) => t.readyState === "ended"),
          );
        expect(stopped).toBe(true);
        await page.getByRole("button", { name: "Încarcă un selfie din telefon" }).click();
        await expect(page.getByLabel("Alege fotografia de referință")).toBeVisible();
      } else {
        await expect(page.getByText("Privește drept în cameră")).toBeVisible({ timeout: 45000 });
      }
    } finally {
      await context.close();
      await browser.close();
    }
  });
}
