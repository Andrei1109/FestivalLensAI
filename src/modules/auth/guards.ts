import { serviceDb } from "@/infrastructure/supabase/clients";
import {
  roleGrantsPermission,
  type FestivalContext,
  type FestivalRole,
  type Permission,
  type Principal,
} from "@/shared/contracts";
import { errors } from "@/shared/errors/app-error";

/**
 * AUTH-02 — Server-side authorization guards (implements the AuthorizationService
 * contract). Inaccessible festival resources are reported as NOT_FOUND.
 * RLS enforces the same rules again for user-scoped queries (defense in depth).
 */

async function activeRoles(userId: string, festivalId: string): Promise<FestivalRole[]> {
  const { data, error } = await serviceDb()
    .from("festival_memberships")
    .select("role")
    .eq("festival_id", festivalId)
    .eq("user_id", userId)
    .eq("status", "ACTIVE");
  if (error) throw errors.dependencyUnavailable(undefined, error);
  return data.map((r) => r.role);
}

async function festivalExists(festivalId: string): Promise<boolean> {
  const { data } = await serviceDb().from("festivals").select("id").eq("id", festivalId).maybeSingle();
  return data !== null;
}

export function requireAuthenticatedUser(principal: Principal): Extract<Principal, { kind: "user" }> {
  if (principal.kind !== "user") throw errors.unauthenticated();
  return principal;
}

export async function requireFestivalMembership(
  principal: Principal,
  festivalId: string,
): Promise<FestivalContext> {
  const user = requireAuthenticatedUser(principal);
  const roles = await activeRoles(user.userId, festivalId);
  if (roles.length === 0) {
    if (user.isPlatformAdmin && (await festivalExists(festivalId))) {
      return { festivalId, principal, roles: [] };
    }
    throw errors.notFound("Festival");
  }
  return { festivalId, principal, roles };
}

export async function requireFestivalPermission(
  principal: Principal,
  festivalId: string,
  permission: Permission,
): Promise<FestivalContext> {
  const ctx = await requireFestivalMembership(principal, festivalId);
  if (!roleGrantsPermission(ctx.roles, permission)) {
    // Members without the permission learn nothing more than non-members would.
    throw ctx.roles.length > 0 ? errors.forbidden() : errors.notFound("Festival");
  }
  return ctx;
}

export function requireOrganizerAccess(principal: Principal, festivalId: string): Promise<FestivalContext> {
  return requireFestivalPermission(principal, festivalId, "festival.manage");
}

/** Guest session for this festival, or an authenticated user (uploads, face search). */
export async function requireFestivalParticipant(
  principal: Principal,
  festivalId: string,
): Promise<FestivalContext> {
  if (principal.kind === "guest") {
    if (principal.festivalId !== festivalId) throw errors.notFound("Festival");
    return { festivalId, principal, roles: [] };
  }
  if (principal.kind === "user") {
    if (!(await festivalExists(festivalId))) throw errors.notFound("Festival");
    const roles = await activeRoles(principal.userId, festivalId);
    return { festivalId, principal, roles };
  }
  throw errors.unauthenticated("A guest session or an account is required.");
}

/** Artist ids linked to the user (active account links). */
export async function myArtistIds(userId: string): Promise<string[]> {
  const { data, error } = await serviceDb()
    .from("artist_accounts")
    .select("artist_id")
    .eq("user_id", userId)
    .eq("status", "ACTIVE");
  if (error) throw errors.dependencyUnavailable(undefined, error);
  return data.map((r) => r.artist_id);
}

export async function requireArtistPerformanceAccess(
  principal: Principal,
  performanceId: string,
): Promise<FestivalContext & { artistId: string }> {
  const user = requireAuthenticatedUser(principal);
  const { data: perf } = await serviceDb()
    .from("performances")
    .select("id, festival_id, artist_id")
    .eq("id", performanceId)
    .maybeSingle();
  if (!perf) throw errors.notFound("Performance");
  const artistIds = await myArtistIds(user.userId);
  if (!artistIds.includes(perf.artist_id)) throw errors.notFound("Performance");
  const roles = await activeRoles(user.userId, perf.festival_id);
  if (!roles.includes("ARTIST")) throw errors.notFound("Performance");
  return { festivalId: perf.festival_id, principal, roles, artistId: perf.artist_id };
}
