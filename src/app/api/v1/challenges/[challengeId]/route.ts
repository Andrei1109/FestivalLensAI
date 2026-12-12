import { ANY_MEMBER, MANAGERS } from "@/modules/brands/access";
import { challengeContext } from "@/modules/challenges/access";
import {
  getChallenge,
  updateChallenge,
  updateChallengeSchema,
} from "@/modules/challenges/challenges.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ challengeId: string }>(async (req, { params }) => {
  const { challengeId, user } = await challengeContext(req, params.challengeId, [...ANY_MEMBER, "ORGANIZER"]);
  return json(await getChallenge(user.accessToken, challengeId));
});

/** CHALL-04 — details (slug only while DRAFT). */
export const PATCH = withHandler<{ challengeId: string }>(async (req, { params }) => {
  const { challengeId, user } = await challengeContext(req, params.challengeId, MANAGERS);
  const input = await readJson(req, updateChallengeSchema);
  return json(await updateChallenge(user.accessToken, challengeId, input));
});
