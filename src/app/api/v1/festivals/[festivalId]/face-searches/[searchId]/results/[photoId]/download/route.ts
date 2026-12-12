import { resolveRequestAuth } from "@/modules/auth/principal";
import { downloadMatch } from "@/modules/face-recognition/search.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const POST = withHandler<{ festivalId: string; searchId: string; photoId: string }>(
  async (req, { params }) => {
    const { principal } = await resolveRequestAuth(req);
    return json(
      await downloadMatch(
        uuidParam(params.festivalId, "Festival"),
        uuidParam(params.searchId, "Face search"),
        uuidParam(params.photoId, "Photo"),
        principal,
      ),
      { headers: { "Cache-Control": "private, no-store" } },
    );
  },
);
