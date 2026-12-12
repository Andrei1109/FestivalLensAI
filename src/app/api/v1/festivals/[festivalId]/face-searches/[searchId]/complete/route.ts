import { resolveRequestAuth } from "@/modules/auth/principal";
import { completeSearch, requireFaceSearch } from "@/modules/face-recognition/search.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const POST = withHandler<{ festivalId: string; searchId: string }>(
  async (req, { params, correlationId }) => {
    requireFaceSearch();
    const { principal } = await resolveRequestAuth(req);
    return json(
      await completeSearch(
        uuidParam(params.festivalId, "Festival"),
        uuidParam(params.searchId, "Face search"),
        principal,
        correlationId,
      ),
      { status: 202 },
    );
  },
);
