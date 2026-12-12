import { ANY_MEMBER, brandContext, MANAGERS } from "@/modules/brands/access";
import { initAssetSchema, initAssetUpload, listAssets } from "@/modules/brands/brands.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ brandId: string }>(async (req, { params }) => {
  const { brandId } = await brandContext(req, params.brandId, [...ANY_MEMBER, "ORGANIZER"]);
  return json({ items: await listAssets(brandId) });
});

/** BRAND-04 — logo / reference image upload (signed direct upload, then /complete). */
export const POST = withHandler<{ brandId: string }>(async (req, { params }) => {
  const { brandId, user } = await brandContext(req, params.brandId, MANAGERS);
  const input = await readJson(req, initAssetSchema);
  return json(await initAssetUpload(brandId, user.userId, input), { status: 201 });
});
