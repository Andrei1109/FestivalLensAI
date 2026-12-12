import { revokeGuestSession } from "@/modules/auth/guest-sessions.service";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { errors } from "@/shared/errors/app-error";
import { withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const DELETE = withHandler<{ festivalId: string; sessionId: string }>(async (req, { params }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const sessionId = uuidParam(params.sessionId, "Guest session");
  const { principal } = await resolveRequestAuth(req);
  if (principal.kind !== "guest") throw errors.unauthenticated("A guest session token is required.");
  if (principal.festivalId !== festivalId) throw errors.notFound("Guest session");
  await revokeGuestSession(festivalId, sessionId, principal.guestSessionId);
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
});
