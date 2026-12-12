import { requireOrganizerAccess } from "@/modules/auth/guards";
import {
  createFestivalInvitation,
  festivalInvitationSchema,
  listFestivalInvitations,
} from "@/modules/auth/invitations.service";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { writeAudit } from "@/shared/audit/audit";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const auth = await resolveRequestAuth(req);
  await requireOrganizerAccess(auth.principal, festivalId);
  return json({ items: await listFestivalInvitations(festivalId) });
});

/** The invitation token is returned once; deliver it to the invitee out of band. */
export const POST = withHandler<{ festivalId: string }>(async (req, { params, correlationId }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const auth = await resolveRequestAuth(req);
  const user = requireUser(auth);
  await requireOrganizerAccess(auth.principal, festivalId);
  await enforceRateLimit("invitationPerUser", user.userId);
  const input = await readJson(req, festivalInvitationSchema);
  const result = await createFestivalInvitation(festivalId, user.userId, input);
  await writeAudit({
    actorUserId: user.userId,
    festivalId,
    action: "invitation.created",
    resourceType: "invitation",
    resourceId: result.invitationId,
    correlationId,
    metadata: { role: input.role },
  });
  return json(result, { status: 201 });
});
