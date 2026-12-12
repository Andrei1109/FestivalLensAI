import { organizerContext } from "@/modules/auth/route-context";
import { photoStats, photoStatsQuery } from "@/modules/analytics/stats.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  return json(await photoStats(user.accessToken, festivalId, readQuery(req, photoStatsQuery)));
});
