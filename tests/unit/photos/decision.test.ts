import { describe, expect, it } from "vitest";
import { aiChecks, decide, duplicateCheck, fileCheck, hasHardFailure } from "@/modules/photos/decision";

const ai = (decision: "approved" | "rejected" | "manual_review", flagged = false) => ({
  decision,
  reasons: [],
  provider: "mock",
  moderation: { flagged, categories: flagged ? ["violence"] : [] },
});

describe("photo decision (PHOTO-08)", () => {
  it("approves when every check passes", () => {
    const checks = [fileCheck(null), duplicateCheck("none"), ...aiChecks(ai("approved"))];
    expect(decide(checks)).toEqual({ moderationStatus: "APPROVED", reasonCodes: [] });
  });

  it("rejects on any hard failure and reports the reasons", () => {
    const checks = [fileCheck(null), duplicateCheck("same_uploader")];
    expect(hasHardFailure(checks)).toBe(true);
    expect(decide(checks)).toEqual({
      moderationStatus: "REJECTED",
      reasonCodes: ["DUPLICATE_IMAGE"],
    });
    expect(decide([fileCheck("IMAGE_TOO_LARGE")]).reasonCodes).toEqual(["FILE_TOO_LARGE"]);
  });

  it("sends uncertain cases to manual review", () => {
    expect(decide([duplicateCheck("other_uploader")]).moderationStatus).toBe("PENDING_REVIEW");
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
