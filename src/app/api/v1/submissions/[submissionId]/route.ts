import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { getSubmission } from "@/modules/challenges/submissions.service";
import { json, withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** SUB-09 — the participant's own submission with per-rule results. */
export const GET = withHandler<{ submissionId: string }>(async (req, { params }) => {
  const user = requireUser(await resolveRequestAuth(req));
  return json(await getSubmission(user.userId, uuidParam(params.submissionId, "Submission")));
});
