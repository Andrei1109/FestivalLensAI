import { getExport } from "@/modules/brand-analytics/analytics.service";
import { brandContext, MANAGERS } from "@/modules/brands/access";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** Status; when READY, a short-lived signed download URL. */
export const GET = withHandler<{ brandId: string; exportId: string }>(async (req, { params }) => {
  const { brandId } = await brandContext(req, params.brandId, MANAGERS);
  return json(await getExport(brandId, uuidParam(params.exportId, "Export")));
});
