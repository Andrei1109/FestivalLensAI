import { requireOrganizerAccess } from "@/modules/auth/guards";
import { revokeInvitation } from "@/modules/auth/invitations.service";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { writeAudit } from "@/shared/audit/audit";
import { withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const DELETE = withHandler<{ festivalId: string; invitationId: string }>(
  async (req, { params, correlationId }) => {
    const festivalId = uuidParam(params.festivalId, "Festival");
    const invitationId = uuidParam(params.invitationId, "Invitation");
    const auth = await resolveRequestAuth(req);
    const user = requireUser(auth);
    await requireOrganizerAccess(auth.principal, festivalId);
    await revokeInvitation({ festivalId }, invitationId);
    await writeAudit({
      actorUserId: user.userId,
      festivalId,
      action: "invitation.revoked",
      resourceType: "invitation",
      resourceId: invitationId,
      correlationId,
    });
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  },
);
