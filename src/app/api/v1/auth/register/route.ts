import { register, registerSchema } from "@/modules/auth/auth.service";
import { json, withHandler } from "@/shared/http/handler";
import { clientIp, readJson } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

export const POST = withHandler(async (req) => {
  await enforceRateLimit("authPerIp", clientIp(req));
  const result = await register(await readJson(req, registerSchema));
  return result.status === "SIGNED_IN"
    ? json({ status: result.status, ...result.session }, { status: 201 })
    : json({ status: result.status }, { status: 202 });
});
