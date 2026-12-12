import { serviceDb } from "@/infrastructure/supabase/clients";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { brandRoleOf, type BrandActor } from "@/modules/brands/access";
import { errors } from "@/shared/errors/app-error";
import { uuidParam } from "@/shared/http/request";
import { challengeScope } from "./challenges.service";

/**
 * Challenge-scoped authorization. Brand members act with their brand role; organizers only for
 * challenges of *their* festival. Outsiders get 404, members without permission 403.
 */
export async function challengeContext(
  req: Request,
  challengeIdParam: string | string[] | undefined,
  allowed: readonly BrandActor[],
) {
  const challengeId = uuidParam(challengeIdParam, "Challenge");
  const auth = await resolveRequestAuth(req);
  const user = requireUser(auth);
  const challenge = await challengeScope(challengeId);
  let role = await brandRoleOf(user.userId, challenge.brand_id);
  if (role === "ORGANIZER" || (role === null && user.isPlatformAdmin)) {
    const { data } = await serviceDb()
      .from("festival_memberships")
      .select("id")
      .eq("festival_id", challenge.festival_id)
      .eq("user_id", user.userId)
      .eq("role", "ORGANIZER")
      .eq("status", "ACTIVE")
      .maybeSingle();
    role = data || user.isPlatformAdmin ? "ORGANIZER" : null;
  }
  if (!role) throw errors.notFound("Challenge");
  if (!allowed.includes(role)) throw errors.forbidden();
  return { challengeId, challenge, user, role };
}
