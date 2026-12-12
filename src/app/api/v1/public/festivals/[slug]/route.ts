import { getPublicFestival } from "@/modules/festivals/festivals.service";
import { json, withHandler } from "@/shared/http/handler";
import { stringParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** FEST-05 — no authentication. Only PUBLISHED / ACTIVE / ENDED festivals. */
export const GET = withHandler<{ slug: string }>(async (_req, { params }) => {
  const slug = stringParam(params.slug, "Festival");
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 80) return json({}, { status: 404 });
  return json(await getPublicFestival(slug));
});
