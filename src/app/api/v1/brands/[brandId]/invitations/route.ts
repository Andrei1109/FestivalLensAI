import { brandInvitationSchema, createBrandInvitation } from "@/modules/auth/invitations.service";
import { brandContext, MANAGERS } from "@/modules/brands/access";
import { canInvite } from "@/modules/brands/brands.service";
import { writeAudit } from "@/shared/audit/audit";
import { errors } from "@/shared/errors/app-error";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

/** BRAND-07 — invitation token is returned once; accepted via POST /invitations/accept. */
export const POST = withHandler<{ brandId: string }>(async (req, { params, correlationId }) => {
  const { brandId, user, role } = await brandContext(req, params.brandId, [...MANAGERS, "ORGANIZER"]);
  await enforceRateLimit("invitationPerUser", user.userId);
  const input = await readJson(req, brandInvitationSchema);
  if (!canInvite(role, input.brandRole)) throw errors.forbidden("Managers can only invite staff.");
  const result = await createBrandInvitation(brandId, user.userId, input);
  await writeAudit({
    actorUserId: user.userId,
    action: "invitation.created",
    resourceType: "invitation",
    resourceId: result.invitationId,
    correlationId,
    metadata: { brand_id: brandId, brand_role: input.brandRole },
  });
  return json(result, { status: 201 });
});
