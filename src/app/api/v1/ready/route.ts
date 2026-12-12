import { getEnv } from "@/shared/config/env";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

type CheckStatus = "ok" | "fail";

async function checkSupabase(url: string, anonKey: string): Promise<CheckStatus> {
  try {
    const res = await fetch(`${url}/auth/v1/health`, {
      headers: { apikey: anonKey },
      signal: AbortSignal.timeout(2_000),
    });
    return res.ok ? "ok" : "fail";
  } catch {
    return "fail";
  }
}

/**
 * Readiness: configuration is valid and required dependencies respond.
 * Returns only check names and ok/fail — never versions, hosts or error details.
 */
export const GET = withHandler(async (_req, { log }) => {
  const checks: Record<string, CheckStatus> = { config: "ok", database: "fail" };
  try {
    const env = getEnv();
    checks.database = await checkSupabase(env.SUPABASE_URL, env.SUPABASE_ANON_KEY);
  } catch (err) {
    log.error({ err }, "readiness: configuration invalid");
    checks.config = "fail";
  }
  const ready = Object.values(checks).every((s) => s === "ok");
  return json({ status: ready ? "ready" : "not_ready", checks }, { status: ready ? 200 : 503 });
});
