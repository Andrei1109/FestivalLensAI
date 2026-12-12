import { randomUUID } from "node:crypto";
import type { EnqueueJobInput, EnqueuedJob, JobService } from "../jobs";

/**
 * TEST DOUBLE — in-memory JobService for unit tests. NOT durable: never use in
 * production (the real implementation is Inngest-backed, CORE-06).
 */
export class InMemoryJobService implements JobService {
  readonly jobs = new Map<string, EnqueueJobInput & { jobId: string; cancelled: boolean }>();
  private readonly byKey = new Map<string, string>();

  enqueue(input: EnqueueJobInput): Promise<EnqueuedJob> {
    const dedupKey = `${input.type}:${input.idempotencyKey}`;
    const existing = this.byKey.get(dedupKey);
    if (existing) return Promise.resolve({ jobId: existing, deduplicated: true });
    const jobId = randomUUID();
    this.jobs.set(jobId, { ...input, jobId, cancelled: false });
    this.byKey.set(dedupKey, jobId);
    return Promise.resolve({ jobId, deduplicated: false });
  }

  async enqueueMany(inputs: readonly EnqueueJobInput[]): Promise<EnqueuedJob[]> {
    const results: EnqueuedJob[] = [];
    for (const input of inputs) results.push(await this.enqueue(input));
    return results;
  }

  cancel(jobId: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (job) job.cancelled = true;
    return Promise.resolve();
  }
}
