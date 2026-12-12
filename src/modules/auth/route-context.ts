import { requireFestivalMembership, requireOrganizerAccess } from "@/modules/auth/guards";
import { requireUser, resolveRequestAuth } from "@/modules/auth/principal";
import type { Principal } from "@/shared/contracts/identity";
import { uuidParam } from "@/shared/http/request";

/** Organizer of the festival in the route (404 for non-members, 403 for members without permission). */
export async function organizerContext(req: Request, festivalIdParam: string | string[] | undefined) {
  const festivalId = uuidParam(festivalIdParam, "Festival");
  const auth = await resolveRequestAuth(req);
  const user = requireUser(auth);
  const ctx = await requireOrganizerAccess(auth.principal, festivalId);
  return { festivalId, user, roles: ctx.roles };
}

/** Any active member of the festival (or a platform admin). */
export async function memberContext(req: Request, festivalIdParam: string | string[] | undefined) {
  const festivalId = uuidParam(festivalIdParam, "Festival");
  const auth = await resolveRequestAuth(req);
  const user = requireUser(auth);
  const ctx = await requireFestivalMembership(auth.principal, festivalId);
  return { festivalId, user, roles: ctx.roles };
}

export const noContent = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

/** Stable rate-limit subject for a principal (hashed again by the limiter). */
export function principalSubject(principal: Principal): string {
  if (principal.kind === "user") return `user:${principal.userId}`;
  if (principal.kind === "guest") return `guest:${principal.guestSessionId}`;
  return "anonymous";
}
