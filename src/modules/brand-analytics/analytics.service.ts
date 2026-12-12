import { randomUUID } from "node:crypto";
import { z } from "zod";
import { strToU8, zipSync } from "fflate";
import { jobs, storage } from "@/infrastructure/services";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import { getEnv } from "@/shared/config/env";
import type { StorageObjectRef } from "@/shared/contracts/storage";
import { mapDbError, must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";
import { toCsv } from "./csv";

/** STAT-04..09 — brand analytics (aggregates only) and async exports. */

export async function brandOverview(token: string, brandId: string, festivalId?: string) {
  const { data, error } = await userDb(token).rpc("brand_challenge_stats", {
    p_brand_id: brandId,
    ...(festivalId ? { p_festival_id: festivalId } : {}),
  });
  if (error) throw mapDbError(error, "Brand");
  const challenges = data.map((r) => ({
    challengeId: r.challenge_id,
    festivalId: r.festival_id,
    title: r.title,
    status: r.status,
    submissions: r.submissions,
    participants: r.participants,
    approved: r.approved,
    rejected: r.rejected,
    manualReview: r.manual_review,
    pending: r.pending,
    failed: r.failed,
    approvalRate:
      r.approved + r.rejected > 0 ? Number((r.approved / (r.approved + r.rejected)).toFixed(3)) : null,
    rewards: {
      total: r.rewards_total,
      allocated: r.rewards_allocated,
      redeemed: r.rewards_redeemed,
      expired: r.rewards_expired,
      remaining: Math.max(0, r.rewards_total - r.rewards_allocated),
      redemptionRate:
        r.rewards_allocated > 0 ? Number((r.rewards_redeemed / r.rewards_allocated).toFixed(3)) : null,
    },
    sponsorPhotos: r.sponsor_photos,
  }));
  const sum = (f: (c: (typeof challenges)[number]) => number) => challenges.reduce((a, c) => a + f(c), 0);
  return {
    brandId,
    festivalId: festivalId ?? null,
    totals: {
      challenges: challenges.length,
      submissions: sum((c) => c.submissions),
      approved: sum((c) => c.approved),
      rewardsAllocated: sum((c) => c.rewards.allocated),
      rewardsRedeemed: sum((c) => c.rewards.redeemed),
    },
    challenges,
    // Participants are counted per challenge; a person can join several challenges.
    generatedAt: new Date().toISOString(),
  };
}

export const dailyQuerySchema = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
});

export async function challengeDaily(token: string, challengeId: string, from: string, to: string) {
  const { data, error } = await userDb(token).rpc("challenge_daily_stats", {
    p_challenge_id: challengeId,
    p_from: from,
    p_to: to,
  });
  if (error) {
    if (error.hint === "INVALID_RANGE") {
      throw errors.validation([{ path: "to", message: "Range must be 0–93 days and to ≥ from." }]);
    }
    throw mapDbError(error, "Challenge");
  }
  return { challengeId, days: data };
}

// ---------------------------------------------------------------- exports (STAT-08/09)

export const exportSchema = z.object({
  kind: z.enum(["REPORT_CSV", "PHOTO_ZIP"]),
  festivalId: z.uuid(),
  challengeId: z.uuid().optional(),
});

const EXPORT_TTL_HOURS = 24;
const ZIP_MAX_PHOTOS = 500;

export const exportRef = (
  festivalId: string,
  brandId: string,
  exportId: string,
  kind: string,
): StorageObjectRef => ({
  area: "exports",
  festivalId,
  key: `festivals/${festivalId}/brands/${brandId}/exports/${exportId}.${kind === "REPORT_CSV" ? "csv" : "zip"}`,
});

export async function requestExport(
  brandId: string,
  userId: string,
  input: z.infer<typeof exportSchema>,
  correlationId: string,
) {
  const db = serviceDb();
  must(
    await db
      .from("festival_brands")
      .select("id")
      .eq("festival_id", input.festivalId)
      .eq("brand_id", brandId)
      .maybeSingle(),
    "Festival",
  );
  if (input.challengeId) {
    must(
      await db
        .from("challenges")
        .select("id")
        .eq("id", input.challengeId)
        .eq("brand_id", brandId)
        .eq("festival_id", input.festivalId)
        .maybeSingle(),
      "Challenge",
    );
  } else if (input.kind === "PHOTO_ZIP") {
    throw errors.validation([{ path: "challengeId", message: "Required for photo archives." }]);
  }
  const id = randomUUID();
  const { error } = await db.from("brand_exports").insert({
    id,
    festival_id: input.festivalId,
    brand_id: brandId,
    challenge_id: input.challengeId ?? null,
    kind: input.kind,
    requested_by: userId,
    params: {},
  });
  if (error) throw mapDbError(error, "Export");
  await jobs().enqueue({
    type: "brand.export",
    payload: { exportId: id },
    idempotencyKey: `brand.export:${id}`,
    correlationId,
    festivalId: input.festivalId,
  });
  return getExport(brandId, id);
}

