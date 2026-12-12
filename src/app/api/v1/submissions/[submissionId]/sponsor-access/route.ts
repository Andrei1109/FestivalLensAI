import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { noContent } from "@/modules/auth/route-context";
import { revokeSponsorAccess } from "@/modules/challenges/submissions.service";
import { withHandler } from "@/shared/http/handler";
import { uuidParam } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** SUB-12 — withdraw the sponsor's access to this photo. */
export const DELETE = withHandler<{ submissionId: string }>(async (req, { params }) => {
  const user = requireUser(await resolveRequestAuth(req));
  await revokeSponsorAccess(user.userId, uuidParam(params.submissionId, "Submission"));
  return noContent();
});
