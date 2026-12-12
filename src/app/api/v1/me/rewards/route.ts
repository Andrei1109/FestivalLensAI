import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { listMyRewards } from "@/modules/rewards/rewards.service";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

/** REW-04 — the fan's rewards; the redemption code is shown only while usable. */
export const GET = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  return json({ items: await listMyRewards(user.userId) });
});
