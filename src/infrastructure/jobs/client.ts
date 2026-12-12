import { Inngest } from "inngest";

/**
 * CORE-06 — Inngest client (ADR-001). Keys come from the environment
 * (INNGEST_EVENT_KEY / INNGEST_SIGNING_KEY; INNGEST_DEV=1 locally).
 */
export const inngest = new Inngest({ id: "festivallens" });

/** Event used to cancel queued/running jobs by id (see `cancelOn` in job definitions). */
export const JOB_CANCEL_EVENT = "jobs/cancel";
