import { organizerContext } from "@/modules/auth/route-context";
import { overview } from "@/modules/analytics/stats.service";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  return json(await overview(user.accessToken, festivalId));
});
