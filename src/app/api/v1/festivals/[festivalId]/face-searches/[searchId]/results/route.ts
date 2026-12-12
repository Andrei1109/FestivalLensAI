import { resolveRequestAuth } from "@/modules/auth/principal";
import { requireFaceSearch, searchResults } from "@/modules/face-recognition/search.service";
import { json, withHandler } from "@/shared/http/handler";
import { paginationQuery } from "@/shared/http/pagination";
import { readQuery, uuidParam } from "@/shared/http/request";

export const GET = withHandler<{ festivalId: string; searchId: string }>(async (req, { params }) => {
  requireFaceSearch();
  const { principal } = await resolveRequestAuth(req);
  const { limit, cursor } = readQuery(req, paginationQuery);
  return json(
    await searchResults(
      uuidParam(params.festivalId, "Festival"),
      uuidParam(params.searchId, "Face search"),
      principal,
      limit,
      cursor,
    ),
    { headers: { "Cache-Control": "private, no-store" } },
  );
});
