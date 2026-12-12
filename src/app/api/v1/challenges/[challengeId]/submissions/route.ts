import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { createSubmission, createSubmissionSchema } from "@/modules/challenges/submissions.service";
import { json, withHandler } from "@/shared/http/handler";
import { idempotencyKey, readJson, uuidParam } from "@/shared/http/request";
import { enforceRateLimit } from "@/shared/security/rate-limit";

export const dynamic = "force-dynamic";

/** SUB-02 — signed-in participants only (rewards need an account). Requires Idempotency-Key. */
export const POST = withHandler<{ challengeId: string }>(async (req, { params }) => {
  const challengeId = uuidParam(params.challengeId, "Challenge");
  const user = requireUser(await resolveRequestAuth(req));
  await enforceRateLimit("submissionCreatePerUser", `user:${user.userId}`);
  const key = idempotencyKey(req, true) ?? "";
  const input = await readJson(req, createSubmissionSchema);
  const { created, ...result } = await createSubmission(user.userId, challengeId, input, key);
  return json(result, { status: created ? 201 : 200 });
});
