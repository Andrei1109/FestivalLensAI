import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { detectFormat, SharpExifMetadataService } from "@/modules/photos/metadata.service";
import { syntheticJpeg } from "@tests/fixtures/exif-builder";

const svc = new SharpExifMetadataService();
const limits = { maxBytes: 5 * 1024 * 1024, maxPixels: 10_000_000 };

describe("file validation (PHOTO-03)", () => {
  it("detects real formats from magic bytes", async () => {
    const png = new Uint8Array(
      await sharp({ create: { width: 4, height: 4, channels: 3, background: "red" } })
        .png()
        .toBuffer(),
    );
    const webp = new Uint8Array(
      await sharp({ create: { width: 4, height: 4, channels: 3, background: "red" } })
        .webp()
        .toBuffer(),
    );
    expect(detectFormat(await syntheticJpeg())).toBe("jpeg");
    expect(detectFormat(png)).toBe("png");
    expect(detectFormat(webp)).toBe("webp");
    expect(detectFormat(new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypheic")]))).toBe("heic");
    expect(detectFormat(new TextEncoder().encode("<html>not an image</html>"))).toBeNull();
  });

  it("accepts a valid JPEG and rejects disguised, truncated, oversized and HEIC files", async () => {
    const jpeg = await syntheticJpeg();
    expect(await svc.validateImageFile(jpeg, limits)).toEqual({
      ok: true,
      format: "jpeg",
      contentType: "image/jpeg",
    });
    expect(await svc.validateImageFile(new TextEncoder().encode("GIF89a fake"), limits)).toEqual({
      ok: false,
      code: "INVALID_FILE",
    });
    expect(await svc.validateImageFile(jpeg.slice(0, Math.floor(jpeg.length / 3)), limits)).toEqual({
      ok: false,
      code: "INVALID_FILE",
    });
    expect(await svc.validateImageFile(jpeg, { ...limits, maxBytes: 100 })).toEqual({
      ok: false,
      code: "FILE_TOO_LARGE",
    });
    expect(await svc.validateImageFile(jpeg, { ...limits, maxPixels: 1000 })).toEqual({
      ok: false,
      code: "IMAGE_TOO_LARGE",
    });
    const heic = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypheic"), 0, 0, 0, 0]);
    expect(await svc.validateImageFile(heic, limits)).toEqual({ ok: false, code: "UNSUPPORTED_FORMAT" });
  });
});

describe("metadata extraction (PHOTO-04)", () => {
  it("reads GPS and an exact capture time from EXIF with offset", async () => {
    const jpeg = await syntheticJpeg({
      exif: {
        gps: { latitude: 44.4268, longitude: -26.1025 },
        dateTimeOriginal: "2027:07:11 21:15:30",
        offsetTimeOriginal: "+03:00",
      },
    });
    const meta = await svc.extractMetadata(jpeg);
    expect(meta.gps?.latitude).toBeCloseTo(44.4268, 4);
    expect(meta.gps?.longitude).toBeCloseTo(-26.1025, 4);
    expect(meta.captureTime).toEqual({
      kind: "exact",
      instant: new Date("2027-07-11T18:15:30Z"),
      source: "exif_offset",
    });
    expect(meta.issues).toEqual([]);
  });

  it("reads coordinates that are prone to floating-point rounding", async () => {
    const meta = await svc.extractMetadata(
      await syntheticJpeg({ exif: { gps: { latitude: 47.15, longitude: 27.58 } } }),
    );
    expect(meta.gps?.latitude).toBeCloseTo(47.15, 5);
    expect(meta.gps?.longitude).toBeCloseTo(27.58, 5);
  });

  it("returns local wall-clock time when EXIF has no offset", async () => {
    const meta = await svc.extractMetadata(
      await syntheticJpeg({ exif: { dateTimeOriginal: "2027:07:11 21:15:30" } }),
    );
    expect(meta.captureTime).toEqual({ kind: "local", localDateTime: "2027-07-11T21:15:30" });
    expect(meta.issues).toContain("MISSING_GPS");
  });

  it("flags missing EXIF, invalid timestamps and invalid GPS", async () => {
    const none = await svc.extractMetadata(await syntheticJpeg());
    expect(none.captureTime).toEqual({ kind: "missing" });
    expect(none.gps).toBeNull();
    const bad = await svc.extractMetadata(
      await syntheticJpeg({
        exif: { dateTimeOriginal: "2027:13:45 99:00:00", gps: { latitude: 0, longitude: 0 } },
      }),
    );
    expect(bad.captureTime.kind).toBe("invalid");
    expect(bad.issues).toEqual(expect.arrayContaining(["INVALID_TIMESTAMP", "INVALID_GPS"]));
  });

  it("reports displayed dimensions for rotated images", async () => {
    const meta = await svc.extractMetadata(
      await syntheticJpeg({ width: 600, height: 400, exif: { orientation: 6 } }),
    );
    expect(meta).toMatchObject({ orientation: 6, width: 400, height: 600 });
  });
});
