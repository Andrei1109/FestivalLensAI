import { createZone, createZoneSchema, listZones } from "@/modules/geography/zones.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";
import { organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId } = await organizerContext(req, params.festivalId);
  return json({ items: await listZones(festivalId) });
});

export const POST = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const input = await readJson(req, createZoneSchema);
  return json(await createZone(user.accessToken, festivalId, input), { status: 201 });
});
