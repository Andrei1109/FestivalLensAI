import { ANY_MEMBER, brandContext, MANAGERS } from "@/modules/brands/access";
import { getBrand, updateBrand, updateBrandSchema } from "@/modules/brands/brands.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ brandId: string }>(async (req, { params }) => {
  const { brandId, user } = await brandContext(req, params.brandId, [...ANY_MEMBER, "ORGANIZER"]);
  return json(await getBrand(user.accessToken, brandId));
});

/** BRAND-01 — profile (owners, managers, organizers of an assigned festival). */
export const PATCH = withHandler<{ brandId: string }>(async (req, { params }) => {
  const { brandId, user } = await brandContext(req, params.brandId, [...MANAGERS, "ORGANIZER"]);
  const input = await readJson(req, updateBrandSchema);
  return json(await updateBrand(user.accessToken, brandId, input));
});
