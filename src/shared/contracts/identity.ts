/**
 * CORE-09 — Shared identity & authorization contracts.
 * Owner: Developer 1. Consumers: all modules (including Developer 2).
 * Changes must be recorded in docs/INTEGRATION_CONTRACTS.md (contract version below).
 */
export const IDENTITY_CONTRACT_VERSION = "1.0.0";

/** Festival-scoped roles. Mirrors the `public.festival_role` database enum. */
export const FESTIVAL_ROLES = ["ORGANIZER", "ARTIST", "BRAND", "FAN"] as const;
export type FestivalRole = (typeof FESTIVAL_ROLES)[number];

/**
 * The caller of an operation. A guest is an anonymous, festival-scoped session —
 * not an application role.
 */
export type Principal =
  | { kind: "user"; userId: string; isPlatformAdmin: boolean }
  | { kind: "guest"; guestSessionId: string; festivalId: string; expiresAt: Date }
  | { kind: "anonymous" };

export interface FestivalMembership {
  festivalId: string;
  role: FestivalRole;
}

/** Resolved context for an operation scoped to one festival. */
export interface FestivalContext {
  festivalId: string;
  principal: Principal;
  /** Active roles of the principal in this festival (empty for guests/anonymous). */
  roles: readonly FestivalRole[];
}

/**
 * Festival-scoped permissions. Developer 2 may request additions for brand/challenge
 * features through docs/INTEGRATION_CONTRACTS.md; Developer 2's own fine-grained brand
 * permissions stay inside its module.
 */
export const PERMISSIONS = {
  "festival.view": ["ORGANIZER", "ARTIST", "BRAND", "FAN"],
  "festival.manage": ["ORGANIZER"],
  "festival.zones.manage": ["ORGANIZER"],
  "festival.stages.manage": ["ORGANIZER"],
  "festival.performances.manage": ["ORGANIZER"],
  "festival.members.manage": ["ORGANIZER"],
  "festival.artists.manage": ["ORGANIZER"],
  "photos.moderate": ["ORGANIZER"],
  "stats.view": ["ORGANIZER"],
  "audit.view": ["ORGANIZER"],
  "artist.gallery.view": ["ARTIST"],
  "artist.favorites.manage": ["ARTIST"],
  "artist.photos.publish": ["ARTIST"],
  "artist.photos.download": ["ARTIST"],
  "brand.access": ["BRAND"],
} as const satisfies Record<string, readonly FestivalRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function roleGrantsPermission(roles: readonly FestivalRole[], permission: Permission): boolean {
  const allowed: readonly FestivalRole[] = PERMISSIONS[permission];
  return roles.some((r) => allowed.includes(r));
}

/**
 * AuthorizationService — resolves identities and enforces festival-scoped access.
 * Every guard throws AppError (UNAUTHENTICATED / FORBIDDEN / NOT_FOUND) on failure.
 * Resources in a festival the caller cannot access are reported as NOT_FOUND to
 * avoid leaking their existence.
 */
export interface AuthorizationService {
  resolvePrincipal(request: Request): Promise<Principal>;
  requireAuthenticatedUser(principal: Principal): Extract<Principal, { kind: "user" }>;
  requireFestivalMembership(principal: Principal, festivalId: string): Promise<FestivalContext>;
  requireFestivalPermission(
    principal: Principal,
    festivalId: string,
    permission: Permission,
  ): Promise<FestivalContext>;
  requireOrganizerAccess(principal: Principal, festivalId: string): Promise<FestivalContext>;
  requireArtistPerformanceAccess(principal: Principal, performanceId: string): Promise<FestivalContext>;
  /** Guest session or authenticated user, scoped to the festival (for uploads/search). */
  requireFestivalParticipant(principal: Principal, festivalId: string): Promise<FestivalContext>;
}
