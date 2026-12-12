import { describe, expect, it } from "vitest";
import { decideSubmission, evaluateAll, type EvaluationInput } from "@/modules/challenges/domain/evaluate";
import {
  rulesSchema,
  templateIssues,
  toVisualRule,
  type ChallengeRule,
} from "@/modules/challenges/domain/rules";
import { normalizeCode, rewardCode, rewardCodeHash } from "@/modules/rewards/codes";
import { csvCell, toCsv } from "@/modules/brand-analytics/csv";

const ZONE = "00000000-0000-4000-8000-0000000000aa";
const rules = rulesSchema.parse([
  { id: "zone", type: "required_zone", zoneIds: [ZONE] },
  { id: "time", type: "capture_time_window" },
  { id: "logo", type: "required_logo", brandName: "Fizzy" },
  { id: "extra", type: "visual_context", description: "a stage", required: false },
]);
const start = new Date("2026-07-01T10:00:00Z");
const end = new Date("2026-07-01T22:00:00Z");

function input(over: Partial<EvaluationInput> = {}): EvaluationInput {
  return {
    rules,
    gpsPolicy: "REQUIRED",
    gps: { latitude: 44.4, longitude: 26.1 },
    captureTime: { kind: "exact", instant: new Date("2026-07-01T12:00:00Z"), source: "exif_offset" },
    timezone: "Europe/Bucharest",
    challengeWindow: { startsAt: start, endsAt: end },
    submittedAt: new Date("2026-07-01T12:05:00Z"),
    zoneHits: new Map([[ZONE, true]]),
    ai: {
      decision: "approved",
      reasons: [],
      provider: "mock",
      moderation: { flagged: false, categories: [] },
      ruleResults: [
        { ruleId: "logo", outcome: "pass", confidence: 0.9 },
        { ruleId: "extra", outcome: "fail", confidence: 0.9 },
      ],
    },
    ...over,
  };
}

describe("rule schema", () => {
  it("rejects duplicate ids, unknown types and bad windows", () => {
    expect(
      rulesSchema.safeParse([
        { id: "a", type: "festival_context" },
        { id: "a", type: "festival_context" },
      ]).success,
    ).toBe(false);
    expect(rulesSchema.safeParse([{ id: "a", type: "teleport" }]).success).toBe(false);
    expect(
      rulesSchema.safeParse([
        { id: "t", type: "capture_time_window", from: "2026-07-02T00:00:00Z", to: "2026-07-01T00:00:00Z" },
      ]).success,
    ).toBe(false);
    expect(rulesSchema.safeParse([]).success).toBe(false);
  });

  it("checks template support and required types", () => {
    const t = {
      id: "selfie_with_logo",
      supported_rule_types: ["minimum_people", "required_logo"],
      required_rule_types: ["required_logo"],
    };
    const ok = rulesSchema.parse([{ id: "l", type: "required_logo", brandName: "X" }]);
    expect(templateIssues(t, ok)).toEqual([]);
    const missing = rulesSchema.parse([{ id: "p", type: "minimum_people", count: 1 }]);
    expect(templateIssues(t, missing)).toHaveLength(1);
    const unsupported = rulesSchema.parse([
      ...ok,
      { id: "z", type: "required_zone", zoneIds: [ZONE] },
    ] as unknown[]);
    expect(templateIssues(t, unsupported)[0]?.path).toBe("rules.1.type");
  });

  it("builds server-side requirement text; geo rules are not visual", () => {
    const logo = toVisualRule(rules[2] as ChallengeRule);
    expect(logo?.description).toContain('"Fizzy"');
    expect(toVisualRule(rules[0] as ChallengeRule)).toBeNull();
  });
});

