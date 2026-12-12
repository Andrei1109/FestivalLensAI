import { moderatePhoto, moderationSchema } from "@/modules/photos/gallery.service";
import { organizerContext } from "@/modules/auth/route-context";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

export const POST = withHandler<{ festivalId: string; photoId: string }>(
  async (req, { params, correlationId }) => {
    const { festivalId, user } = await organizerContext(req, params.festivalId);
    const photoId = uuidParam(params.photoId, "Photo");
    const { reason } = await readJson(req, moderationSchema);
    return json(
      await moderatePhoto(user.accessToken, festivalId, photoId, "APPROVED", reason, correlationId),
    );
  },
);
