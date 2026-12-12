import { requireFestivalParticipant } from "@/modules/auth/guards";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { getPhotoStatus } from "@/modules/photos/uploads.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** PHOTO-12 — processing/moderation status for the uploader or an organizer. */
export const GET = withHandler<{ festivalId: string; photoId: string }>(async (req, { params }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const photoId = uuidParam(params.photoId, "Photo");
  const { principal } = await resolveRequestAuth(req);
  const ctx = await requireFestivalParticipant(principal, festivalId);
  return json(await getPhotoStatus(principal, festivalId, photoId, ctx.roles.includes("ORGANIZER")));
});
