import { NonRetriableError } from "inngest";
import { inngest, JOB_CANCEL_EVENT } from "@/infrastructure/jobs/client";
import { RetryableJobError } from "@/shared/contracts/jobs";
import { AppError } from "@/shared/errors/app-error";
import { childLogger } from "@/shared/logging/logger";
import { markPhotoFailed, processPhoto } from "./processing.service";

const MAX_ATTEMPTS = 5;
const RETRIES = 4; // MAX_ATTEMPTS - 1 (Inngest needs a literal)

/** PHOTO-02..10 — `photo.process`: one photo per run, one run per photo at a time. */
export const photoProcessJob = inngest.createFunction(
  {
    id: "photo-process",
    retries: RETRIES,
    concurrency: [{ key: "event.data.photoId", limit: 1 }, { limit: 10 }],
    cancelOn: [{ event: JOB_CANCEL_EVENT, if: "async.data.jobId == event.data.jobId" }],
    triggers: [{ event: "photo.process" }],
    onFailure: async ({ event }) => {
      const original = (event.data as { event?: { data?: { photoId?: unknown } } }).event;
      const photoId = original?.data?.photoId;
      if (typeof photoId === "string") await markPhotoFailed(photoId, "PROCESSING_FAILED");
    },
  },
  async ({ event, step, attempt }) => {
    const data = event.data as { photoId?: unknown; correlationId?: unknown };
    if (typeof data.photoId !== "string") throw new NonRetriableError("photoId missing");
    const photoId = data.photoId;
    const correlationId = typeof data.correlationId === "string" ? data.correlationId : photoId;
    const log = childLogger({ correlationId, jobId: `photo.process:${photoId}` });
    return step.run("process-photo", async () => {
      try {
        return await processPhoto(photoId, { attempt, maxAttempts: MAX_ATTEMPTS, correlationId, log });
      } catch (err) {
        if (err instanceof RetryableJobError) throw err;
        // Missing rows/objects will not appear by retrying.
        if (err instanceof AppError && err.code === "NOT_FOUND") throw new NonRetriableError(err.message);
        throw err;
      }
    });
  },
);
