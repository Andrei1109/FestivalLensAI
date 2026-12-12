import { MANAGERS } from "@/modules/brands/access";
import { challengeContext } from "@/modules/challenges/access";
import { setChallengeRules, setRulesSchema } from "@/modules/challenges/challenges.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** CHALL-05 — replace rules; published versions are immutable, so a new version is created. */
export const PUT = withHandler<{ challengeId: string }>(async (req, { params, correlationId }) => {
  const { challengeId, user } = await challengeContext(req, params.challengeId, MANAGERS);
  const { rules } = await readJson(req, setRulesSchema);
  return json(await setChallengeRules(user.accessToken, challengeId, rules, correlationId));
});