export async function getExport(brandId: string, exportId: string) {
  const e = must(
    await serviceDb()
      .from("brand_exports")
      .select(
        "id, festival_id, challenge_id, kind, status, item_count, error_code, expires_at, created_at, completed_at, file_keys",
      )
      .eq("id", exportId)
      .eq("brand_id", brandId)
      .maybeSingle(),
    "Export",
  );
  const expired = e.expires_at !== null && Date.parse(e.expires_at) <= Date.now();
  const status = e.status === "READY" && expired ? "EXPIRED" : e.status;
  let downloadUrl: string | null = null;
  if (status === "READY") {
    const signed = await storage().createTemporaryAccessUrl(
      exportRef(e.festival_id, brandId, e.id, e.kind),
      getEnv().DOWNLOAD_URL_TTL_SECONDS,
    );
    downloadUrl = signed.url;
  }
  return {
    exportId: e.id,
    kind: e.kind,
    status,
    festivalId: e.festival_id,
    challengeId: e.challenge_id,
    itemCount: e.item_count,
    errorCode: e.error_code,
    createdAt: e.created_at,
    completedAt: e.completed_at,
    expiresAt: e.expires_at,
    downloadUrl,
  };
}

export async function listExports(brandId: string) {
  const rows = must(
    await serviceDb()
      .from("brand_exports")
      .select("id")
      .eq("brand_id", brandId)
      .order("created_at", { ascending: false })
      .limit(50),
  );
  return Promise.all(rows.map((r) => getExport(brandId, r.id)));
}

/** Job body. Idempotent: a READY export is not rebuilt. */
export async function buildExport(exportId: string) {
  const db = serviceDb();
  const e = must(
    await db
      .from("brand_exports")
      .select("id, festival_id, brand_id, challenge_id, kind, status")
      .eq("id", exportId)
      .maybeSingle(),
    "Export",
  );
  if (e.status === "READY") return { status: "skipped" };
  await db.from("brand_exports").update({ status: "PROCESSING" }).eq("id", e.id);
  const ref = exportRef(e.festival_id, e.brand_id, e.id, e.kind);
  let items: number;

  if (e.kind === "REPORT_CSV") {
    const { data, error } = await db.rpc("brand_challenge_stats", {
      p_brand_id: e.brand_id,
      p_festival_id: e.festival_id,
    });
    if (error) throw mapDbError(error, "Brand");
    const rows = data.filter((r) => !e.challenge_id || r.challenge_id === e.challenge_id);
    items = rows.length;
    const csv = toCsv(
      [
        "challenge_id",
        "title",
        "status",
        "submissions",
        "participants",
        "approved",
        "rejected",
        "manual_review",
        "pending",
        "failed",
        "rewards_total",
        "rewards_allocated",
        "rewards_redeemed",
        "rewards_expired",
        "sponsor_photos",
      ],
      rows.map((r) => [
        r.challenge_id,
        r.title,
        r.status,
        r.submissions,
        r.participants,
        r.approved,
        r.rejected,
        r.manual_review,
        r.pending,
        r.failed,
        r.rewards_total,
        r.rewards_allocated,
        r.rewards_redeemed,
        r.rewards_expired,
        r.sponsor_photos,
      ]),
    );
    await storage().writeObject(ref, strToU8(csv), "text/csv");
  } else {
    // Only approved, consented, not-revoked submissions; EXIF-free previews; anonymous file names.
    const rows = must(
      await db
        .from("challenge_submissions")
        .select("id, festival_id, challenge_id")
        .eq("challenge_id", e.challenge_id ?? "")
        .eq("brand_id", e.brand_id)
        .eq("validation_status", "APPROVED")
        .eq("moderation_status", "PASSED")
        .eq("sponsor_photo_access_consent", true)
        .is("sponsor_access_revoked_at", null)
        .order("validated_at")
        .limit(ZIP_MAX_PHOTOS),
    );
    const files: Record<string, Uint8Array> = {};
    for (const [i, r] of rows.entries()) {
      const key = `festivals/${r.festival_id}/challenges/${r.challenge_id}/submissions/${r.id}/preview.webp`;
      try {
        files[`photo-${String(i + 1).padStart(4, "0")}.webp`] = await storage().readObject({
          area: "challenge-submissions",
          festivalId: r.festival_id,
          key,
        });
      } catch {
        // A missing derivative is skipped, not fatal.
      }
    }
    items = Object.keys(files).length;
    await storage().writeObject(ref, zipSync(files, { level: 0 }), "application/zip");
  }

  const { error } = await db
    .from("brand_exports")
    .update({
      status: "READY",
      file_keys: [ref.key],
      item_count: items,
      completed_at: new Date().toISOString(),
      expires_at: new Date(Date.now() + EXPORT_TTL_HOURS * 3600_000).toISOString(),
    })
    .eq("id", e.id);
  if (error) throw mapDbError(error, "Export");
  return { status: "ready", items };
}

export async function markExportFailed(exportId: string) {
  await serviceDb()
    .from("brand_exports")
    .update({ status: "FAILED", error_code: "EXPORT_FAILED" })
    .eq("id", exportId)
    .in("status", ["QUEUED", "PROCESSING"]);
}
