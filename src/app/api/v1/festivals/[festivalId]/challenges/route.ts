import { organizerContext } from "@/modules/auth/route-context";
import { listFestivalChallenges } from "@/modules/challenges/challenges.service";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

/** CHALL-10 — every challenge of the festival, all brands (organizer). */
export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  return json({ items: await listFestivalChallenges(user.accessToken, festivalId) });
});
