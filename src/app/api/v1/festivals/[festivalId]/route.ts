import { getFestival, updateFestival, updateFestivalSchema } from "@/modules/festivals/festivals.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";
import { memberContext, organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, roles } = await memberContext(req, params.festivalId);
  return json(await getFestival(festivalId, roles));
});

export const PATCH = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user, roles } = await organizerContext(req, params.festivalId);
  const input = await readJson(req, updateFestivalSchema);
  return json(await updateFestival(user.accessToken, festivalId, input, roles));
});
