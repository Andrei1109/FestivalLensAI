import { requireOrganizerAccess } from "@/modules/auth/guards";
import { revokeFestivalMember } from "@/modules/auth/invitations.service";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const DELETE = withHandler<{ festivalId: string; memberId: string }>(
  async (req, { params, correlationId }) => {
    const festivalId = uuidParam(params.festivalId, "Festival");
    const memberId = uuidParam(params.memberId, "Member");
    const auth = await resolveRequestAuth(req);
    const user = requireUser(auth);
    await requireOrganizerAccess(auth.principal, festivalId);
    await revokeFestivalMember(festivalId, memberId, user.userId, correlationId);
    return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  },
);
