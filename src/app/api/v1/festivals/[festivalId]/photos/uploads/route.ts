import { requireFestivalParticipant } from "@/modules/auth/guards";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { initUpload, initUploadSchema } from "@/modules/photos/uploads.service";
import { json, withHandler } from "@/shared/http/handler";
import { idempotencyKey, readJson, uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";
import { principalSubject } from "@/modules/auth/route-context";

export const dynamic = "force-dynamic";

/** PHOTO-02 — creates an upload session and returns one signed direct-upload URL per file. */
export const POST = withHandler<{ festivalId: string }>(async (req, { params }) => {
  const festivalId = uuidParam(params.festivalId, "Festival");
  const { principal } = await resolveRequestAuth(req);
  await requireFestivalParticipant(principal, festivalId);
  await enforceRateLimit("uploadInitPerPrincipal", principalSubject(principal));
  const key = idempotencyKey(req, true) ?? "";
  const input = await readJson(req, initUploadSchema);
  const { created, ...result } = await initUpload(principal, festivalId, input, key);
  return json(result, { status: created ? 201 : 200 });
});
