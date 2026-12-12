import { describe, expect, it } from "vitest";
import { cosine, scanConsistent, searchInput } from "@/modules/face-recognition/search.service";

const unit = (angle: number) => [Math.cos(angle), Math.sin(angle)];

describe("live face scan", () => {
  it("defaults to a single selfie frame and bounds the frame count", () => {
    expect(searchInput.parse({ consentAccepted: true, consentVersion: "2026-12" }).frames).toBe(1);
    expect(
      searchInput.safeParse({ consentAccepted: true, consentVersion: "2026-12", frames: 5 }).success,
    ).toBe(true);
    expect(
      searchInput.safeParse({ consentAccepted: true, consentVersion: "2026-12", frames: 6 }).success,
    ).toBe(false);
    expect(
      searchInput.safeParse({ consentAccepted: true, consentVersion: "2026-12", frames: 0 }).success,
    ).toBe(false);
  });

  it("computes cosine similarity", () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosine([0, 0], [1, 0])).toBe(0);
  });

  it("accepts frames of one person and rejects a frame of someone else", () => {
    // cos(60°) = 0.5 is above the 0.4 floor; cos(75°) ≈ 0.26 is below it.
    const turned = (60 * Math.PI) / 180;
    const other = (75 * Math.PI) / 180;
    expect(scanConsistent([unit(0), unit(turned), unit(-turned)], "remote")).toBe(true);
    expect(scanConsistent([unit(0), unit(turned), unit(other)], "remote")).toBe(false);
    expect(scanConsistent([unit(0), unit(other)], "opencv")).toBe(false);
  });

  it("skips the check for the synthetic mock provider only", () => {
    expect(scanConsistent([unit(0), unit(Math.PI / 2)], "mock")).toBe(true);
    expect(scanConsistent([], "remote")).toBe(true);
  });
});
