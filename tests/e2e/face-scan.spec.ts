import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { SEED, SEED_PASSWORD } from "../fixtures/seed-ids";

/**
 * Live face scan with a fake camera. Needs FACE_SCAN_Y4M (a video of one synthetic person turning the
 * head both ways), FEATURE_FACE_SEARCH_ENABLED=true and a real face provider on the server, plus the
 * Inngest dev server. Skipped otherwise. Only synthetic, AI-generated faces may be used.
 * MediaPipe assets are served locally so the test does not depend on the CDN: the WASM files from
 * node_modules and the model from FACE_SCAN_MODEL (a downloaded face_landmarker.task), when set.
 */
const wasmDir = join("node_modules", "@mediapipe", "tasks-vision", "wasm");
test.skip(!process.env.FACE_SCAN_Y4M, "FACE_SCAN_Y4M is not set");

test("guided live scan captures five poses and completes the search", async ({ page }) => {
  test.setTimeout(150_000);
  await page.route("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@*/wasm/*", (route) => {
    const name = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    return route.fulfill({
      body: readFileSync(join(wasmDir, name)),
      contentType: name.endsWith(".wasm") ? "application/wasm" : "text/javascript",
    });
  });
  const model = process.env.FACE_SCAN_MODEL;
  if (model) {
    await page.route("https://storage.googleapis.com/mediapipe-models/**", (route) =>
      route.fulfill({ body: readFileSync(model), contentType: "application/octet-stream" }),
    );
  }
  await page.goto("/auth/login");
  await page.getByLabel("E-mail").fill(SEED.emails.fan);
  await page.getByLabel("Parolă").fill(SEED_PASSWORD);
  await page.getByRole("button", { name: "Intră în cont" }).click();
  await expect(page).toHaveURL(/\/account$/);

  await page.goto(`/f/${SEED.festivals.a}/find-photos`);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Scanează fața cu camera" }).click();
  await expect(page.getByLabel(/Cadre capturate: 0 din 5/)).toBeVisible();
  // Each pose must hold for a few video frames; the fake camera loops every 12 s. The scan view closes
  // after the fifth frame, then the search runs on the server (consistency check + matching).
  await expect(page.getByText("Procesat")).toBeVisible({ timeout: 135_000 });
  await expect(page.getByText(/INVALID_SELFIE|INCONSISTENT_SCAN|Eșuat/)).toHaveCount(0);
});
