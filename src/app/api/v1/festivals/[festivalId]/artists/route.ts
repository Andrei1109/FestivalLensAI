import {
  createArtistSchema,
  createFestivalArtist,
  listFestivalArtists,
} from "@/modules/artists/artists.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";
import { organizerContext } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId } = await organizerContext(req, params.festivalId);
  return json({ items: await listFestivalArtists(festivalId) });
});

export const POST = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId, user } = await organizerContext(req, params.festivalId);
  const input = await readJson(req, createArtistSchema);
  return json(await createFestivalArtist(user.accessToken, festivalId, input), { status: 201 });
});
