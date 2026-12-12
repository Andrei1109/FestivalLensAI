import { refresh, refreshSchema } from "@/modules/auth/auth.service";
import { json, withHandler } from "@/shared/http/handler";
import { clientIp, readJson } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

export const POST = withHandler(async (req) => {
  await enforceRateLimit("authPerIp", clientIp(req));
  return json(await refresh(await readJson(req, refreshSchema)));
});
