import { ANY_MEMBER, brandContext } from "@/modules/brands/access";
import { redeemCode, redeemSchema } from "@/modules/rewards/rewards.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** REW-05 — staff redeem a fan's code (atomic, single use). */
export const POST = withHandler<{ brandId: string }>(async (req, { params, correlationId }) => {
  const { brandId, user } = await brandContext(req, params.brandId, ANY_MEMBER);
  const { code } = await readJson(req, redeemSchema);
  return json(await redeemCode(brandId, user.userId, code, correlationId));
});
