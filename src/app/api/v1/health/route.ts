import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

/** Liveness: the process is up. No dependency checks, no configuration details. */
export const GET = withHandler(() => Promise.resolve(json({ status: "ok" })));
