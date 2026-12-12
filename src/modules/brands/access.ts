import { serviceDb } from "@/infrastructure/supabase/clients";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import { errors } from "@/shared/errors/app-error";
import { uuidParam } from "@/shared/http/request";

/**
 * BRAND-06 — brand authorization. Roles: OWNER > MANAGER > STAFF.
 * Organizers of a festival the brand is assigned to act as `ORGANIZER` (brand administration
 * on behalf of the festival). Non-members get 404 (the brand's existence is not disclosed).
 */
export type BrandRole = "OWNER" | "MANAGER" | "STAFF";
export type BrandActor = BrandRole | "ORGANIZER";

export async function brandRoleOf(userId: string, brandId: string): Promise<BrandActor | null> {
  const db = serviceDb();
  const { data: m } = await db
    .from("brand_memberships")
    .select("role, brands!inner(status)")
    .eq("brand_id", brandId)
    .eq("user_id", userId)
    .eq("status", "ACTIVE")
    .eq("brands.status", "ACTIVE")
    .maybeSingle();
  if (m) return m.role;
  const { data: fb } = await db.from("festival_brands").select("festival_id").eq("brand_id", brandId);
  const festivals = (fb ?? []).map((r) => r.festival_id);
  if (festivals.length === 0) return null;
  const { data: org } = await db
    .from("festival_memberships")
    .select("id")
    .eq("user_id", userId)
    .eq("role", "ORGANIZER")
    .eq("status", "ACTIVE")
    .in("festival_id", festivals)
    .limit(1);
  return org && org.length > 0 ? "ORGANIZER" : null;
}

/** Resolves the caller and checks one of `allowed`. 404 for outsiders, 403 for members without permission. */
export async function brandContext(
  req: Request,
  brandIdParam: string | string[] | undefined,
  allowed: readonly BrandActor[],
) {
  const brandId = uuidParam(brandIdParam, "Brand");
  const auth = await resolveRequestAuth(req);
  const user = requireUser(auth);
  const role = (await brandRoleOf(user.userId, brandId)) ?? (user.isPlatformAdmin ? "ORGANIZER" : null);
  if (!role) throw errors.notFound("Brand");
  if (!allowed.includes(role)) throw errors.forbidden();
  return { brandId, user, role };
}

export const MANAGERS: readonly BrandActor[] = ["OWNER", "MANAGER"];
export const ANY_MEMBER: readonly BrandActor[] = ["OWNER", "MANAGER", "STAFF"];
