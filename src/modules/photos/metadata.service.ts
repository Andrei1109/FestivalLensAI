import exifr from "exifr";
import sharp from "sharp";
import type {
  CaptureTime,
  DetectedImageFormat,
  FileValidationResult,
  GpsCoordinates,
  ImageMetadata,
  MetadataIssueCode,
  MetadataService,
} from "@/shared/contracts/metadata";
import { parseLocalDateTime, parseOffset } from "@/shared/time/zoned";

/**
 * PHOTO-03 / PHOTO-04 — file validation (real signature + full decode) and EXIF extraction.
 * EXIF is untrusted: values are range-checked; device identifiers are never read.
 */
const CONTENT_TYPES: Record<Exclude<DetectedImageFormat, "heic">, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export function detectFormat(bytes: Uint8Array): DetectedImageFormat | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((b, i) => bytes[i] === b)) return "png";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(4, 8) === "ftyp" && ["heic", "heix", "mif1", "msf1", "hevc"].includes(ascii(8, 12)))
    return "heic";
  return null;
}

const EXIF_FIELDS = [
  "Orientation",
  "DateTimeOriginal",
  "CreateDate",
  "OffsetTimeOriginal",
  "OffsetTime",
  "GPSLatitude",
  "GPSLatitudeRef",
  "GPSLongitude",
  "GPSLongitudeRef",
  "GPSDateStamp",
  "GPSTimeStamp",
  "Make",
  "Model",
] as const;

type RawExif = Partial<Record<(typeof EXIF_FIELDS)[number], unknown>>;

function dmsToDecimal(value: unknown, ref: unknown, positive: string): number | null {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    !value.every((v) => typeof v === "number" && Number.isFinite(v))
  ) {
    return null;
  }
  const [d, m, s] = value as [number, number, number];
  // Some encoders round 59.99" up to 60"; anything beyond is malformed.
  if (d < 0 || m < 0 || m >= 60 || s < 0 || s > 60) return null;
  const decimal = d + m / 60 + s / 3600;
  return typeof ref === "string" && ref.toUpperCase() !== positive ? -decimal : decimal;
}

function extractGps(exif: RawExif, issues: MetadataIssueCode[]): GpsCoordinates | null {
  if (exif.GPSLatitude === undefined && exif.GPSLongitude === undefined) {
    issues.push("MISSING_GPS");
    return null;
  }
  const latitude = dmsToDecimal(exif.GPSLatitude, exif.GPSLatitudeRef, "N");
  const longitude = dmsToDecimal(exif.GPSLongitude, exif.GPSLongitudeRef, "E");
  if (
    latitude === null ||
    longitude === null ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    (latitude === 0 && longitude === 0)
  ) {
    issues.push("INVALID_GPS");
    return null;
  }
  return { latitude, longitude };
}

function extractCaptureTime(exif: RawExif, issues: MetadataIssueCode[]): CaptureTime {
  const raw = [exif.DateTimeOriginal, exif.CreateDate].find((v) => typeof v === "string");
  if (typeof raw === "string") {
    const local = parseLocalDateTime(raw);
    if (!local) {
      issues.push("INVALID_TIMESTAMP");
      return { kind: "invalid", raw: raw.slice(0, 32) };
    }
    const offset = parseOffset(
      typeof exif.OffsetTimeOriginal === "string"
        ? exif.OffsetTimeOriginal
        : typeof exif.OffsetTime === "string"
          ? exif.OffsetTime
          : undefined,
    );
    const naive = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
    if (offset !== null)
      return { kind: "exact", instant: new Date(naive - offset * 60_000), source: "exif_offset" };
    const gps = gpsInstant(exif);
    // A GPS UTC timestamp consistent with the local time (within 14 h) pins the instant.
    if (gps && Math.abs(gps.getTime() - naive) <= 14 * 3600_000)
      return { kind: "exact", instant: gps, source: "gps_timestamp" };
    const pad = (n: number, w = 2) => String(n).padStart(w, "0");
    return {
      kind: "local",
      localDateTime: `${pad(local.year, 4)}-${pad(local.month)}-${pad(local.day)}T${pad(local.hour)}:${pad(local.minute)}:${pad(local.second)}`,
    };
  }
  const gps = gpsInstant(exif);
  if (gps) return { kind: "exact", instant: gps, source: "gps_timestamp" };
  issues.push("MISSING_TIMESTAMP");
  return { kind: "missing" };
}

