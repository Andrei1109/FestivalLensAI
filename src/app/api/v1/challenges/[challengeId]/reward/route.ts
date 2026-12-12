import { MANAGERS } from "@/modules/brands/access";
import { challengeContext } from "@/modules/challenges/access";
import { getChallenge, rewardSchema, upsertReward } from "@/modules/challenges/challenges.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** REW-01 — create or update the challenge's reward and stock. */
export const PUT = withHandler<{ challengeId: string }>(async (req, { params }) => {
  const { challengeId, challenge, user } = await challengeContext(req, params.challengeId, MANAGERS);
  const input = await readJson(req, rewardSchema);
  await upsertReward(challenge, input, user.userId);
  return json((await getChallenge(user.accessToken, challengeId)).reward);
});
