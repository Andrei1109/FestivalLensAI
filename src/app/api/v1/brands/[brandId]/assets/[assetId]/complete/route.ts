import { brandContext, MANAGERS } from "@/modules/brands/access";
import { completeAssetUpload } from "@/modules/brands/brands.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** Verifies the real file (magic bytes, limits) -> READY or REJECTED. */
export const POST = withHandler<{ brandId: string; assetId: string }>(async (req, { params }) => {
  const { brandId } = await brandContext(req, params.brandId, MANAGERS);
  return json(await completeAssetUpload(brandId, uuidParam(params.assetId, "Brand asset")));
});
