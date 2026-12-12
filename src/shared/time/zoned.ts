/**
 * Interprets a wall-clock time (no offset) in an IANA timezone, DST-aware.
 * Returns every instant that displays as that local time:
 *   0 results → the local time does not exist (spring-forward gap)
 *   2 results → ambiguous (fall-back overlap)
 */
export function offsetMinutes(timeZone: string, instant: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return Math.round((asUtc - Math.floor(instant.getTime() / 1000) * 1000) / 60_000);
}

export interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const EXIF_LOCAL = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/;

/** Parses EXIF "YYYY:MM:DD HH:MM:SS" (or ISO-like). Returns null when malformed or out of range. */
export function parseLocalDateTime(raw: string): LocalDateTime | null {
  const m = EXIF_LOCAL.exec(raw.trim());
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59)
    return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return { year, month, day, hour, minute, second };
}

export function resolveLocalTime(local: LocalDateTime, timeZone: string): Date[] {
  const naive = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  const candidates = new Set<number>();
  for (const probeOffset of [-36, -12, 0, 12, 36].map((h) => h * 3600_000)) {
    const offset = offsetMinutes(timeZone, new Date(naive + probeOffset));
    const instant = naive - offset * 60_000;
    if (offsetMinutes(timeZone, new Date(instant)) === offset) candidates.add(instant);
  }
  return [...candidates].sort((a, b) => a - b).map((t) => new Date(t));
}

/** Parses an EXIF offset such as "+03:00" / "-0500" into minutes. */
export function parseOffset(raw: string | undefined): number | null {
  if (!raw) return null;
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  const minutes = Number(m[2]) * 60 + Number(m[3]);
  if (minutes > 14 * 60) return null;
  return (m[1] === "-" ? -1 : 1) * minutes;
}
