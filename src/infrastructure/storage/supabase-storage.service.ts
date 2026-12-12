import { serviceDb } from "@/infrastructure/supabase/clients";
import type {
  StorageObjectRef,
  StorageService,
  TemporaryAccessUrl,
  UploadAuthorization,
  VerifiedObject,
} from "@/shared/contracts/storage";
import { AppError, errors } from "@/shared/errors/app-error";

/**
 * CORE-05 — StorageService on Supabase Storage (private buckets, service role).
 *
 * - Keys are server-generated; this class re-validates them (no traversal, festival prefix).
 * - Supabase signed upload URLs have a fixed lifetime; the application enforces its own
 *   shorter TTL through the upload session's `expires_at` and verifies size/type on completion.
 * - Signed URLs are never logged.
 */
const KEY_PATTERN = /^(?!.*\.\.)(?!\/)[A-Za-z0-9/_.-]{3,512}(?<!\/)$/;

export function assertValidObjectRef(object: StorageObjectRef): void {
  if (!KEY_PATTERN.test(object.key)) throw new AppError("INTERNAL_ERROR", "Invalid storage key.");
  if (object.festivalId !== undefined && !object.key.startsWith(`festivals/${object.festivalId}/`)) {
    throw new AppError("INTERNAL_ERROR", "Storage key outside festival scope.");
  }
  if (object.festivalId === undefined && !object.key.startsWith("brands/")) {
    throw new AppError("INTERNAL_ERROR", "Unscoped storage key.");
  }
}

function bucket(object: StorageObjectRef) {
  assertValidObjectRef(object);
  return serviceDb().storage.from(object.area);
}

export class SupabaseStorageService implements StorageService {
  constructor(private readonly uploadTtlSeconds: number) {}

  async createUploadAuthorization(input: {
    object: StorageObjectRef;
    maxBytes: number;
    allowedContentTypes: readonly string[];
  }): Promise<UploadAuthorization> {
    const { data, error } = await bucket(input.object).createSignedUploadUrl(input.object.key, {
      upsert: false,
    });
    if (error) throw errors.dependencyUnavailable("Storage is temporarily unavailable.", error);
    return {
      object: input.object,
      uploadUrl: data.signedUrl,
      uploadToken: data.token,
      expiresAt: new Date(Date.now() + this.uploadTtlSeconds * 1000),
      maxBytes: input.maxBytes,
      allowedContentTypes: input.allowedContentTypes,
    };
  }

  async verifyUploadedObject(object: StorageObjectRef): Promise<VerifiedObject | null> {
    const { data, error } = await bucket(object).info(object.key);
    if (error) {
      const status = (error as { statusCode?: string | number; status?: number }).status;
      if (status === 404 || status === 400 || /not.?found/i.test(error.message)) return null;
      throw errors.dependencyUnavailable("Storage is temporarily unavailable.", error);
    }
    return { object, sizeBytes: data.size ?? 0, contentType: data.contentType ?? null };
  }

  async readObject(object: StorageObjectRef, options: { maxBytes?: number } = {}): Promise<Uint8Array> {
    if (options.maxBytes !== undefined) {
      const info = await this.verifyUploadedObject(object);
      if (!info) throw errors.notFound("Object");
      if (info.sizeBytes > options.maxBytes)
        throw errors.validation([{ path: "file", message: "File too large." }]);
    }
    const { data, error } = await bucket(object).download(object.key);
    if (error) throw errors.dependencyUnavailable("Storage is temporarily unavailable.", error);
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (options.maxBytes !== undefined && bytes.byteLength > options.maxBytes) {
      throw errors.validation([{ path: "file", message: "File too large." }]);
    }
    return bytes;
  }

  async writeObject(object: StorageObjectRef, data: Uint8Array, contentType: string): Promise<void> {
    const { error } = await bucket(object).upload(object.key, data, { contentType, upsert: true });
    if (error) throw errors.dependencyUnavailable("Storage is temporarily unavailable.", error);
  }

  async createTemporaryAccessUrl(object: StorageObjectRef, ttlSeconds: number): Promise<TemporaryAccessUrl> {
    const { data, error } = await bucket(object).createSignedUrl(object.key, ttlSeconds);
    if (error) throw errors.dependencyUnavailable("Storage is temporarily unavailable.", error);
    return { url: data.signedUrl, expiresAt: new Date(Date.now() + ttlSeconds * 1000) };
  }

  async createTemporaryAccessUrls(
    objects: readonly StorageObjectRef[],
    ttlSeconds: number,
  ): Promise<(TemporaryAccessUrl | null)[]> {
    const out: (TemporaryAccessUrl | null)[] = objects.map(() => null);
    const byArea = new Map<string, number[]>();
    objects.forEach((o, i) => {
      assertValidObjectRef(o);
      byArea.set(o.area, [...(byArea.get(o.area) ?? []), i]);
    });
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
    for (const [area, indexes] of byArea) {
      for (let i = 0; i < indexes.length; i += 100) {
        const chunk = indexes.slice(i, i + 100);
        const { data, error } = await serviceDb()
          .storage.from(area)
          .createSignedUrls(
            chunk.map((idx) => objects[idx]?.key ?? ""),
            ttlSeconds,
          );
        if (error) throw errors.dependencyUnavailable("Storage is temporarily unavailable.", error);
        data.forEach((d, j) => {
          const idx = chunk[j];
          if (idx !== undefined && d.signedUrl && !d.error) out[idx] = { url: d.signedUrl, expiresAt };
        });
      }
    }
    return out;
  }

  async deleteObjects(objects: readonly StorageObjectRef[]): Promise<void> {
    const byArea = new Map<string, string[]>();
    for (const o of objects) {
      assertValidObjectRef(o);
      byArea.set(o.area, [...(byArea.get(o.area) ?? []), o.key]);
    }
    for (const [area, keys] of byArea) {
      for (let i = 0; i < keys.length; i += 100) {
        const { error } = await serviceDb()
          .storage.from(area)
          .remove(keys.slice(i, i + 100));
        if (error) throw errors.dependencyUnavailable("Storage is temporarily unavailable.", error);
      }
    }
  }
}
