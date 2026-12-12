import { organizerContext } from "@/modules/auth/route-context";
import { listOrganizerPhotos } from "@/modules/photos/gallery.service";
import { json, withHandler } from "@/shared/http/handler";
import { paginationQuery } from "@/shared/http/pagination";
import { readQuery } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** PHOTO-13 — manual review queue. */
export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const { festivalId } = await organizerContext(req, params.festivalId);
  const query = readQuery(req, paginationQuery);
  return json(await listOrganizerPhotos(festivalId, { ...query, moderationStatus: "PENDING_REVIEW" }));
});
