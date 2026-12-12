import { NonRetriableError } from "inngest";
import { inngest, JOB_CANCEL_EVENT } from "@/infrastructure/jobs/client";
import { serviceDb } from "@/infrastructure/supabase/clients";
import { RetryableJobError } from "@/shared/contracts/jobs";
import { AppError } from "@/shared/errors/app-error";
import { childLogger, logger } from "@/shared/logging/logger";
import { allocateForSubmission } from "@/modules/rewards/rewards.service";
import { markSubmissionFailed, processSubmission } from "./processing.service";

const MAX_ATTEMPTS = 5;
const RETRIES = 4; // MAX_ATTEMPTS - 1 (Inngest needs a literal)

/** SUB-05..08 — `challenge.process_submission`: one run per submission at a time. */
export const submissionProcessJob = inngest.createFunction(
  {
    id: "challenge-process-submission",
    retries: RETRIES,
    concurrency: [{ key: "event.data.submissionId", limit: 1 }, { limit: 10 }],
    cancelOn: [{ event: JOB_CANCEL_EVENT, if: "async.data.jobId == event.data.jobId" }],
    triggers: [{ event: "challenge.process_submission" }],
    onFailure: async ({ event }) => {
      const original = (event.data as { event?: { data?: { submissionId?: unknown } } }).event;
      const id = original?.data?.submissionId;
      if (typeof id === "string") await markSubmissionFailed(id);
    },
  },
  async ({ event, step, attempt }) => {
    const data = event.data as { submissionId?: unknown; correlationId?: unknown };
    if (typeof data.submissionId !== "string") throw new NonRetriableError("submissionId missing");
    const submissionId = data.submissionId;
    const correlationId = typeof data.correlationId === "string" ? data.correlationId : submissionId;
    const log = childLogger({ correlationId, jobId: `challenge.process_submission:${submissionId}` });
    return step.run("process-submission", async () => {
      try {
        return await processSubmission(submissionId, {
          attempt,
          maxAttempts: MAX_ATTEMPTS,
          correlationId,
          log,
        });
      } catch (err) {
        if (err instanceof RetryableJobError) throw err;
        if (err instanceof AppError && err.code === "NOT_FOUND") throw new NonRetriableError(err.message);
        throw err;
      }
    });
  },
);

/** CHALL-08 / REW-02 — every 5 minutes: start/end scheduled challenges, expire reward codes. */
export const challengeMaintenance = inngest.createFunction(
  { id: "challenge-maintenance", retries: 3, concurrency: 1, triggers: [{ cron: "TZ=UTC */5 * * * *" }] },
  async ({ step }) => {
    const tick = await step.run("challenge-schedule-tick", async () => {
      const { data, error } = await serviceDb().rpc("challenge_schedule_tick");
      if (error) throw new Error(`challenge_schedule_tick failed: ${error.code}`);
      return data[0] ?? { activated: 0, ended: 0 };
    });
    const expired = await step.run("expire-reward-allocations", async () => {
      const { data, error } = await serviceDb().rpc("expire_reward_allocations");
      if (error) throw new Error(`expire_reward_allocations failed: ${error.code}`);
      return data;
    });
    await step.run("reconcile-approved-rewards", async () => {
      const { data, error } = await serviceDb()
        .from("challenge_submissions")
        .select("id")
        .eq("processing_status", "COMPLETED")
        .eq("validation_status", "APPROVED")
        .eq("moderation_status", "PASSED")
        .eq("reward_status", "NOT_EVALUATED")
        .order("validated_at")
        .limit(100);
      if (error) throw new Error("Could not load pending rewards");
      for (const submission of data) await allocateForSubmission(submission.id);
    });
    logger.info({ ...tick, expiredAllocations: expired }, "challenge maintenance done");
    return { ...tick, expiredAllocations: expired };
  },
);
