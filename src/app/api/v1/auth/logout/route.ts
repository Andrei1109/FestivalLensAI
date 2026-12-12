import { logout } from "@/modules/auth/auth.service";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { withHandler } from "@/shared/http/handler";

export const dynamic = "force-dynamic";

export const POST = withHandler(async (req) => {
  const user = requireUser(await resolveRequestAuth(req));
  await logout(user.accessToken);
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
});
