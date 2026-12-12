import { MANAGERS } from "@/modules/brands/access";
import { challengeContext } from "@/modules/challenges/access";
import { transitionChallenge, transitionSchema } from "@/modules/challenges/challenges.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** CHALL-08 — lifecycle (organizers can pause / end challenges of their festival). */
export const POST = withHandler<{ challengeId: string }>(async (req, { params, correlationId }) => {
  const { challengeId, user } = await challengeContext(req, params.challengeId, [...MANAGERS, "ORGANIZER"]);
  const { status } = await readJson(req, transitionSchema);
  return json(await transitionChallenge(user.accessToken, challengeId, status, correlationId));
});