function gpsInstant(exif: RawExif): Date | null {
  if (typeof exif.GPSDateStamp !== "string" || !Array.isArray(exif.GPSTimeStamp)) return null;
  const [h, m, s] = exif.GPSTimeStamp as unknown[];
  if (typeof h !== "number" || typeof m !== "number" || typeof s !== "number") return null;
  const local = parseLocalDateTime(
    `${exif.GPSDateStamp} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(Math.floor(s)).padStart(2, "0")}`,
  );
  if (!local) return null;
  return new Date(Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second));
}

export class SharpExifMetadataService implements MetadataService {
  async validateImageFile(
    bytes: Uint8Array,
    limits: { maxBytes: number; maxPixels: number },
  ): Promise<FileValidationResult> {
    if (bytes.byteLength > limits.maxBytes) return { ok: false, code: "FILE_TOO_LARGE" };
    const format = detectFormat(bytes);
    if (format === null) return { ok: false, code: "INVALID_FILE" };
    // HEIC decoding is not available in the bundled libvips build (ADR: HEIC disabled).
    if (format === "heic") return { ok: false, code: "UNSUPPORTED_FORMAT" };
    try {
      const meta = await sharp(bytes, { limitInputPixels: false, failOn: "error" }).metadata();
      if (!meta.width || !meta.height) return { ok: false, code: "INVALID_FILE" };
      if (meta.width * meta.height > limits.maxPixels) return { ok: false, code: "IMAGE_TOO_LARGE" };
      // Full decode (cheap thumbnail) proves the body is not truncated or corrupt.
      await sharp(bytes, { limitInputPixels: limits.maxPixels, failOn: "error" })
        .resize(32, 32, { fit: "inside" })
        .toBuffer();
    } catch {
      return { ok: false, code: "INVALID_FILE" };
    }
    return { ok: true, format, contentType: CONTENT_TYPES[format] };
  }

  async extractMetadata(bytes: Uint8Array): Promise<ImageMetadata> {
    const format = detectFormat(bytes);
    if (format === null || format === "heic") throw new Error("extractMetadata requires a validated image");
    const meta = await sharp(bytes, { limitInputPixels: false }).metadata();
    const issues: MetadataIssueCode[] = [];
    let exif: RawExif = {};
    try {
      const parsed = (await exifr.parse(Buffer.from(bytes), {
        pick: [...EXIF_FIELDS],
        reviveValues: false,
        translateValues: false,
        mergeOutput: true,
      })) as RawExif | undefined;
      if (parsed) exif = parsed;
      else issues.push("NO_EXIF");
    } catch {
      issues.push("CORRUPTED_EXIF");
    }
    const gps = extractGps(exif, issues);
    const captureTime = extractCaptureTime(exif, issues);
    if (issues.includes("NO_EXIF") && format === "png") issues.push("LIKELY_SCREENSHOT");
    const orientation =
      typeof exif.Orientation === "number" && exif.Orientation >= 1 && exif.Orientation <= 8
        ? exif.Orientation
        : null;
    // Dimensions as displayed (EXIF orientations 5..8 swap width/height).
    const swap = orientation !== null && orientation >= 5;
    return {
      format,
      width: swap ? meta.height : meta.width,
      height: swap ? meta.width : meta.height,
      orientation,
      gps,
      captureTime,
      issues,
    };
  }
}
