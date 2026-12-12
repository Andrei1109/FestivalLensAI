import { organizerContext } from "@/modules/auth/route-context";
import { brandZonesSchema, listBrandZones, setBrandZones } from "@/modules/brands/brands.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** BRAND-05 — zones in which the brand may run location-based challenges. */
export const GET = withHandler<{ festivalId: string; brandId: string }>(async (req, { params }) => {
  const { festivalId } = await organizerContext(req, params.festivalId);
  const brandId = uuidParam(params.brandId, "Brand");
  return json({ items: await listBrandZones(festivalId, brandId) });
});

export const PUT = withHandler<{ festivalId: string; brandId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const brandId = uuidParam(params.brandId, "Brand");
  const { zoneIds } = await readJson(req, brandZonesSchema);
  return json({ items: await setBrandZones(festivalId, brandId, zoneIds, user.userId) });
});
