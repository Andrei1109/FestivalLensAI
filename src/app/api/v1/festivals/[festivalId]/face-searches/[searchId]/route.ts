import { resolveRequestAuth } from "@/modules/auth/principal";
import { deleteSearch, getSearch, requireFaceSearch } from "@/modules/face-recognition/search.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

type Params = { festivalId: string; searchId: string };

export const GET = withHandler<Params>(async (req, { params }) => {
  requireFaceSearch();
  const { principal } = await resolveRequestAuth(req);
  return json(
    await getSearch(
      uuidParam(params.festivalId, "Festival"),
      uuidParam(params.searchId, "Face search"),
      principal,
    ),
  );
});

export const DELETE = withHandler<Params>(async (req, { params }) => {
  const { principal } = await resolveRequestAuth(req);
  await deleteSearch(
    uuidParam(params.festivalId, "Festival"),
    uuidParam(params.searchId, "Face search"),
    principal,
  );
  return new Response(null, { status: 204 });
});
