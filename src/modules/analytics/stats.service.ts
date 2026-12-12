import { z } from "zod";
import { userDb } from "@/infrastructure/supabase/clients";
import { mapDbError, must } from "@/shared/database/errors";
import { AppError, errors } from "@/shared/errors/app-error";
import { paginationQuery } from "@/shared/http/pagination";

/** STAT-01..03 — organizer statistics. Aggregates only; executed with the organizer's token. */

export const photoStatsQuery = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    bucket: z.enum(["hour", "day"]).default("hour"),
  })
  .refine((q) => new Date(q.to) > new Date(q.from), { error: "`to` must be after `from`.", path: ["to"] });

export const activityQuery = paginationQuery.extend({
  action: z
    .string()
    .regex(/^[a-z_]+\.[a-z_.]+$/)
    .max(64)
    .optional(),
});

function statsError(error: { code: string; hint?: string | null; message: string }) {
  if (error.hint === "INVALID_RANGE") {
    return errors.validation([
      { path: "from", message: "Range too large (max 14 days hourly, 93 days daily)." },
    ]);
  }
  return mapDbError(error, "Festival");
}

export async function overview(accessToken: string, festivalId: string) {
  const { data, error } = await userDb(accessToken).rpc("festival_stats_overview", {
    p_festival_id: festivalId,
  });
  if (error) throw statsError(error);
  return { festivalId, generatedAt: new Date().toISOString(), ...(data as Record<string, unknown>) };
}

export async function photoStats(
  accessToken: string,
  festivalId: string,
  q: z.infer<typeof photoStatsQuery>,
) {
  const { data, error } = await userDb(accessToken).rpc("festival_stats_photos", {
    p_festival_id: festivalId,
    p_from: q.from,
    p_to: q.to,
    p_bucket: q.bucket,
  });
  if (error) throw statsError(error);
  return { festivalId, from: q.from, to: q.to, ...(data as Record<string, unknown>) };
}

/** Cursor for the audit feed: (occurred_at, bigint id). Opaque base64url JSON. */
const auditCursor = z.object({ t: z.iso.datetime({ offset: true }), n: z.number().int().positive() });

function decodeAuditCursor(value: string | undefined) {
  if (!value) return undefined;
  try {
    return auditCursor.parse(JSON.parse(Buffer.from(value, "base64url").toString("utf8")));
  } catch {
    throw new AppError("BAD_REQUEST", "Invalid cursor.");
  }
}

/** STAT-03 — festival activity feed from the append-only audit log (RLS: organizers only). */
export async function activity(accessToken: string, festivalId: string, q: z.infer<typeof activityQuery>) {
  let query = userDb(accessToken)
    .from("audit_logs")
    .select("id, occurred_at, actor_type, action, resource_type, resource_id, metadata")
    .eq("festival_id", festivalId);
  if (q.action) query = query.eq("action", q.action);
  const cursor = decodeAuditCursor(q.cursor);
  if (cursor)
    query = query.or(`occurred_at.lt.${cursor.t},and(occurred_at.eq.${cursor.t},id.lt.${String(cursor.n)})`);
  const rows = must(
    await query
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(q.limit + 1),
  );
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  return {
    items: page.map((r) => ({
      id: r.id,
      occurredAt: r.occurred_at,
      actorType: r.actor_type,
      action: r.action,
      resourceType: r.resource_type,
      resourceId: r.resource_id,
      metadata: r.metadata,
    })),
    nextCursor:
      rows.length > q.limit && last
        ? Buffer.from(JSON.stringify({ t: new Date(last.occurred_at).toISOString(), n: last.id })).toString(
            "base64url",
          )
        : null,
  };
}
