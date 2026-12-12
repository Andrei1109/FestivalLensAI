import type { EnqueueJobInput, EnqueuedJob, JobService } from "@/shared/contracts/jobs";
import { errors } from "@/shared/errors/app-error";
import { sha256Hex } from "@/shared/security/tokens";
import { inngest, JOB_CANCEL_EVENT } from "./client";

/**
 * CORE-06 — JobService on Inngest.
 * - The event id is derived from (type, idempotencyKey): Inngest drops duplicates for 24 h.
 * - Payloads hold ids and small scalars only (contract rule), plus jobId/correlationId.
 * - `runAt` maps to the event timestamp (future timestamps delay execution).
 */
export function jobIdFor(type: string, idempotencyKey: string): string {
  return sha256Hex(`${type}\u0000${idempotencyKey}`).slice(0, 40);
}

function toEvent(input: EnqueueJobInput) {
  const jobId = jobIdFor(input.type, input.idempotencyKey);
  return {
    jobId,
    event: {
      id: jobId,
      name: input.type,
      data: {
        ...input.payload,
        jobId,
        correlationId: input.correlationId,
        ...(input.festivalId ? { festivalId: input.festivalId } : {}),
      },
      ...(input.runAt ? { ts: input.runAt.getTime() } : {}),
    },
  };
}

export class InngestJobService implements JobService {
  async enqueue(input: EnqueueJobInput): Promise<EnqueuedJob> {
    const [job] = await this.enqueueMany([input]);
    if (!job) throw errors.dependencyUnavailable("The job queue is temporarily unavailable.");
    return job;
  }

  async enqueueMany(inputs: readonly EnqueueJobInput[]): Promise<EnqueuedJob[]> {
    if (inputs.length === 0) return [];
    const mapped = inputs.map(toEvent);
    try {
      await inngest.send(mapped.map((m) => m.event));
    } catch (cause) {
      throw errors.dependencyUnavailable("The job queue is temporarily unavailable.", cause);
    }
    // Inngest deduplicates silently; the caller's own idempotency records are the source of truth.
    return mapped.map((m) => ({ jobId: m.jobId, deduplicated: false }));
  }

  async cancel(jobId: string): Promise<void> {
    try {
      await inngest.send({ name: JOB_CANCEL_EVENT, data: { jobId } });
    } catch (cause) {
      throw errors.dependencyUnavailable("The job queue is temporarily unavailable.", cause);
    }
  }
}
