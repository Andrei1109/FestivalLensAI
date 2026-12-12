import { requireArtistPerformanceAccess } from "@/modules/auth/guards";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { listPerformancePhotos, performancePhotosQuery } from "@/modules/artists/portal.service";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery, uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** ART-06 — approved photos matched to one of the caller's performances. */
export const GET = withHandler<{ performanceId: string }>(async (req, { params }) => {
  const performanceId = uuidParam(params.performanceId, "Performance");
  const { principal } = await resolveRequestAuth(req);
  const access = await requireArtistPerformanceAccess(principal, performanceId);
  const query = readQuery(req, performancePhotosQuery);
  return json(await listPerformancePhotos(access.festivalId, performanceId, access.artistId, query));
});
