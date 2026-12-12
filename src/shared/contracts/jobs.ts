/**
 * CORE-09 / CORE-06 — Background job contract.
 * Owner: Developer 1. Consumers: all modules, Developer 2 (challenge processing).
 * Runtime: Inngest (ADR-001). Application code depends only on this interface.
 */
export const JOBS_CONTRACT_VERSION = "1.0.0";

/** Developer 1 job types. Developer 2 registers its own `challenge.*` types. */
export const CORE_JOB_TYPES = [
  "photo.process",
  "photo.thumbnail.generate",
  "photo.faces.index",
  "face_search.process",
  "artist.photos.match",
  "assets.expired.delete",
] as const;
export type CoreJobType = (typeof CORE_JOB_TYPES)[number];

/** Job type names are namespaced: `<domain>.<action>`. Developer 2 uses `challenge.*` / `brand.*`. */
export type JobType = CoreJobType | `challenge.${string}` | `brand.${string}`;

export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface EnqueueJobInput<TPayload extends Record<string, unknown> = Record<string, unknown>> {
  type: JobType;
  /** Must contain only ids and small scalars — never images, embeddings, tokens or URLs. */
  payload: TPayload;
  /** Same key within the dedup window → the job is enqueued only once. */
  idempotencyKey: string;
  correlationId: string;
  festivalId?: string;
  /** Optional delay before execution. */
  runAt?: Date;
}

export interface EnqueuedJob {
  jobId: string;
  /** True when an earlier job with the same idempotency key already existed. */
  deduplicated: boolean;
}

export interface JobService {
  enqueue(input: EnqueueJobInput): Promise<EnqueuedJob>;
  enqueueMany(inputs: readonly EnqueueJobInput[]): Promise<EnqueuedJob[]>;
  cancel(jobId: string): Promise<void>;
}

/**
 * Error classification used by job handlers:
 *   RetryableJobError → retried with exponential backoff up to the max attempts.
 *   NonRetryableJobError → terminal failure (recorded, not retried).
 */
export class RetryableJobError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "RetryableJobError";
  }
}

export class NonRetryableJobError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
    this.name = "NonRetryableJobError";
  }
}
