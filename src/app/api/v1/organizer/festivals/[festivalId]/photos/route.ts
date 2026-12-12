import { organizerContext } from "@/modules/auth/route-context";
import { listOrganizerPhotos, organizerPhotosQuery } from "@/modules/photos/gallery.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId } = await organizerContext(req, params.festivalId);
  return json(await listOrganizerPhotos(festivalId, readQuery(req, organizerPhotosQuery)));
});
