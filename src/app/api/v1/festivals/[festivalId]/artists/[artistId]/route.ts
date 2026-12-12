import { updateArtistSchema, updateFestivalArtist } from "@/modules/artists/artists.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";
import { organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

export const PATCH = withHandler<{ festivalId: string; artistId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const artistId = uuidParam(params.artistId, "Artist");
  const input = await readJson(req, updateArtistSchema);
  return json(await updateFestivalArtist(user.accessToken, festivalId, artistId, input));
});
