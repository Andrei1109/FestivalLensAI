import { MANAGERS } from "@/modules/brands/access";
import { challengeContext } from "@/modules/challenges/access";
import { listBrandAllocations } from "@/modules/rewards/rewards.service";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

/** REW-07 — allocation statuses (no codes, no user identities). */
export const GET = withHandler<{ challengeId: string }>(async (req, { params }) => {
  const { challengeId, challenge } = await challengeContext(req, params.challengeId, MANAGERS);
  return json({ items: await listBrandAllocations(challenge.brand_id, challengeId) });
});
