import { acceptInvitation, acceptInvitationSchema } from "@/modules/auth/invitations.service";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

export const POST = withHandler(async (req, { correlationId }) => {
  const user = requireUser(await resolveRequestAuth(req));
  await enforceRateLimit("invitationPerUser", user.userId);
  const { token } = await readJson(req, acceptInvitationSchema);
  return json(await acceptInvitation(user.accessToken, token, correlationId));
});
