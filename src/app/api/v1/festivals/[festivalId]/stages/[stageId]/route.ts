import { updateStage, updateStageSchema } from "@/modules/festivals/schedule.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";
import { organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

export const PATCH = withHandler<{ festivalId: string; stageId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const stageId = uuidParam(params.stageId, "Stage");
  const input = await readJson(req, updateStageSchema);
  return json(await updateStage(user.accessToken, festivalId, stageId, input));
});
