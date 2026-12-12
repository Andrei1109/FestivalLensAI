import { requireOrganizerAccess } from "@/modules/auth/guards";
import { listFestivalMembers } from "@/modules/auth/invitations.service";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const auth = await resolveRequestAuth(req);
  await requireOrganizerAccess(auth.principal, festivalId);
  return json({ items: await listFestivalMembers(festivalId) });
});
