import { transitionFestival, transitionSchema } from "@/modules/festivals/festivals.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";
import { organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

/** FEST-09 — generic lifecycle transition (DRAFT/PUBLISHED/ACTIVE/ENDED/ARCHIVED). */
export const POST = withHandler<{ festivalId: string }>(async (req, { params, correlationId }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const { status } = await readJson(req, transitionSchema);
  return json(await transitionFestival(user.accessToken, festivalId, status, correlationId));
});
