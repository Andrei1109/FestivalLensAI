import { organizerContext } from "@/modules/auth/route-context";
import { reviewSchema, reviewSubmission } from "@/modules/challenges/submissions.service";
import { writeAudit } from "@/shared/audit/audit";
import { json, withHandler } from "@/shared/http/handler";
import { readJson, uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** SUB-11 — manual decision; approval allocates the reward (idempotent). */
export const POST = withHandler<{ festivalId: string; submissionId: string }>(
  async (req, { params, correlationId }) => {
    const { festivalId, user } = await organizerContext(req, params.festivalId);
    const submissionId = uuidParam(params.submissionId, "Submission");
    const input = await readJson(req, reviewSchema);
    const result = await reviewSubmission(festivalId, submissionId, user.userId, input);
    await writeAudit({
      actorUserId: user.userId,
      festivalId,
      action: "submission.reviewed",
      resourceType: "challenge_submission",
      resourceId: submissionId,
      correlationId,
      metadata: { decision: input.decision },
    });
    return json(result);
  },
);
