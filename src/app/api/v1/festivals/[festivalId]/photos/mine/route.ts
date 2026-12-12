import { requireFestivalParticipant } from "@/modules/auth/guards";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { listMyPhotos } from "@/modules/photos/gallery.service";
import { json, withHandler } from "@/shared/http/handler";
import { paginationQuery } from "@/shared/http/pagination";
import { readQuery, uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** The caller's own uploads (user or guest), every status. */
export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const { principal } = await resolveRequestAuth(req);
  await requireFestivalParticipant(principal, festivalId);
  return json(await listMyPhotos(principal, festivalId, readQuery(req, paginationQuery)));
});
