import { passwordResetSchema, requestPasswordReset } from "@/modules/auth/auth.service";
import { json, withHandler } from "@/shared/http/handler";
import { clientIp, readJson } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

/** Always 202: never reveals whether the email address has an account. */
export const POST = withHandler(async (req) => {
  await enforceRateLimit("authPerIp", clientIp(req));
  await requestPasswordReset(await readJson(req, passwordResetSchema));
  return json({ status: "ACCEPTED" }, { status: 202 });
});
