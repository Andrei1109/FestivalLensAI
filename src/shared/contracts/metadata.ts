/**
 * CORE-09 / PHOTO-04 — Image metadata contract.
 * Owner: Developer 1. Consumers: photos pipeline, Developer 2 (challenge submissions).
 *
 * EXIF data is untrusted and may be missing or forged. Results are signals, not proof.
 * Device serial numbers and other device identifiers are never extracted.
 */
export const METADATA_CONTRACT_VERSION = "1.0.0";

export type DetectedImageFormat = "jpeg" | "png" | "webp" | "heic";

export interface GpsCoordinates {
  /** WGS84 */
  latitude: number;
  longitude: number;
}

export type CaptureTime =
  /** EXIF had an explicit offset: the instant is exact. */
  | { kind: "exact"; instant: Date; source: "exif_offset" | "gps_timestamp" }
  /** Local wall-clock time without offset: must be interpreted in the festival timezone. */
  | { kind: "local"; localDateTime: string }
  | { kind: "missing" }
  | { kind: "invalid"; raw: string };

export type MetadataIssueCode =
  | "NO_EXIF"
  | "CORRUPTED_EXIF"
  | "MISSING_GPS"
  | "INVALID_GPS"
  | "MISSING_TIMESTAMP"
  | "INVALID_TIMESTAMP"
  | "LIKELY_SCREENSHOT"
  | "LIKELY_MESSAGING_EXPORT";

export interface ImageMetadata {
  format: DetectedImageFormat;
  width: number;
  height: number;
  /** EXIF orientation 1..8, or null when absent. */
  orientation: number | null;
  gps: GpsCoordinates | null;
  captureTime: CaptureTime;
  issues: MetadataIssueCode[];
}

export type FileValidationErrorCode =
  "INVALID_FILE" | "FILE_TOO_LARGE" | "UNSUPPORTED_FORMAT" | "IMAGE_TOO_LARGE";

export type FileValidationResult =
  | { ok: true; format: DetectedImageFormat; contentType: string }
  | { ok: false; code: FileValidationErrorCode };

export interface MetadataService {
  /** Checks the real file signature (magic bytes), size and dimension limits. */
  validateImageFile(
    bytes: Uint8Array,
    limits: { maxBytes: number; maxPixels: number },
  ): Promise<FileValidationResult>;
  /** Extracts metadata from the ORIGINAL bytes (before any transformation). */
  extractMetadata(bytes: Uint8Array): Promise<ImageMetadata>;
}
