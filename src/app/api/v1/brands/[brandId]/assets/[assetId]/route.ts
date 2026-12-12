import { noContent } from "@/modules/auth/route-context";
import { brandContext, MANAGERS } from "@/modules/brands/access";
import { deleteAsset } from "@/modules/brands/brands.service";
import { withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const DELETE = withHandler<{ brandId: string; assetId: string }>(async (req, { params }) => {
  const { brandId } = await brandContext(req, params.brandId, MANAGERS);
  await deleteAsset(brandId, uuidParam(params.assetId, "Brand asset"));
  return noContent();
});
