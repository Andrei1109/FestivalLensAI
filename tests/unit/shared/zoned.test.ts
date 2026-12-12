import { describe, expect, it } from "vitest";
import { parseLocalDateTime, parseOffset, resolveLocalTime } from "@/shared/time/zoned";

const local = (s: string) => {
  const v = parseLocalDateTime(s);
  if (!v) throw new Error("bad fixture");
  return v;
};

describe("local time in festival timezone (PHOTO-06)", () => {
  it("resolves an ordinary summer time", () => {
    expect(resolveLocalTime(local("2027:07:11 21:15:30"), "Europe/Bucharest")).toEqual([
      new Date("2027-07-11T18:15:30Z"),
    ]);
  });

  it("detects the spring-forward gap (non-existent local time)", () => {
    // Europe/Bucharest: 2027-03-28 03:00 → 04:00
    expect(resolveLocalTime(local("2027:03:28 03:30:00"), "Europe/Bucharest")).toEqual([]);
  });

  it("detects the fall-back overlap (ambiguous local time)", () => {
    // Europe/Bucharest: 2027-10-31 04:00 → 03:00
    expect(resolveLocalTime(local("2027:10:31 03:30:00"), "Europe/Bucharest")).toEqual([
      new Date("2027-10-31T00:30:00Z"),
      new Date("2027-10-31T01:30:00Z"),
    ]);
  });

  it("works for UTC and negative offsets", () => {
    expect(resolveLocalTime(local("2027-01-01 00:00:00"), "UTC")).toEqual([new Date("2027-01-01T00:00:00Z")]);
    expect(resolveLocalTime(local("2027:07:04 20:00:00"), "America/New_York")).toEqual([
      new Date("2027-07-05T00:00:00Z"),
    ]);
  });

  it("rejects malformed values", () => {
    expect(parseLocalDateTime("2027:02:30 10:00:00")).toBeNull();
    expect(parseLocalDateTime("yesterday")).toBeNull();
    expect(parseOffset("+03:00")).toBe(180);
    expect(parseOffset("-0530")).toBe(-330);
    expect(parseOffset("+25:00")).toBeNull();
  });
});
