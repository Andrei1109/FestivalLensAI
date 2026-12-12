import { challengeDaily, dailyQuerySchema } from "@/modules/brand-analytics/analytics.service";
import { ANY_MEMBER } from "@/modules/brands/access";
import { challengeContext } from "@/modules/challenges/access";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** STAT-05 — daily submissions, approvals and redemptions (<= 93 days). */
export const GET = withHandler<{ challengeId: string }>(async (req, { params }) => {
  const { challengeId, user } = await challengeContext(req, params.challengeId, [...ANY_MEMBER, "ORGANIZER"]);
  const { from, to } = readQuery(req, dailyQuerySchema);
  return json(await challengeDaily(user.accessToken, challengeId, from, to));
});
