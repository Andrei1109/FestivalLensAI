import { myArtistIds, requireFestivalParticipant } from "@/modules/auth/guards";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { principalSubject } from "@/modules/auth/route-context";
import { createDownload } from "@/modules/photos/gallery.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

/** Short-lived signed URL to the display version (EXIF/GPS stripped). Never the original. */
export const POST = withHandler<{ festivalId: string; photoId: string }>(async (req, { params, log }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const photoId = uuidParam(params.photoId, "Photo");
  const { principal } = await resolveRequestAuth(req);
  const ctx = await requireFestivalParticipant(principal, festivalId);
  await enforceRateLimit("downloadPerPrincipal", principalSubject(principal));
  const artistIds =
    principal.kind === "user" && ctx.roles.includes("ARTIST") ? await myArtistIds(principal.userId) : [];
  const result = await createDownload(principal, festivalId, photoId, {
    isOrganizer: ctx.roles.includes("ORGANIZER"),
    artistIds,
  });
  log.info({ photoId, festivalId }, "photo download issued");
  return json(result);
});
