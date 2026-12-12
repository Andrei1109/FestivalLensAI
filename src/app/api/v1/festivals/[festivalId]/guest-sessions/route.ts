import { createGuestSession } from "@/modules/auth/guest-sessions.service";
import { json, withHandler } from "@/shared/http/handler";
import { clientIp, uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

export const POST = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  await enforceRateLimit("guestSessionCreatePerIp", clientIp(req));
  return json(await createGuestSession(festivalId), { status: 201 });
});
