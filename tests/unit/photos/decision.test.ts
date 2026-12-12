import { describe, expect, it } from "vitest";
import {
  aiChecks,
  decide,
  duplicateCheck,
  fileCheck,
  hasHardFailure,
  locationCheck,
  timestampCheck,
  type TimeWindow,
} from "@/modules/photos/decision";

const window: TimeWindow = {
  startsAt: new Date("2027-07-10T09:00:00Z"),
  endsAt: new Date("2027-07-13T03:00:00Z"),
  timezone: "Europe/Bucharest",
  toleranceMinutes: 60,
  notAfter: new Date("2027-07-14T00:00:00Z"),
};
const ai = (decision: "approved" | "rejected" | "manual_review", flagged = false) => ({
  decision,
  reasons: [],
  provider: "mock",
  moderation: { flagged, categories: flagged ? ["violence"] : [] },
});

describe("photo decision (PHOTO-08)", () => {
  it("approves when every check passes", () => {
    const checks = [
      fileCheck(null),
      duplicateCheck("none"),
      locationCheck({ status: "inside" }, "manual_review"),
      timestampCheck(
        { kind: "exact", instant: new Date("2027-07-11T18:00:00Z"), source: "exif_offset" },
        window,
      ),
      ...aiChecks(ai("approved")),
    ];
    expect(decide(checks)).toEqual({ moderationStatus: "APPROVED", reasonCodes: [] });
  });

  it("rejects on any hard failure and reports the reasons", () => {
    const checks = [
      fileCheck(null),
      duplicateCheck("same_uploader"),
      locationCheck({ status: "outside", reasonCode: "OUTSIDE_ZONE" }, "manual_review"),
    ];
    expect(hasHardFailure(checks)).toBe(true);
    expect(decide(checks)).toEqual({
      moderationStatus: "REJECTED",
      reasonCodes: ["DUPLICATE_IMAGE", "OUTSIDE_FESTIVAL_ZONE"],
    });
    expect(decide([fileCheck("IMAGE_TOO_LARGE")]).reasonCodes).toEqual(["FILE_TOO_LARGE"]);
  });

  it("sends uncertain cases to manual review", () => {
    expect(decide([duplicateCheck("other_uploader")]).moderationStatus).toBe("PENDING_REVIEW");
    const missingGps = locationCheck(
      { status: "unknown", reasonCode: "MISSING_COORDINATES" },
      "manual_review",
    );
    expect(decide([missingGps])).toEqual({
      moderationStatus: "PENDING_REVIEW",
      reasonCodes: ["MISSING_GPS", "MANUAL_REVIEW_REQUIRED"],
    });
    expect(locationCheck({ status: "unknown", reasonCode: "MISSING_COORDINATES" }, "reject").outcome).toBe(
      "FAIL",
    );
  });

  it("does not penalise festivals without a configured boundary", () => {
    expect(locationCheck({ status: "unknown", reasonCode: "NO_ZONE_CONFIGURED" }, "reject").outcome).toBe(
      "UNKNOWN",
    );
  });

  it("never auto-approves when AI is unavailable, and rejects flagged content", () => {
    expect(decide(aiChecks({ error: "unavailable" }))).toEqual({
      moderationStatus: "PENDING_REVIEW",
      reasonCodes: ["AI_PROVIDER_UNAVAILABLE", "MANUAL_REVIEW_REQUIRED"],
    });
    expect(decide(aiChecks(ai("approved", true)))).toEqual({
      moderationStatus: "REJECTED",
      reasonCodes: ["CONTENT_REJECTED"],
    });
    expect(decide(aiChecks(ai("manual_review"))).moderationStatus).toBe("PENDING_REVIEW");
    expect(aiChecks({ skipped: true })).toEqual([]);
  });
});

describe("timestamp check (PHOTO-06)", () => {
  it("interprets local EXIF time in the festival timezone", () => {
    const res = timestampCheck({ kind: "local", localDateTime: "2027-07-11T21:00:00" }, window);
    expect(res.outcome).toBe("PASS");
    expect(res.capturedAt).toEqual(new Date("2027-07-11T18:00:00Z"));
  });

  it("applies the tolerance at the edges", () => {
    const justBefore = new Date(window.startsAt.getTime() - 59 * 60_000);
    const tooEarly = new Date(window.startsAt.getTime() - 61 * 60_000);
    expect(
      timestampCheck({ kind: "exact", instant: justBefore, source: "exif_offset" }, window).outcome,
    ).toBe("PASS");
    expect(timestampCheck({ kind: "exact", instant: tooEarly, source: "exif_offset" }, window)).toMatchObject(
      {
        outcome: "FAIL",
        reasonCode: "OUTSIDE_FESTIVAL_TIME",
      },
    );
  });

  it("reviews missing, invalid, future and non-existent local times", () => {
    expect(timestampCheck({ kind: "missing" }, window).outcome).toBe("REVIEW");
    expect(timestampCheck({ kind: "invalid", raw: "x" }, window).outcome).toBe("REVIEW");
    const future = timestampCheck(
      { kind: "exact", instant: new Date("2027-08-01T00:00:00Z"), source: "exif_offset" },
      window,
    );
    expect(future.details).toEqual({ reason: "CAPTURE_TIME_IN_FUTURE" });
    const gap = timestampCheck(
      { kind: "local", localDateTime: "2027-03-28T03:30:00" },
      { ...window, notAfter: new Date("2028-01-01T00:00:00Z") },
    );
    expect(gap.details).toEqual({ reason: "NONEXISTENT_LOCAL_TIME" });
  });

  it("reviews ambiguous local times that straddle the window edge", () => {
    // Fall-back night: 03:30 local happens at 00:30Z and 01:30Z.
    const edge: TimeWindow = {
      ...window,
      startsAt: new Date("2027-10-31T01:00:00Z"),
      endsAt: new Date("2027-10-31T05:00:00Z"),
      toleranceMinutes: 0,
      notAfter: new Date("2027-11-01T00:00:00Z"),
    };
    const res = timestampCheck({ kind: "local", localDateTime: "2027-10-31T03:30:00" }, edge);
    expect(res.details).toEqual({ reason: "AMBIGUOUS_LOCAL_TIME" });
  });
});
