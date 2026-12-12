import { brandContext, MANAGERS } from "@/modules/brands/access";
import { listBrandMembers } from "@/modules/brands/brands.service";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

/** BRAND-06 — members (display names only, no emails). */
export const GET = withHandler<{ brandId: string }>(async (req, { params }) => {
  const { brandId } = await brandContext(req, params.brandId, [...MANAGERS, "ORGANIZER"]);
  return json({ items: await listBrandMembers(brandId) });
});
