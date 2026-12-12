import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

if (existsSync(".env.local")) loadEnvFile(".env.local");
const supabase = process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL) : undefined;
if (
  process.env.APP_ENV !== "local" ||
  process.env.IMAGE_VALIDATION_PROVIDER !== "mock" ||
  !supabase ||
  !["127.0.0.1", "localhost", "[::1]"].includes(supabase.hostname)
) {
  throw new Error("Browser tests require local Supabase, APP_ENV=local and mock image validation.");
}

// E2E_PORT keeps the browser tests off a dev server already running on 3000 (for example pnpm dev:staging).
const port = process.env.E2E_PORT ?? "3000";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    ...devices["Desktop Chrome"],
    // E2E_CHANNEL=chrome uses the installed Google Chrome instead of the downloaded Chromium.
    ...(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {}),
    trace: "off",
  },
  projects: [{ name: "app" }],
  webServer: {
    command:
      process.env.FESTIVALLENS_E2E_PRODUCTION_BUILD === "1"
        ? `pnpm start --port ${port}`
        : `pnpm dev --port ${port}`,
    url: `http://localhost:${port}/api/v1/ready`,
    reuseExistingServer: !process.env.CI,
  },
});
