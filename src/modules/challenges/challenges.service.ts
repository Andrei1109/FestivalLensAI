import { z } from "zod";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import { writeAudit } from "@/shared/audit/audit";
import { mapDbError, must } from "@/shared/database/errors";
import { AppError, errors } from "@/shared/errors/app-error";
import { referencedIds, rulesSchema, templateIssues, type ChallengeRule } from "./domain/rules";

/** CHALL-01..10 — challenge configuration, rule versions, lifecycle, rewards and public listing. */

const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .min(3)
  .max(80);
const iso = z.iso.datetime({ offset: true });

const challengeFields = {
  title: z.string().trim().min(3).max(120),
  slug,
  description: z.string().trim().min(1).max(2000),
  instructions: z.string().trim().max(2000).optional(),
  startsAt: iso,
  endsAt: iso,
  maxWinners: z.number().int().positive().optional(),
  maxAttemptsPerUser: z.number().int().min(1).max(20).default(3),
  maxRewardsPerUser: z.number().int().min(1).max(10).default(1),
  gpsPolicy: z
    .enum(["REQUIRED", "MANUAL_REVIEW_IF_MISSING", "NOT_REQUIRED"])
    .default("MANUAL_REVIEW_IF_MISSING"),
  requiresAgeConfirmation: z.boolean().default(false),
};

const windowValid = (v: { startsAt?: string; endsAt?: string }) =>
  !v.startsAt || !v.endsAt || Date.parse(v.endsAt) > Date.parse(v.startsAt);

export const createChallengeSchema = z
  .object({
    ...challengeFields,
    festivalId: z.uuid(),
    templateId: z
      .string()
      .regex(/^[a-z_]{3,40}$/)
      .optional(),
    rules: rulesSchema,
  })
  .refine(windowValid, { path: ["endsAt"], error: "Must be after startsAt." });

export const updateChallengeSchema = z
  .object({
    title: challengeFields.title,
    slug,
    description: challengeFields.description,
    instructions: z.string().trim().max(2000),
    startsAt: iso,
    endsAt: iso,
    maxWinners: z.number().int().positive(),
    maxAttemptsPerUser: z.number().int().min(1).max(20),
    maxRewardsPerUser: z.number().int().min(1).max(10),
    gpsPolicy: challengeFields.gpsPolicy.unwrap(),
    requiresAgeConfirmation: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Provide at least one field.")
  .refine(windowValid, { path: ["endsAt"], error: "Must be after startsAt." });

export const setRulesSchema = z.object({ rules: rulesSchema });

export const transitionSchema = z.object({
  status: z.enum(["DRAFT", "SCHEDULED", "ACTIVE", "PAUSED", "ENDED", "ARCHIVED"]),
});

export const rewardSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).optional(),
  terms: z.string().trim().max(4000).optional(),
  totalQuantity: z.number().int().min(1).max(1_000_000),
  redemptionLocation: z.string().trim().max(300).optional(),
  redemptionExpiresAt: iso.optional(),
  allocationTtlHours: z.number().int().min(1).max(8760).optional(),
  returnExpiredToStock: z.boolean().default(false),
});

const CHALLENGE_COLUMNS =
  "id, festival_id, brand_id, template_id, title, slug, description, instructions, status, starts_at, ends_at, max_winners, max_attempts_per_user, max_rewards_per_user, gps_policy, requires_age_confirmation, current_version_id, published_at, created_at, updated_at";

