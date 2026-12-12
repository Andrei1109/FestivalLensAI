import { myArtistIds } from "@/modules/auth/guards";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { principalSubject } from "@/modules/auth/route-context";
import { artistDownload, artistScopeQuery, resolveArtist } from "@/modules/artists/portal.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery, uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

/** ART-09 — display-quality download of an associated photo. */
export const POST = withHandler<{ photoId: string }>(async (req, { params }) => {
  const auth = await resolveRequestAuth(req);
  const user = requireUser(auth);
  await enforceRateLimit("downloadPerPrincipal", principalSubject(auth.principal));
  const artistId = resolveArtist(await myArtistIds(user.userId), readQuery(req, artistScopeQuery).artistId);
  return json(await artistDownload(artistId, uuidParam(params.photoId, "Photo")));
});
