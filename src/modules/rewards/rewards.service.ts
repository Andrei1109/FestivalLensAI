import { randomUUID } from "node:crypto";
import { z } from "zod";
import { serviceDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import { mapDbError, must } from "@/shared/database/errors";
import { AppError } from "@/shared/errors/app-error";
import { enforceRateLimit } from "@/shared/security/rate-limit";
import { rewardCode, rewardCodeHash } from "./codes";

/** REW-03..07 — allocation, fan wallet and staff redemption. */

/** Idempotent: the same submission always yields the same allocation (and thus the same code). */
export async function allocateForSubmission(submissionId: string): Promise<string> {
  const secret = getEnv().REWARD_CODE_SECRET;
  const allocationId = randomUUID();
  const codeHash = rewardCodeHash(secret, rewardCode(secret, allocationId));
  if (!codeHash) throw new Error("code generation failed");
  const { data, error } = await serviceDb().rpc("allocate_reward", {
    p_submission_id: submissionId,
    p_allocation_id: allocationId,
    p_code_hash: codeHash,
  });
  if (error) throw mapDbError(error, "Submission");
  return data[0]?.outcome ?? "NOT_ELIGIBLE";
}

export async function listMyRewards(userId: string) {
  const secret = getEnv().REWARD_CODE_SECRET;
  const rows = must(
    await serviceDb()
      .from("reward_allocations")
      .select(
        "id, status, allocated_at, expires_at, redeemed_at, challenge_id, rewards!inner(title, description, terms, redemption_location)",
      )
      .eq("user_id", userId)
      .order("allocated_at", { ascending: false })
      .limit(100),
  );
  const ids = [...new Set(rows.map((r) => r.challenge_id))];
  const { data: challenges } = await serviceDb()
    .from("challenges")
    .select("id, title, brands!inner(name)")
    .in("id", ids);
  const byId = new Map((challenges ?? []).map((c) => [c.id, c]));
  return rows.map((a) => {
    const expired =
      a.status === "ALLOCATED" && a.expires_at !== null && Date.parse(a.expires_at) <= Date.now();
    const status = expired ? "EXPIRED" : a.status;
    return {
      allocationId: a.id,
      status,
      // The code is only shown while it can still be used.
      code: status === "ALLOCATED" ? rewardCode(secret, a.id) : null,
      reward: {
        title: a.rewards.title,
        description: a.rewards.description,
        terms: a.rewards.terms,
        redemptionLocation: a.rewards.redemption_location,
      },
      challenge: {
        id: a.challenge_id,
        title: byId.get(a.challenge_id)?.title ?? null,
        brandName: byId.get(a.challenge_id)?.brands.name ?? null,
      },
      allocatedAt: a.allocated_at,
      expiresAt: a.expires_at,
      redeemedAt: a.redeemed_at,
    };
  });
}

export const redeemSchema = z.object({ code: z.string().trim().min(4).max(64) });

/**
 * REW-05 — staff redemption. Unknown codes and codes of other brands are indistinguishable
 * (both INVALID_REWARD_CODE). Failed attempts are rate-limited separately (brute-force guard).
 */
export async function redeemCode(brandId: string, staffUserId: string, code: string, correlationId: string) {
  await enforceRateLimit("redeemPerUser", `user:${staffUserId}`);
  const secret = getEnv().REWARD_CODE_SECRET;
  const hash = rewardCodeHash(secret, code);
  const fail = async (err: AppError) => {
    await enforceRateLimit("redeemFailuresPerUser", `user:${staffUserId}`);
    throw err;
  };
  if (!hash) return fail(new AppError("INVALID_REWARD_CODE", "This code is not valid."));
  const { data, error } = await serviceDb().rpc("redeem_reward", {
    p_code_hash: hash,
    p_brand_id: brandId,
    p_staff_user_id: staffUserId,
    p_correlation_id: correlationId,
  });
  if (error) throw mapDbError(error, "Reward");
  const row = data[0];
  switch (row?.outcome) {
    case "REDEEMED":
      return {
        outcome: "REDEEMED",
        allocationId: row.allocation_id,
        rewardTitle: row.reward_title,
        redeemedAt: row.redeemed_at,
      };
    case "ALREADY_REDEEMED":
      return fail(new AppError("REWARD_ALREADY_REDEEMED", "This code was already redeemed."));
    case "EXPIRED_CODE":
      return fail(new AppError("REWARD_CODE_EXPIRED", "This code has expired."));
    case "REVOKED_CODE":
      return fail(new AppError("REWARD_CODE_REVOKED", "This code was revoked."));
    default:
      return fail(new AppError("INVALID_REWARD_CODE", "This code is not valid."));
  }
}

/** Brand view of allocations for a challenge (no user identities, no codes). */
export async function listBrandAllocations(brandId: string, challengeId: string) {
  const rows = must(
    await serviceDb()
      .from("reward_allocations")
      .select("id, status, allocated_at, expires_at, redeemed_at")
      .eq("brand_id", brandId)
      .eq("challenge_id", challengeId)
      .order("allocated_at", { ascending: false })
      .limit(500),
  );
  return rows.map((a) => ({
    allocationId: a.id,
    status: a.status,
    allocatedAt: a.allocated_at,
    expiresAt: a.expires_at,
    redeemedAt: a.redeemed_at,
  }));
}
