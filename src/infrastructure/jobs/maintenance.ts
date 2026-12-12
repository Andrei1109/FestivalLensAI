import { serviceDb } from "@/infrastructure/supabase/clients";
import { logger } from "@/shared/logging/logger";
import { inngest } from "./client";

/** Hourly housekeeping owned by the core platform. Idempotent. */
export const platformMaintenance = inngest.createFunction(
  { id: "platform-maintenance", retries: 3, concurrency: 1, triggers: [{ cron: "TZ=UTC 7 * * * *" }] },
  async ({ step }) => {
    const rateLimitRows = await step.run("rate-limit-cleanup", async () => {
      const { data, error } = await serviceDb().rpc("rate_limit_cleanup", {});
      if (error) throw new Error(`rate_limit_cleanup failed: ${error.code}`);
      return data;
    });
    const guestSessions = await step.run("expired-guest-sessions", async () => {
      const cutoff = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
      const { count, error } = await serviceDb()
        .from("guest_sessions")
        .delete({ count: "exact" })
        .lt("expires_at", cutoff);
      if (error) throw new Error(`guest session cleanup failed: ${error.code}`);
      return count ?? 0;
    });
    logger.info({ rateLimitRows, guestSessions }, "platform maintenance done");
    return { rateLimitRows, guestSessions };
  },
);
