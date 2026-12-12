import { z } from "zod";
import {
  createPerformance,
  createPerformanceSchema,
  listPerformances,
} from "@/modules/festivals/schedule.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, readQuery } from "@/shared/http/request";
import { memberContext, organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

const query = z.object({ stageId: z.uuid().optional() });

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId } = await memberContext(req, params.festivalId);
  const { stageId } = readQuery(req, query);
  return json({ items: await listPerformances(festivalId, stageId ? { stageId } : {}) });
});

export const POST = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const input = await readJson(req, createPerformanceSchema);
  return json(await createPerformance(user.accessToken, festivalId, input), { status: 201 });
});
