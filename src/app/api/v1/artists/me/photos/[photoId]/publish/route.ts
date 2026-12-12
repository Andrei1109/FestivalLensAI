import { myArtistIds } from "@/modules/auth/guards";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import {
  artistScopeQuery,
  publishPhoto,
  resolveArtist,
  unpublishPhoto,
} from "@/modules/artists/portal.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery, uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

type P = { photoId: string };

async function scope(req: Request, photoIdParam: string | string[] | undefined) {
  const user = requireUser(await resolveRequestAuth(req));
  const artistId = resolveArtist(await myArtistIds(user.userId), readQuery(req, artistScopeQuery).artistId);
  return { user, artistId, photoId: uuidParam(photoIdParam, "Photo") };
}

/** ART-08 — publish to the artist profile (only when the uploader allowed it). */
export const POST = withHandler<P>(async (req, { params }) => {
  const { user, artistId, photoId } = await scope(req, params.photoId);
  return json(await publishPhoto(user.userId, artistId, photoId), { status: 201 });
});

export const DELETE = withHandler<P>(async (req, { params }) => {
  const { user, artistId, photoId } = await scope(req, params.photoId);
  await unpublishPhoto(user.userId, artistId, photoId);
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
});