type ChallengeRow = {
  id: string;
  festival_id: string;
  brand_id: string;
  template_id: string | null;
  title: string;
  slug: string;
  description: string;
  instructions: string | null;
  status: string;
  starts_at: string;
  ends_at: string;
  max_winners: number | null;
  max_attempts_per_user: number;
  max_rewards_per_user: number;
  gps_policy: string;
  requires_age_confirmation: boolean;
  current_version_id: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

const toChallenge = (c: ChallengeRow) => ({
  id: c.id,
  festivalId: c.festival_id,
  brandId: c.brand_id,
  templateId: c.template_id,
  title: c.title,
  slug: c.slug,
  description: c.description,
  instructions: c.instructions,
  status: c.status,
  startsAt: c.starts_at,
  endsAt: c.ends_at,
  maxWinners: c.max_winners,
  maxAttemptsPerUser: c.max_attempts_per_user,
  maxRewardsPerUser: c.max_rewards_per_user,
  gpsPolicy: c.gps_policy,
  requiresAgeConfirmation: c.requires_age_confirmation,
  publishedAt: c.published_at,
  createdAt: c.created_at,
  updatedAt: c.updated_at,
});

function mapChallengeError(error: { code?: string; hint?: string | null; message?: string }): AppError {
  if (error.code === "23505")
    return errors.conflict("A challenge with this slug already exists in the festival.");
  if (error.code === "23503") {
    const path =
      error.hint === "UNKNOWN_ASSET"
        ? "referenceAssetIds"
        : error.hint === "UNKNOWN_ZONE"
          ? "zoneIds"
          : "rules";
    return errors.validation([{ path, message: "Unknown zone or asset for this festival / brand." }]);
  }
  if (error.code === "22023") {
    switch (error.hint) {
      case "INVALID_TRANSITION":
        return errors.conflict("This status change is not allowed.", "INVALID_STATE_TRANSITION");
      case "CHALLENGE_NOT_READY":
      case "BRAND_NOT_ACTIVE":
        return new AppError("CHALLENGE_NOT_READY", `The challenge cannot be published (${error.hint}).`);
      case "CHALLENGE_CLOSED":
        return errors.conflict(
          "The challenge has ended and can no longer be changed.",
          "INVALID_STATE_TRANSITION",
        );
      case "CHALLENGE_PUBLISHED":
        return errors.conflict("The slug cannot change after publication.", "INVALID_STATE_TRANSITION");
    }
  }
  return mapDbError(error, "Challenge");
}

async function loadTemplate(templateId: string | undefined) {
  if (!templateId) return null;
  const { data } = await serviceDb()
    .from("challenge_templates")
    .select("id, supported_rule_types, required_rule_types")
    .eq("id", templateId)
    .eq("active", true)
    .maybeSingle();
  if (!data) throw errors.validation([{ path: "templateId", message: "Unknown template." }]);
  return data;
}

function assertTemplate(template: Awaited<ReturnType<typeof loadTemplate>>, rules: ChallengeRule[]) {
  const issues = templateIssues(template, rules).map((i) => ({ ...i, path: i.path }));
  if (issues.length > 0) throw errors.validation(issues, "The rules do not fit the template.");
}

export async function listTemplates() {
  const rows = must(
    await serviceDb()
      .from("challenge_templates")
      .select(
        "id, display_name, description, supported_rule_types, required_rule_types, default_rules, schema_version",
      )
      .eq("active", true)
      .order("id"),
  );
  return rows.map((t) => ({
    id: t.id,
    displayName: t.display_name,
    description: t.description,
    supportedRuleTypes: t.supported_rule_types,
    requiredRuleTypes: t.required_rule_types,
    defaultRules: t.default_rules,
    schemaVersion: t.schema_version,
  }));
}

export async function createChallenge(
  token: string,
  brandId: string,
  input: z.infer<typeof createChallengeSchema>,
  correlationId: string,
) {
  assertTemplate(await loadTemplate(input.templateId), input.rules);
  const ids = referencedIds(input.rules);
  const { data, error } = await userDb(token).rpc("create_challenge", {
    p_festival_id: input.festivalId,
    p_brand_id: brandId,
    p_template_id: input.templateId ?? (null as unknown as string),
    p_title: input.title,
    p_slug: input.slug,
    p_description: input.description,
    p_instructions: input.instructions ?? (null as unknown as string),
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_max_winners: input.maxWinners ?? (null as unknown as number),
    p_max_attempts: input.maxAttemptsPerUser,
    p_max_rewards: input.maxRewardsPerUser,
    p_gps_policy: input.gpsPolicy,
    p_requires_age: input.requiresAgeConfirmation,
    p_rules: input.rules,
    p_zone_ids: ids.zoneIds,
    p_asset_ids: ids.assetIds,
    p_correlation_id: correlationId,
  });
  if (error) throw error.code === "P0002" ? errors.notFound("Festival") : mapChallengeError(error);
  return getChallenge(token, data);
}

export async function listBrandChallenges(token: string, brandId: string, festivalId?: string) {
  let q = userDb(token).from("challenges").select(CHALLENGE_COLUMNS).eq("brand_id", brandId);
  if (festivalId) q = q.eq("festival_id", festivalId);
  const rows = must(await q.order("created_at", { ascending: false }).limit(200));
  return rows.map(toChallenge);
}

export async function listFestivalChallenges(token: string, festivalId: string) {
  const rows = must(
    await userDb(token)
      .from("challenges")
      .select(`${CHALLENGE_COLUMNS}, brands(name, slug)`)
      .eq("festival_id", festivalId)
      .order("created_at", { ascending: false })
      .limit(200),
  );
  return rows.map((c) => ({ ...toChallenge(c), brandName: c.brands.name }));
}

/** Visible to brand members and organizers of the festival (RLS); otherwise 404. */
export async function getChallenge(token: string, challengeId: string) {
  const db = userDb(token);
  const c = must(
    await db.from("challenges").select(CHALLENGE_COLUMNS).eq("id", challengeId).maybeSingle(),
    "Challenge",
  );
  const [version, reward] = await Promise.all([
    c.current_version_id
      ? db
          .from("challenge_versions")
          .select("id, version, schema_version, rules, locked_at, created_at")
          .eq("id", c.current_version_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    db
      .from("rewards")
      .select(
        "id, title, description, terms, total_quantity, allocated_count, redeemed_count, redemption_location, redemption_expires_at, status",
      )
      .eq("challenge_id", challengeId)
      .eq("status", "ACTIVE")
      .maybeSingle(),
  ]);
  const v = version.data;
  const r = reward.data;
  return {
    ...toChallenge(c),
    currentVersion: v
      ? {
          id: v.id,
          version: v.version,
          schemaVersion: v.schema_version,
          rules: v.rules,
          locked: v.locked_at !== null,
        }
      : null,
    reward: r
      ? {
          id: r.id,
          title: r.title,
          description: r.description,
          terms: r.terms,
          totalQuantity: r.total_quantity,
          allocated: r.allocated_count,
          redeemed: r.redeemed_count,
          remaining: r.total_quantity - r.allocated_count,
          redemptionLocation: r.redemption_location,
          redemptionExpiresAt: r.redemption_expires_at,
        }
      : null,
  };
}

/** The challenge's brand, for route-level brand authorization (404 when unknown). */
export async function challengeScope(challengeId: string) {
  return must(
    await serviceDb()
      .from("challenges")
      .select("id, brand_id, festival_id, status")
      .eq("id", challengeId)
      .maybeSingle(),
    "Challenge",
  );
}

export async function updateChallenge(
  token: string,
  challengeId: string,
  input: z.infer<typeof updateChallengeSchema>,
) {
  const N = null as unknown as string;
  const n = null as unknown as number;
  const b = null as unknown as boolean;
  const { error } = await userDb(token).rpc("update_challenge", {
    p_challenge_id: challengeId,
    p_title: input.title ?? N,
    p_slug: input.slug ?? N,
    p_description: input.description ?? N,
    p_instructions: input.instructions ?? N,
    p_starts_at: input.startsAt ?? N,
    p_ends_at: input.endsAt ?? N,
    p_max_winners: input.maxWinners ?? n,
    p_max_attempts: input.maxAttemptsPerUser ?? n,
    p_max_rewards: input.maxRewardsPerUser ?? n,
    p_gps_policy: input.gpsPolicy ?? N,
    p_requires_age: input.requiresAgeConfirmation ?? b,
  });
  if (error) throw mapChallengeError(error);
  return getChallenge(token, challengeId);
}

export async function setChallengeRules(
  token: string,
  challengeId: string,
  rules: ChallengeRule[],
  correlationId: string,
) {
  const { data: c } = await serviceDb()
    .from("challenges")
    .select("template_id")
    .eq("id", challengeId)
    .maybeSingle();
  assertTemplate(await loadTemplate(c?.template_id ?? undefined), rules);
  const ids = referencedIds(rules);
  const { data, error } = await userDb(token).rpc("set_challenge_rules", {
    p_challenge_id: challengeId,
    p_rules: rules,
    p_zone_ids: ids.zoneIds,
    p_asset_ids: ids.assetIds,
    p_correlation_id: correlationId,
  });
  if (error) throw mapChallengeError(error);
  return { challengeId, version: data };
}

export async function transitionChallenge(
  token: string,
  challengeId: string,
  to: z.infer<typeof transitionSchema>["status"],
  correlationId: string,
) {
  const { data, error } = await userDb(token).rpc("transition_challenge_status", {
    p_challenge_id: challengeId,
    p_to: to,
    p_correlation_id: correlationId,
  });
  if (error) throw mapChallengeError(error);
  return { challengeId, status: data };
}

/** REW-01 — one active reward per challenge; quantity can never drop below what was allocated. */
export async function upsertReward(
  challenge: { id: string; brand_id: string; festival_id: string },
  input: z.infer<typeof rewardSchema>,
  actorId: string,
) {
  const db = serviceDb();
  const existing = await db
    .from("rewards")
    .select("id, total_quantity, allocated_count")
    .eq("challenge_id", challenge.id)
    .eq("status", "ACTIVE")
    .maybeSingle();
  const values = {
    title: input.title,
    description: input.description ?? null,
    terms: input.terms ?? null,
    total_quantity: input.totalQuantity,
    redemption_location: input.redemptionLocation ?? null,
    redemption_expires_at: input.redemptionExpiresAt ?? null,
    allocation_ttl_hours: input.allocationTtlHours ?? null,
    return_expired_to_stock: input.returnExpiredToStock,
  };
  let rewardId: string;
  if (existing.data) {
    if (input.totalQuantity < existing.data.allocated_count) {
      throw errors.validation([
        {
          path: "totalQuantity",
          message: `Cannot be lower than already allocated (${String(existing.data.allocated_count)}).`,
        },
      ]);
    }
    const { error } = await db.from("rewards").update(values).eq("id", existing.data.id);
    if (error) throw mapDbError(error, "Reward");
    rewardId = existing.data.id;
    if (existing.data.total_quantity !== input.totalQuantity) {
      await db.from("reward_events").insert({
        reward_id: rewardId,
        festival_id: challenge.festival_id,
        brand_id: challenge.brand_id,
        event_type: "STOCK_CHANGED",
        actor_user_id: actorId,
        details: { from: existing.data.total_quantity, to: input.totalQuantity },
      });
    }
  } else {
    const { data, error } = await db
      .from("rewards")
      .insert({
        ...values,
        festival_id: challenge.festival_id,
        brand_id: challenge.brand_id,
        challenge_id: challenge.id,
        created_by: actorId,
      })
      .select("id")
      .single();
    if (error) throw mapDbError(error, "Reward");
    rewardId = data.id;
  }
  await writeAudit({
    actorType: "user",
    actorUserId: actorId,
    festivalId: challenge.festival_id,
    action: existing.data ? "reward.updated" : "reward.created",
    resourceType: "reward",
    resourceId: rewardId,
    metadata: { challenge_id: challenge.id, total_quantity: input.totalQuantity },
  });
  return { rewardId };
}

/** CHALL-09 — public listing for a published festival (no internal fields). */
export async function listPublicChallenges(festivalSlug: string, limit: number, afterId?: string) {
  const { data, error } = await serviceDb().rpc("list_public_challenges", {
    p_festival_slug: festivalSlug,
    p_limit: limit,
    ...(afterId ? { p_after_id: afterId } : {}),
  });
  if (error) throw mapDbError(error, "Festival");
  const items = data.map((c) => ({
    id: c.id,
    slug: c.slug,
    title: c.title,
    description: c.description,
    instructions: c.instructions,
    status: c.status,
    startsAt: c.starts_at,
    endsAt: c.ends_at,
    templateId: c.template_id,
    brand: { name: c.brand_name, slug: c.brand_slug, description: c.brand_description },
    reward: c.reward_title
      ? { title: c.reward_title, description: c.reward_description, available: c.reward_available }
      : null,
    requiresAgeConfirmation: c.requires_age_confirmation,
    gpsPolicy: c.gps_policy,
    ruleTypes: c.rule_types,
  }));
  const last = items.at(-1);
  return { items, nextCursor: items.length === limit && last ? last.id : null };
}
