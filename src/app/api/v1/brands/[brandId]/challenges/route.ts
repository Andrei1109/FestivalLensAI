import { z } from "zod";
import { ANY_MEMBER, brandContext, MANAGERS } from "@/modules/brands/access";
import {
  createChallenge,
  createChallengeSchema,
  listBrandChallenges,
} from "@/modules/challenges/challenges.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

const query = z.object({ festivalId: z.uuid().optional() });

export const GET = withHandler<{ brandId: string }>(async (req, { params }) => {
  const { brandId, user } = await brandContext(req, params.brandId, [...ANY_MEMBER, "ORGANIZER"]);
  const { festivalId } = readQuery(req, query);
  return json({ items: await listBrandChallenges(user.accessToken, brandId, festivalId) });
});

/** CHALL-01 — new DRAFT challenge with rule version 1. */
export const POST = withHandler<{ brandId: string }>(async (req, { params, correlationId }) => {
  const { brandId, user } = await brandContext(req, params.brandId, MANAGERS);
  const input = await readJson(req, createChallengeSchema);
  return json(await createChallenge(user.accessToken, brandId, input, correlationId), { status: 201 });
});
