import { z } from "zod";
import type { VisualRule } from "@/shared/contracts/image-validation";

/**
 * CHALL-02/03 — Generic rule engine, schema version 2.
 * Templates are configuration (DB `challenge_templates`); every challenge is a list of these rules.
 * Brand-supplied text is bounded and later passed to the AI only as data (see ai-vision/prompt.ts).
 */
export const RULE_SCHEMA_VERSION = 2;

const ruleId = z.string().regex(/^[a-z0-9_-]{1,40}$/, "lowercase letters, digits, _ or -");
const label = (max: number) => z.string().trim().min(1).max(max);
const assetIds = z.array(z.uuid()).max(3).optional();
const base = { id: ruleId, required: z.boolean().default(true) };

export const ruleSchema = z.discriminatedUnion("type", [
  z.object({
    ...base,
    type: z.literal("required_product"),
    productName: label(80),
    description: label(300).optional(),
    referenceAssetIds: assetIds,
  }),
  z.object({
    id: ruleId,
    required: z.literal(true).default(true),
    type: z.literal("product_held"),
    productName: label(80),
  }),
  z.object({ ...base, type: z.literal("required_logo"), brandName: label(80), referenceAssetIds: assetIds }),
  z.object({ ...base, type: z.literal("brand_booth"), description: label(300), referenceAssetIds: assetIds }),
  z.object({ ...base, type: z.literal("minimum_people"), count: z.number().int().min(1).max(50) }),
  z.object({ ...base, type: z.literal("visual_context"), description: label(300) }),
  z.object({ ...base, type: z.literal("required_zone"), zoneIds: z.array(z.uuid()).min(1).max(10) }),
  z.object({
    ...base,
    type: z.literal("capture_time_window"),
    from: z.iso.datetime({ offset: true }).optional(),
    to: z.iso.datetime({ offset: true }).optional(),
    toleranceMinutes: z.number().int().min(0).max(240).default(15),
  }),
]);
export type ChallengeRule = z.infer<typeof ruleSchema>;
export type RuleType = ChallengeRule["type"];

export const rulesSchema = z
  .array(ruleSchema)
  .min(1)
  .max(10)
  .superRefine((rules, ctx) => {
    if (rules.filter((rule) => rule.type === "product_held").length > 1) {
      ctx.addIssue({ code: "custom", message: "Only one held product is supported per challenge." });
    }
    const held = rules.find((rule) => rule.type === "product_held");
    if (
      held &&
      !rules.some(
        (rule) =>
          rule.type === "required_product" &&
          rule.required &&
          rule.productName === held.productName &&
          (rule.referenceAssetIds?.length ?? 0) > 0,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        message: "Holding challenges require a matching product reference.",
      });
    }
    if (!rules.some((rule) => rule.required && VISUAL_TYPES.has(rule.type))) {
      ctx.addIssue({ code: "custom", message: "Include a required visual check for this challenge." });
    }
    const seen = new Set<string>();
    rules.forEach((r, i) => {
      if (seen.has(r.id)) ctx.addIssue({ code: "custom", path: [i, "id"], message: "Duplicate rule id." });
      seen.add(r.id);
      if (r.type === "capture_time_window" && r.from && r.to && Date.parse(r.from) >= Date.parse(r.to)) {
        ctx.addIssue({ code: "custom", path: [i, "to"], message: "Must be after from." });
      }
    });
  });

/** Locked v1 rules remain auditable. Never send obsolete scene requests to vision. */
export function readStoredRules(value: unknown) {
  const current = Array.isArray(value)
    ? value.filter(
        (r: unknown) => !(r && typeof r === "object" && "type" in r && r.type === "festival_context"),
      )
    : value;
  return rulesSchema.safeParse(current);
}

export const VISUAL_TYPES = new Set<RuleType>([
  "required_product",
  "product_held",
  "required_logo",
  "brand_booth",
  "minimum_people",
  "visual_context",
]);

export interface TemplateConfig {
  id: string;
  supported_rule_types: string[];
  required_rule_types: string[];
}

/** Template constraints: only supported types, every required type present. Returns field issues. */
export function templateIssues(template: TemplateConfig | null, rules: ChallengeRule[]) {
  if (!template) return [];
  const issues: { path: string; message: string }[] = [];
  rules.forEach((r, i) => {
    if (!template.supported_rule_types.includes(r.type)) {
      issues.push({ path: `rules.${String(i)}.type`, message: `Not supported by template ${template.id}.` });
    }
  });
  for (const t of template.required_rule_types) {
    if (!rules.some((r) => r.type === t && r.required)) {
      issues.push({ path: "rules", message: `Template ${template.id} requires a required '${t}' rule.` });
    }
  }
  return issues;
}

/** Ids referenced by rules (DB links enforce that they belong to the festival / brand). */
export function referencedIds(rules: ChallengeRule[]) {
  const zones = new Set<string>();
  const assets = new Set<string>();
  for (const r of rules) {
    if (r.type === "required_zone") r.zoneIds.forEach((z) => zones.add(z));
    if ("referenceAssetIds" in r && r.referenceAssetIds) r.referenceAssetIds.forEach((a) => assets.add(a));
  }
  return { zoneIds: [...zones], assetIds: [...assets] };
}

/** Server-written requirement text for each visual rule (brand text is only an embedded value). */
export function toVisualRule(rule: ChallengeRule): VisualRule | null {
  const common = { id: rule.id, type: rule.type, required: rule.required };
  switch (rule.type) {
    case "required_product":
      return {
        ...common,
        description: `A product "${rule.productName}" is clearly visible in the photo${rule.description ? ` (${rule.description})` : ""}. Use the reference images if provided.`,
      };
    case "product_held":
      return {
        ...common,
        description: `A person's hand visibly grips the exact product "${rule.productName}". An item on a surface or near a hand is not held. Return uncertain if grip or product identity is obscured.`,
      };
    case "required_logo":
      return {
        ...common,
        description: `The logo or brand name of "${rule.brandName}" is clearly visible in the photo. Use the reference images if provided.`,
      };
    case "brand_booth":
      return {
        ...common,
        description: `The photo was taken at a brand booth matching: ${rule.description}. Use the reference images if provided.`,
      };
    case "minimum_people":
      return {
        ...common,
        description: `At least ${String(rule.count)} real people are visible in the photo (count only; do not identify anyone).`,
        params: { min: rule.count },
      };
    case "visual_context":
      return { ...common, description: `The photo shows: ${rule.description}` };
    default:
      return null;
  }
}
