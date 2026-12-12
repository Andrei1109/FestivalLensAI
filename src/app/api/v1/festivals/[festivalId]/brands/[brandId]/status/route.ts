import { organizerContext } from "@/modules/auth/route-context";
import { festivalBrandStatusSchema, setFestivalBrandStatus } from "@/modules/brands/brands.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** BRAND-03 — activate / deactivate / revoke a brand in this festival. */
export const PUT = withHandler<{ festivalId: string; brandId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const brandId = uuidParam(params.brandId, "Brand");
  const { status } = await readJson(req, festivalBrandStatusSchema);
  return json(await setFestivalBrandStatus(user.accessToken, festivalId, brandId, status));
});