describe("submission evaluation", () => {
  it("approves when every required rule passes (optional failures ignored)", () => {
    const d = decideSubmission(evaluateAll(input()));
    expect(d).toEqual({ validationStatus: "APPROVED", moderationStatus: "PASSED", reasonCodes: [] });
  });

  it("outside the zone or out of the window rejects", () => {
    expect(
      decideSubmission(evaluateAll(input({ zoneHits: new Map([[ZONE, false]]) }))).reasonCodes,
    ).toContain("OUTSIDE_ZONE");
    const early = input({
      captureTime: { kind: "exact", instant: new Date("2026-07-01T05:00:00Z"), source: "exif_offset" },
    });
    expect(decideSubmission(evaluateAll(early)).reasonCodes).toContain("OUTSIDE_TIME_WINDOW");
    const future = input({
      captureTime: { kind: "exact", instant: new Date("2026-07-01T13:00:00Z"), source: "exif_offset" },
    });
    expect(decideSubmission(evaluateAll(future)).reasonCodes).toContain("FUTURE_TIMESTAMP");
  });

  it("missing GPS follows the challenge policy", () => {
    const noGps = (gpsPolicy: EvaluationInput["gpsPolicy"]) =>
      decideSubmission(evaluateAll(input({ gps: null, gpsPolicy, zoneHits: new Map() }))).validationStatus;
    expect(noGps("REQUIRED")).toBe("REJECTED");
    expect(noGps("MANUAL_REVIEW_IF_MISSING")).toBe("MANUAL_REVIEW");
    expect(noGps("NOT_REQUIRED")).toBe("APPROVED");
  });

  it("local EXIF time is interpreted in the festival timezone", () => {
    // 15:00 in Bucharest (UTC+3 in July) = 12:00Z, inside the window.
    const local = input({ captureTime: { kind: "local", localDateTime: "2026-07-01T15:00:00" } });
    expect(decideSubmission(evaluateAll(local)).validationStatus).toBe("APPROVED");
    expect(decideSubmission(evaluateAll(input({ captureTime: { kind: "missing" } }))).validationStatus).toBe(
      "MANUAL_REVIEW",
    );
  });

  it("AI outage, uncertainty and unsafe content never approve", () => {
    expect(decideSubmission(evaluateAll(input({ ai: { error: "unavailable" } }))).validationStatus).toBe(
      "MANUAL_REVIEW",
    );
    const unsafe = input();
    if (unsafe.ai && !("error" in unsafe.ai))
      unsafe.ai.moderation = { flagged: true, categories: ["violence"] };
    const d = decideSubmission(evaluateAll(unsafe));
    expect(d.validationStatus).toBe("REJECTED");
    expect(d.moderationStatus).toBe("REJECTED");
    expect(decideSubmission(evaluateAll(input()), ["DUPLICATE_SUBMISSION"]).validationStatus).toBe(
      "REJECTED",
    );
  });
});

describe("reward codes", () => {
  const secret = "s".repeat(40);
  it("are derived, formatted, and verify after normalisation", () => {
    const id = "6f1c2a7e-1111-4222-8333-444455556666";
    const code = rewardCode(secret, id);
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);
    expect(rewardCode(secret, id)).toBe(code);
    expect(rewardCode("t".repeat(40), id)).not.toBe(code);
    expect(rewardCodeHash(secret, code.toLowerCase().replace(/-/g, " "))).toBe(rewardCodeHash(secret, code));
    expect(normalizeCode("abc")).toBeNull();
    expect(rewardCodeHash(secret, "not a code")).toBeNull();
  });
});

describe("csv", () => {
  it("quotes everything and neutralises formulas", () => {
    expect(csvCell("=1+1")).toBe(`"'=1+1"`);
    expect(csvCell("+cmd")).toBe(`"'+cmd"`);
    expect(csvCell("@SUM(A1)")).toBe(`"'@SUM(A1)"`);
    expect(csvCell('say "hi"')).toBe(`"say ""hi"""`);
    expect(csvCell(-5)).toBe(`"-5"`);
    expect(toCsv(["a", "b"], [[1, null]])).toBe(`"a","b"\r\n"1",""\r\n`);
  });
});
