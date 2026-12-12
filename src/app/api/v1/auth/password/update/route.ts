import { passwordUpdateSchema, updatePassword } from "@/modules/auth/auth.service";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { withHandler } from "@/shared/http/handler";
import { readJson } from "@/shared/http/request";

export const dynamic = "force-dynamic";

/** Bearer = the access token of the recovery session (reset link) or a normal session. */
export const POST = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  await updatePassword(user.userId, await readJson(req, passwordUpdateSchema));
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
});
