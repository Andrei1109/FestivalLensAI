import type { ImageValidationService } from "@/shared/contracts/image-validation";
import type { GeoValidationService } from "@/shared/contracts/geo";
import type { JobService } from "@/shared/contracts/jobs";
import type { MetadataService } from "@/shared/contracts/metadata";
import type { StorageService } from "@/shared/contracts/storage";
import { getEnv } from "@/shared/config/env";
import { MockImageValidationService } from "@/shared/contracts/testing/mock-image-validation";
import { createOpenAIImageValidationService } from "@/modules/ai-vision/openai.provider";
import { PostgisGeoValidationService } from "@/modules/geography/geo.service";
import { SharpExifMetadataService } from "@/modules/photos/metadata.service";
import { InngestJobService } from "./jobs/inngest-job.service";
import { SupabaseStorageService } from "./storage/supabase-storage.service";

/**
 * Composition root: modules obtain infrastructure through these accessors and never
 * construct providers themselves. Tests swap implementations with `overrideServices`.
 */
interface Services {
  storage: StorageService;
  jobs: JobService;
  imageValidation: ImageValidationService;
  metadata: MetadataService;
  geo: GeoValidationService;
}

let overrides: Partial<Services> = {};
let cache: Partial<Services> = {};

export function storage(): StorageService {
  return (overrides.storage ??= cache.storage ??=
    new SupabaseStorageService(getEnv().UPLOAD_URL_TTL_SECONDS));
}

export function jobs(): JobService {
  return (overrides.jobs ??= cache.jobs ??= new InngestJobService());
}

/**
 * AI image validation (Developer 2 provider). `mock` is refused in production by env validation.
 */
export function imageValidation(): ImageValidationService {
  if (overrides.imageValidation) return overrides.imageValidation;
  if (cache.imageValidation) return cache.imageValidation;
  const provider = getEnv().IMAGE_VALIDATION_PROVIDER;
  if (provider === "mock") return (cache.imageValidation = new MockImageValidationService());
  const env = getEnv();
  // env validation guarantees both values when provider=openai.
  return (cache.imageValidation = createOpenAIImageValidationService({
    apiKey: env.OPENAI_API_KEY ?? "",
    visionModel: env.OPENAI_VISION_MODEL ?? "",
    moderationModel: env.OPENAI_MODERATION_MODEL,
    timeoutMs: env.OPENAI_TIMEOUT_MS,
    maxEdgePx: env.AI_MAX_IMAGE_EDGE_PX,
    storage: storage(),
  }));
}

/** Image file validation + EXIF metadata (Developer 1 implementation, shared contract). */
export function metadata(): MetadataService {
  return (overrides.metadata ??= cache.metadata ??= new SharpExifMetadataService());
}

/** PostGIS point/zone checks (Developer 1 implementation, shared contract). */
export function geo(): GeoValidationService {
  return (overrides.geo ??= cache.geo ??= new PostgisGeoValidationService());
}

/** Test hook. Never call from application code. */
export function overrideServices(next: Partial<Services>): void {
  overrides = { ...next };
  cache = {};
}
