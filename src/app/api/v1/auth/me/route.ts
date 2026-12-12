import { currentUser } from "@/modules/auth/auth.service";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { json, withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

export const GET = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  return json(await currentUser(user.userId));
});
