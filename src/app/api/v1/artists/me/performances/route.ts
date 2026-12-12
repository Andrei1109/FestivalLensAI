import { myArtistIds } from "@/modules/auth/guards";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { listMyPerformances } from "@/modules/artists/portal.service";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

/** ART-03 — the caller's performances across festivals. */
export const GET = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  return json({ items: await listMyPerformances(await myArtistIds(user.userId)) });
});
