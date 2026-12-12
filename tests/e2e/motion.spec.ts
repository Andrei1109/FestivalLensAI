import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 800 } });

test("intro can be skipped, forward navigation animates and back keeps the home usable", async ({ page }) => {
  await page.goto("/f/festival-a");
  const intro = page.getByRole("button", { name: "Skip introduction" });
  await intro.click();
  await expect(intro).toBeHidden();
  await page.locator(".fan-find").click();
  await expect(page.locator(".fan-wipe")).toHaveText(/Privacy/);
  await expect(page.locator(".fan-wipe")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "I agree, continue" })).toBeVisible();
  await page.goBack();
  await expect(page.locator(".fan-find")).toBeVisible();
  await expect(intro).toBeHidden();
});
test("reduced motion keeps the demo and Section 1 header geometry without overlays", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/f/festival-a");
  await expect(page.locator(".fan-header")).toHaveCSS("height", "86px");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".fan-header")).toHaveCSS("height", "130px");
  await expect(page.locator(".fan-intro")).toBeHidden();
  await page.locator(".fan-find").click();
  await expect(page.getByRole("button", { name: "I agree, continue" })).toBeVisible();
  await expect(page.locator(".fan-wipe")).toHaveCount(0);
});
