import { updatePerformance, updatePerformanceSchema } from "@/modules/festivals/schedule.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";
import { organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

export const PATCH = withHandler<{ festivalId: string; performanceId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const performanceId = uuidParam(params.performanceId, "Performance");
  const input = await readJson(req, updatePerformanceSchema);
  return json(await updatePerformance(user.accessToken, festivalId, performanceId, input));
});
