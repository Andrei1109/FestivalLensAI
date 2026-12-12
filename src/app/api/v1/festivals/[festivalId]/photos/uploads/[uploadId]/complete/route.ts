import { requireFestivalParticipant } from "@/modules/auth/guards";
import { resolveRequestAuth } from "@/modules/auth/principal";
import { principalSubject } from "@/modules/auth/route-context";
import { completeUpload } from "@/modules/photos/uploads.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

/** PHOTO-02 — verifies uploaded objects and queues processing. Idempotent. */
export const POST = withHandler<{ festivalId: string; uploadId: string }>(
  async (req, { params, correlationId }) => {
    const festivalId = uuidParam(params.festivalId, "Festival");
    const uploadId = uuidParam(params.uploadId, "Upload");
    const { principal } = await resolveRequestAuth(req);
    await requireFestivalParticipant(principal, festivalId);
    await enforceRateLimit("uploadCompletePerPrincipal", principalSubject(principal));
    return json(await completeUpload(principal, festivalId, uploadId, correlationId), { status: 202 });
  },
);
