import { serve } from "inngest/next";
import { inngest } from "@/infrastructure/jobs/client";
import { jobFunctions } from "@/infrastructure/jobs/registry";

export const dynamic = "force-dynamic";
/** Allow long-running steps on serverless (each step is still kept short). */
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({ client: inngest, functions: jobFunctions });
