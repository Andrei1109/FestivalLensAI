import { myArtistIds, requireFestivalMembership } from "@/modules/auth/guards";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { galleryQuery, listGallery } from "@/modules/photos/gallery.service";
import { errors } from "@/shared/errors/app-error";
import { json, withHandler } from "@/shared/http/handler";
import { readQuery, uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** PHOTO-11 — approved photos. Organizers see all; artists see photos matched to their performances. */
export const GET = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const auth = await resolveRequestAuth(req);
  const user = requireUser(auth);
  const ctx = await requireFestivalMembership(auth.principal, festivalId);
  const query = readQuery(req, galleryQuery);
  if (ctx.roles.includes("ORGANIZER"))
    return json(await listGallery(festivalId, { kind: "organizer" }, query));
  if (ctx.roles.includes("ARTIST")) {
    return json(
      await listGallery(festivalId, { kind: "artist", artistIds: await myArtistIds(user.userId) }, query),
    );
  }
  throw errors.forbidden("The gallery is available to organizers and artists.");
});
