import { describe, expect, it } from "vitest";
import { rulesSchema, toVisualRule } from "@/modules/challenges/domain/rules";

const id = "00000000-0000-4000-8000-000000000001";
const held = { id: "held", type: "product_held", productName: "Fizzy" };
const rules = [
  held,
  { id: "product", type: "required_product", productName: "Fizzy", referenceAssetIds: [id] },
  { id: "zone", type: "required_zone", zoneIds: [id] },
  { id: "time", type: "capture_time_window" },
];

describe("automatic holding challenges", () => {
  it("requires matching product evidence and both mandatory eligibility rules", () => {
    expect(rulesSchema.safeParse(rules).success).toBe(true);
    for (let i = 1; i < rules.length; i++) {
      expect(rulesSchema.safeParse(rules.filter((_, n) => n !== i)).success).toBe(false);
    }
    expect(
      rulesSchema.safeParse([
        ...rules.slice(0, 1),
        { id: "product", type: "required_product", productName: "Other", referenceAssetIds: [id] },
        ...rules.slice(2),
      ]).success,
    ).toBe(false);
    expect(rulesSchema.safeParse([{ ...held, required: false }, ...rules.slice(1)]).success).toBe(false);
  });

  it("rejects multiple held products", () => {
    expect(rulesSchema.safeParse([...rules, { ...held, id: "second" }]).success).toBe(false);
  });

  it("describes a visible grip and handles unclear evidence explicitly", () => {
    const rule = rulesSchema.parse(rules)[0];
    expect(rule && toVisualRule(rule)?.description).toContain("visibly grips");
    expect(rule && toVisualRule(rule)?.description).toContain("uncertain");
  });
});
