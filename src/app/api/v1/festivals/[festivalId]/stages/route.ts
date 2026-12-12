import { z } from "zod";
import { createStage, createStageSchema, listStages } from "@/modules/festivals/schedule.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, readQuery } from "@/shared/http/request";
import { memberContext, organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

const query = z.object({ includeArchived: z.stringbool().default(false) });

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId } = await memberContext(req, params.festivalId);
  const { includeArchived } = readQuery(req, query);
  return json({ items: await listStages(festivalId, includeArchived) });
});

export const POST = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const input = await readJson(req, createStageSchema);
  return json(await createStage(user.accessToken, festivalId, input), { status: 201 });
});
