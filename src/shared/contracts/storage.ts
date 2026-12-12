/**
 * CORE-09 / CORE-05 — Storage contract.
 * Owner: Developer 1. Consumers: photos, face-recognition, artists, Developer 2 (challenge submissions).
 *
 * All buckets are private. Clients upload directly to storage using short-lived signed
 * upload URLs; large payloads never pass through the HTTP API.
 */
export const STORAGE_CONTRACT_VERSION = "2.1.0";

export const STORAGE_AREAS = [
  "festival-photos-original",
  "festival-photos-derived",
  "selfies-temp",
  "artist-assets",
  /** Developer 2 (challenge submissions). Path layout owned by Developer 2. */
  "challenge-submissions",
  /** Developer 2 (brand logos, challenge reference images). Brand-scoped, not festival-scoped. */
  "brand-assets",
  /** Generated CSV/ZIP exports (organizer and brand analytics). */
  "exports",
] as const;
export type StorageArea = (typeof STORAGE_AREAS)[number];

/**
 * Object keys are always generated server-side from ids and festival scope, e.g.
 *   festivals/{festivalId}/photos/{photoId}/original
 *   festivals/{festivalId}/photos/{photoId}/thumbnail
 *   festivals/{festivalId}/searches/{searchId}/selfie
 *   brands/{brandId}/assets/{assetId}
 * Raw object keys are never returned to clients.
 */
export interface StorageObjectRef {
  area: StorageArea;
  /**
   * Festival scope. When set, the key MUST start with `festivals/{festivalId}/`.
   * Omitted only for brand-scoped objects (`brands/{brandId}/...`).
   */
  festivalId?: string;
  key: string;
}

export interface UploadAuthorization {
  object: StorageObjectRef;
  /** Short-lived signed URL. Never log it. */
  uploadUrl: string;
  /** Token to pass with the signed upload (Supabase signed upload). Never log it. */
  uploadToken: string;
  expiresAt: Date;
  maxBytes: number;
  allowedContentTypes: readonly string[];
}

export interface VerifiedObject {
  object: StorageObjectRef;
  sizeBytes: number;
  contentType: string | null;
}

export interface TemporaryAccessUrl {
  /** Short-lived signed URL. Never log it. */
  url: string;
  expiresAt: Date;
}

export interface StorageService {
  createUploadAuthorization(input: {
    object: StorageObjectRef;
    maxBytes: number;
    allowedContentTypes: readonly string[];
  }): Promise<UploadAuthorization>;
  /** Confirms the object exists in the expected location. Returns null when missing. */
  verifyUploadedObject(object: StorageObjectRef): Promise<VerifiedObject | null>;
  /** Reads an object for trusted server-side processing (workers). */
  readObject(object: StorageObjectRef, options?: { maxBytes?: number }): Promise<Uint8Array>;
  writeObject(object: StorageObjectRef, data: Uint8Array, contentType: string): Promise<void>;
  createTemporaryAccessUrl(object: StorageObjectRef, ttlSeconds: number): Promise<TemporaryAccessUrl>;
  /** Batch variant (galleries). Same order as the input; null for objects that cannot be signed. */
  createTemporaryAccessUrls(
    objects: readonly StorageObjectRef[],
    ttlSeconds: number,
  ): Promise<(TemporaryAccessUrl | null)[]>;
  deleteObjects(objects: readonly StorageObjectRef[]): Promise<void>;
}
