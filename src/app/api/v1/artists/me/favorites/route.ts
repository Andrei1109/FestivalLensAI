import { myArtistIds } from "@/modules/auth/guards";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { artistScopeQuery, listFavorites, resolveArtist } from "@/modules/artists/portal.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  const artistId = resolveArtist(await myArtistIds(user.userId), readQuery(req, artistScopeQuery).artistId);
  return json({ items: await listFavorites(artistId) });
});
