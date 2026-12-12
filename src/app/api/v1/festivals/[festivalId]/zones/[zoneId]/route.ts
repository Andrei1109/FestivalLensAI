import { archiveZone, updateZone, updateZoneSchema } from "@/modules/geography/zones.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";
import { noContent, organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

type P = { festivalId: string; zoneId: string };

export const PATCH = withHandler<P>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const zoneId = uuidParam(params.zoneId, "Zone");
  const input = await readJson(req, updateZoneSchema);
  return json(await updateZone(user.accessToken, festivalId, zoneId, input));
});

export const DELETE = withHandler<P>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  await archiveZone(user.accessToken, festivalId, uuidParam(params.zoneId, "Zone"));
  return noContent();
});
