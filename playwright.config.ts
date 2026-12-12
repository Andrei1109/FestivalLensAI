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

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  use: { baseURL: "http://localhost:3000", ...devices["Desktop Chrome"], trace: "off" },
  webServer: {
    command: process.env.FESTIVALLENS_E2E_PRODUCTION_BUILD === "1" ? "pnpm start" : "pnpm dev",
    url: "http://localhost:3000/api/v1/ready",
    reuseExistingServer: !process.env.CI,
  },
});
