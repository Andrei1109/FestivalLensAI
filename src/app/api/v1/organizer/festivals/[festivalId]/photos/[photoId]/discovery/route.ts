import { organizerContext } from "@/modules/auth/route-context";
import { discoveryInput, setDiscovery } from "@/modules/face-recognition/discovery.service";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";

export const PUT = withHandler<{ festivalId: string; photoId: string }>(
  async (req, { params, correlationId }) => {
    const { festivalId, user } = await organizerContext(req, params.festivalId);
    const photoId = uuidParam(params.photoId, "Photo");
    return json(
      await setDiscovery(
        festivalId,
        photoId,
        user.userId,
        await readJson(req, discoveryInput),
        correlationId,
      ),
    );
  },
);
