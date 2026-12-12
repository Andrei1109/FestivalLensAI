import { requireFestivalParticipant } from "@/modules/auth/guards";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { principalSubject } from "@/modules/auth/route-context";
import { createSearch, requireFaceSearch, searchInput } from "@/modules/face-recognition/search.service";
import { json, withHandler } from "@/shared/http/handler";
import { idempotencyKey, readJson, uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const POST = withHandler<{ festivalId: string }>(async (req, { params }) => {
  requireFaceSearch();
  const festivalId = uuidParam(params.festivalId, "Festival");
  const { principal } = await resolveRequestAuth(req);
  await requireFestivalParticipant(principal, festivalId);
  await enforceRateLimit("faceSearchPerPrincipal", principalSubject(principal));
  const key = idempotencyKey(req, true) ?? "";
  return json(await createSearch(festivalId, principal, key, await readJson(req, searchInput)), {
    status: 201,
  });
});
