import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { completeSubmission } from "@/modules/challenges/submissions.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

/** SUB-03 — verifies the upload and queues validation (202). */
export const POST = withHandler<{ submissionId: string }>(async (req, { params, correlationId }) => {
  const user = requireUser(await resolveRequestAuth(req));
  await enforceRateLimit("uploadCompletePerPrincipal", `user:${user.userId}`);
  const result = await completeSubmission(
    user.userId,
    uuidParam(params.submissionId, "Submission"),
    correlationId,
  );
  return json(result, { status: 202 });
});
