import { z } from "zod";
import { brandOverview } from "@/modules/brand-analytics/analytics.service";
import { ANY_MEMBER, brandContext } from "@/modules/brands/access";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

const query = z.object({ festivalId: z.uuid().optional() });

/** STAT-04..07 — aggregate brand analytics (no personal data). */
export const GET = withHandler<{ brandId: string }>(async (req, { params }) => {
  const { brandId, user } = await brandContext(req, params.brandId, [...ANY_MEMBER, "ORGANIZER"]);
  const { festivalId } = readQuery(req, query);
  return json(await brandOverview(user.accessToken, brandId, festivalId));
});
