/**
 * Builds synthetic JPEGs with controlled EXIF (GPS, capture time, offset, orientation).
 * Test and demo data only — no real photos or device identifiers.
 */
import sharp from "sharp";

const ASCII = 2;
const SHORT = 3;
const LONG = 4;
const RATIONAL = 5;

interface Entry {
  tag: number;
  type: number;
  count: number;
  data: Uint8Array;
}

function u16(n: number) {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, n, true);
  return b;
}
function u32(n: number) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};
const ascii = (tag: number, s: string): Entry => {
  const data = new TextEncoder().encode(`${s}\0`);
  return { tag, type: ASCII, count: data.length, data };
};
const short = (tag: number, n: number): Entry => ({
  tag,
  type: SHORT,
  count: 1,
  data: concat([u16(n), u16(0)]),
});
const long = (tag: number, n: number): Entry => ({ tag, type: LONG, count: 1, data: u32(n) });
const rationals = (tag: number, values: [number, number][]): Entry => ({
  tag,
  type: RATIONAL,
  count: values.length,
  data: concat(values.flatMap(([n, d]) => [u32(n), u32(d)])),
});

const padded = (n: number) => n + (n % 2);
function ifdLength(entries: Entry[]) {
  return (
    2 +
    12 * entries.length +
    4 +
    entries.reduce((n, e) => n + (e.data.length > 4 ? padded(e.data.length) : 0), 0)
  );
}
function writeIfd(entries: Entry[], offset: number): Uint8Array {
  const sorted = [...entries].sort((a, b) => a.tag - b.tag);
  const head: Uint8Array[] = [u16(sorted.length)];
  const tail: Uint8Array[] = [];
  let dataOffset = offset + 2 + 12 * sorted.length + 4;
  for (const e of sorted) {
    head.push(u16(e.tag), u16(e.type), u32(e.count));
    if (e.data.length <= 4) {
      const v = new Uint8Array(4);
      v.set(e.data);
      head.push(v);
    } else {
      head.push(u32(dataOffset));
      const d = new Uint8Array(padded(e.data.length));
      d.set(e.data);
      tail.push(d);
      dataOffset += d.length;
    }
  }
  head.push(u32(0));
  return concat([...head, ...tail]);
}

function dms(value: number): [number, number][] {
  // Work in integer 1/10000 seconds so floating-point error cannot produce 60".
  const total = Math.round(Math.abs(value) * 3600 * 10000);
  const d = Math.floor(total / (3600 * 10000));
  const m = Math.floor((total % (3600 * 10000)) / (60 * 10000));
  const s = total % (60 * 10000);
  return [
    [d, 1],
    [m, 1],
    [s, 10000],
  ];
}

export interface SyntheticExif {
  gps?: { latitude: number; longitude: number };
  /** "YYYY:MM:DD HH:MM:SS" wall-clock time. */
  dateTimeOriginal?: string;
  /** e.g. "+03:00" */
  offsetTimeOriginal?: string;
  orientation?: number;
}

export function buildExifTiff(exif: SyntheticExif): Uint8Array {
  const exifIfd: Entry[] = [];
  if (exif.dateTimeOriginal) exifIfd.push(ascii(0x9003, exif.dateTimeOriginal));
  if (exif.offsetTimeOriginal) exifIfd.push(ascii(0x9011, exif.offsetTimeOriginal));
  const gpsIfd: Entry[] = [];
  if (exif.gps) {
    gpsIfd.push(
      ascii(0x0001, exif.gps.latitude >= 0 ? "N" : "S"),
      rationals(0x0002, dms(exif.gps.latitude)),
      ascii(0x0003, exif.gps.longitude >= 0 ? "E" : "W"),
      rationals(0x0004, dms(exif.gps.longitude)),
    );
  }
  const ifd0: Entry[] = [];
  if (exif.orientation) ifd0.push(short(0x0112, exif.orientation));
  const exifPtr = exifIfd.length ? long(0x8769, 0) : null;
  const gpsPtr = gpsIfd.length ? long(0x8825, 0) : null;
  if (exifPtr) ifd0.push(exifPtr);
  if (gpsPtr) ifd0.push(gpsPtr);

  const o0 = 8;
  const oExif = o0 + ifdLength(ifd0);
  const oGps = oExif + (exifIfd.length ? ifdLength(exifIfd) : 0);
  if (exifPtr) exifPtr.data = u32(oExif);
  if (gpsPtr) gpsPtr.data = u32(oGps);

  const header = concat([new TextEncoder().encode("II"), u16(42), u32(o0)]);
  return concat([
    header,
    writeIfd(ifd0, o0),
    ...(exifIfd.length ? [writeIfd(exifIfd, oExif)] : []),
    ...(gpsIfd.length ? [writeIfd(gpsIfd, oGps)] : []),
  ]);
}

/** Inserts an APP1/Exif segment right after the JPEG SOI marker. */
export function injectExif(jpeg: Uint8Array, exif: SyntheticExif): Uint8Array {
  if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) throw new Error("not a JPEG");
  const tiff = buildExifTiff(exif);
  const payload = concat([new TextEncoder().encode("Exif\0\0"), tiff]);
  const length = payload.length + 2;
  if (length > 0xffff) throw new Error("EXIF too large");
  const app1 = concat([new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff]), payload]);
  return concat([jpeg.slice(0, 2), app1, jpeg.slice(2)]);
}

/** A colourful synthetic JPEG (gradient + shapes), optionally with EXIF. */
export async function syntheticJpeg(
  options: { width?: number; height?: number; seed?: number; exif?: SyntheticExif } = {},
): Promise<Uint8Array> {
  const width = options.width ?? 640;
  const height = options.height ?? 480;
  const seed = options.seed ?? 1;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${String((seed * 47) % 360)},70%,45%)"/>
      <stop offset="1" stop-color="hsl(${String((seed * 91 + 120) % 360)},70%,25%)"/>
    </linearGradient></defs>
    <rect width="100%" height="100%" fill="url(#g)"/>
    <circle cx="${String((seed * 37) % width)}" cy="${String(height / 2)}" r="${String(height / 4)}" fill="white" opacity="0.35"/>
  </svg>`;
  const jpeg = new Uint8Array(await sharp(Buffer.from(svg)).jpeg({ quality: 85 }).toBuffer());
  return options.exif ? injectExif(jpeg, options.exif) : jpeg;
}
