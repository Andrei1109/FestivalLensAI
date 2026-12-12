import { transitionFestival } from "@/modules/festivals/festivals.service";
import { json, withHandler } from "@/shared/http/handler";
import { organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

export const POST = withHandler<{ festivalId: string }>(async (req, { params, correlationId }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  return json(await transitionFestival(user.accessToken, festivalId, "PUBLISHED", correlationId));
});
