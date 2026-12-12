import { z } from "zod";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import type { Database } from "@/shared/database/database.types";
import { mapDbError, must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";

/** FEST-07 stages and FEST-08 performances (the single scheduling implementation). */

const isoDateTime = z.iso.datetime({ offset: true });

export const createStageSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).optional(),
  zoneId: z.uuid().optional(),
});
export const updateStageSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    description: z.string().max(2000).nullable(),
    zoneId: z.uuid().nullable(),
    archived: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: "At least one field is required." });

export const createPerformanceSchema = z.object({
  stageId: z.uuid(),
  artistId: z.uuid(),
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  allowOutsideFestivalWindow: z.boolean().default(false),
});
export const updatePerformanceSchema = z
  .object({
    stageId: z.uuid(),
    startsAt: isoDateTime,
    endsAt: isoDateTime,
    status: z.enum(["SCHEDULED", "CANCELLED"]),
    allowOutsideFestivalWindow: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { error: "At least one field is required." });

const STAGE_COLUMNS = "id, festival_id, name, description, zone_id, created_at, updated_at, archived_at";
const PERFORMANCE_COLUMNS =
  "id, festival_id, stage_id, artist_id, starts_at, ends_at, status, allow_outside_festival_window, created_at, updated_at";

type StageRow = Pick<
  Database["public"]["Tables"]["stages"]["Row"],
  "id" | "festival_id" | "name" | "description" | "zone_id" | "created_at" | "updated_at" | "archived_at"
>;
type PerformanceRow = Pick<
  Database["public"]["Tables"]["performances"]["Row"],
  | "id"
  | "festival_id"
  | "stage_id"
  | "artist_id"
  | "starts_at"
  | "ends_at"
  | "status"
  | "allow_outside_festival_window"
  | "created_at"
  | "updated_at"
>;

const toStage = (r: StageRow) => ({
  id: r.id,
  festivalId: r.festival_id,
  name: r.name,
  description: r.description,
  zoneId: r.zone_id,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
  archivedAt: r.archived_at,
});

const toPerformance = (r: PerformanceRow) => ({
  id: r.id,
  festivalId: r.festival_id,
  stageId: r.stage_id,
  artistId: r.artist_id,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  status: r.status,
  allowOutsideFestivalWindow: r.allow_outside_festival_window,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function scheduleError(error: { code: string; message: string; hint?: string | null }, resource: string) {
  if (error.code === "23P01") {
    return errors.conflict("Another performance is already scheduled on this stage at that time.");
  }
  if (error.code === "23505") return errors.conflict("A stage with this name already exists.");
  if (error.code === "23514") return errors.validation([{ path: resource, message: error.message }]);
  if (error.code === "23503")
    return errors.validation([{ path: resource, message: "Unknown stage, zone or artist." }]);
  return mapDbError(error, resource);
}

export async function listStages(festivalId: string, includeArchived: boolean) {
  let query = serviceDb().from("stages").select(STAGE_COLUMNS).eq("festival_id", festivalId).order("name");
  if (!includeArchived) query = query.is("archived_at", null);
  return must(await query).map(toStage);
}

export async function createStage(
  accessToken: string,
  festivalId: string,
  input: z.infer<typeof createStageSchema>,
) {
  const { data, error } = await userDb(accessToken)
    .from("stages")
    .insert({
      festival_id: festivalId,
      name: input.name,
      description: input.description ?? null,
      zone_id: input.zoneId ?? null,
    })
    .select(STAGE_COLUMNS)
    .single();
  if (error) throw scheduleError(error, "stage");
  return toStage(data);
}

export async function updateStage(
  accessToken: string,
  festivalId: string,
  stageId: string,
  input: z.infer<typeof updateStageSchema>,
) {
  const patch: Database["public"]["Tables"]["stages"]["Update"] = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.description !== undefined) patch.description = input.description;
  if (input.zoneId !== undefined) patch.zone_id = input.zoneId;
  if (input.archived !== undefined) patch.archived_at = input.archived ? new Date().toISOString() : null;
  const { data, error } = await userDb(accessToken)
    .from("stages")
    .update(patch)
    .eq("id", stageId)
    .eq("festival_id", festivalId)
    .select(STAGE_COLUMNS);
  if (error) throw scheduleError(error, "stage");
  const row = data[0];
  if (!row) throw errors.notFound("Stage");
  return toStage(row);
}

export async function listPerformances(
  festivalId: string,
  filter: { stageId?: string; artistIds?: string[] } = {},
) {
  let query = serviceDb()
    .from("performances")
    .select(PERFORMANCE_COLUMNS)
    .eq("festival_id", festivalId)
    .order("starts_at");
  if (filter.stageId) query = query.eq("stage_id", filter.stageId);
  if (filter.artistIds) query = query.in("artist_id", filter.artistIds);
  return must(await query).map(toPerformance);
}

export async function createPerformance(
  accessToken: string,
  festivalId: string,
  input: z.infer<typeof createPerformanceSchema>,
) {
  if (new Date(input.endsAt) <= new Date(input.startsAt)) {
    throw errors.validation([{ path: "endsAt", message: "Must be after startsAt." }]);
  }
  const { data, error } = await userDb(accessToken)
    .from("performances")
    .insert({
      festival_id: festivalId,
      stage_id: input.stageId,
      artist_id: input.artistId,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      allow_outside_festival_window: input.allowOutsideFestivalWindow,
    })
    .select(PERFORMANCE_COLUMNS)
    .single();
  if (error) throw scheduleError(error, "performance");
  return toPerformance(data);
}

export async function updatePerformance(
  accessToken: string,
  festivalId: string,
  performanceId: string,
  input: z.infer<typeof updatePerformanceSchema>,
) {
  const patch: Database["public"]["Tables"]["performances"]["Update"] = {};
  if (input.stageId !== undefined) patch.stage_id = input.stageId;
  if (input.startsAt !== undefined) patch.starts_at = input.startsAt;
  if (input.endsAt !== undefined) patch.ends_at = input.endsAt;
  if (input.status !== undefined) patch.status = input.status;
  if (input.allowOutsideFestivalWindow !== undefined) {
    patch.allow_outside_festival_window = input.allowOutsideFestivalWindow;
  }
  const { data, error } = await userDb(accessToken)
    .from("performances")
    .update(patch)
    .eq("id", performanceId)
    .eq("festival_id", festivalId)
    .select(PERFORMANCE_COLUMNS);
  if (error) throw scheduleError(error, "performance");
  const row = data[0];
  if (!row) throw errors.notFound("Performance");
  return toPerformance(row);
}
