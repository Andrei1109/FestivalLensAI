import { organizerContext } from "@/modules/auth/route-context";
import { createBrandSchema, createFestivalBrand, listFestivalBrands } from "@/modules/brands/brands.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** BRAND-03 — brands assigned to the festival (organizer). */
export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  return json({ items: await listFestivalBrands(user.accessToken, festivalId) });
});

/** BRAND-02 — organizer creates a brand and assigns it to the festival. */
export const POST = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const input = await readJson(req, createBrandSchema);
  return json(await createFestivalBrand(user.accessToken, festivalId, input), { status: 201 });
});
