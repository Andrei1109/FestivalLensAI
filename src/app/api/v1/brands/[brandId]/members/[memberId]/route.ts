import { noContent } from "@/modules/auth/route-context";
import { brandContext, MANAGERS } from "@/modules/brands/access";
import { revokeBrandMember } from "@/modules/brands/brands.service";
import { withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** Owners/organizers remove anyone (not the last owner); managers only staff. */
export const DELETE = withHandler<{ brandId: string; memberId: string }>(async (req, { params }) => {
  const { brandId, user, role } = await brandContext(req, params.brandId, [...MANAGERS, "ORGANIZER"]);
  const memberId = uuidParam(params.memberId, "Member");
  await revokeBrandMember(brandId, memberId, { userId: user.userId, role });
  return noContent();
});
