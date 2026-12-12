import type {
  StorageObjectRef,
  StorageService,
  TemporaryAccessUrl,
  UploadAuthorization,
  VerifiedObject,
} from "../storage";

const refKey = (o: StorageObjectRef) => `${o.area}/${o.key}`;

/**
 * TEST DOUBLE — in-memory StorageService for unit tests. Signed URLs are fake
 * (`memory://`). The real implementation uses private Supabase Storage buckets (CORE-05).
 */
export class InMemoryStorageService implements StorageService {
  readonly objects = new Map<string, { data: Uint8Array; contentType: string }>();

  createUploadAuthorization(input: {
    object: StorageObjectRef;
    maxBytes: number;
    allowedContentTypes: readonly string[];
  }): Promise<UploadAuthorization> {
    return Promise.resolve({
      object: input.object,
      uploadUrl: `memory://upload/${refKey(input.object)}`,
      uploadToken: "memory-token",
      expiresAt: new Date(Date.now() + 15 * 60_000),
      maxBytes: input.maxBytes,
      allowedContentTypes: input.allowedContentTypes,
    });
  }

  /** Test helper: simulate a client finishing a direct upload. */
  simulateUpload(object: StorageObjectRef, data: Uint8Array, contentType: string): void {
    this.objects.set(refKey(object), { data, contentType });
  }

  verifyUploadedObject(object: StorageObjectRef): Promise<VerifiedObject | null> {
    const found = this.objects.get(refKey(object));
    return Promise.resolve(
      found ? { object, sizeBytes: found.data.byteLength, contentType: found.contentType } : null,
    );
  }

  readObject(object: StorageObjectRef, options: { maxBytes?: number } = {}): Promise<Uint8Array> {
    const found = this.objects.get(refKey(object));
    if (!found) return Promise.reject(new Error("object not found"));
    if (options.maxBytes !== undefined && found.data.byteLength > options.maxBytes) {
      return Promise.reject(new Error("object exceeds maxBytes"));
    }
    return Promise.resolve(found.data);
  }

  writeObject(object: StorageObjectRef, data: Uint8Array, contentType: string): Promise<void> {
    this.objects.set(refKey(object), { data, contentType });
    return Promise.resolve();
  }

  createTemporaryAccessUrl(object: StorageObjectRef, ttlSeconds: number): Promise<TemporaryAccessUrl> {
    return Promise.resolve({
      url: `memory://download/${refKey(object)}`,
      expiresAt: new Date(Date.now() + ttlSeconds * 1000),
    });
  }

  async createTemporaryAccessUrls(
    objects: readonly StorageObjectRef[],
    ttlSeconds: number,
  ): Promise<(TemporaryAccessUrl | null)[]> {
    return Promise.all(objects.map((o) => this.createTemporaryAccessUrl(o, ttlSeconds)));
  }

  deleteObjects(objects: readonly StorageObjectRef[]): Promise<void> {
    for (const o of objects) this.objects.delete(refKey(o));
    return Promise.resolve();
  }
}
