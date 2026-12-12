import { z } from "zod";
import { serviceDb, userDb } from "@/infrastructure/supabase/clients";
import type { Json } from "@/shared/database/database.types";
import { mapDbError, must } from "@/shared/database/errors";
import { errors } from "@/shared/errors/app-error";

/** FEST-04 — festival boundary, stage and external zones (GeoJSON in, GeoJSON out, WGS84). */

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const ring = z.array(position).min(4).max(5000);
const polygonGeometry = z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1).max(50) });
const multiPolygonGeometry = z.object({
  type: z.literal("MultiPolygon"),
  coordinates: z.array(z.array(ring).min(1).max(50)).min(1).max(50),
});
export const geometrySchema = z.discriminatedUnion("type", [polygonGeometry, multiPolygonGeometry]);

export const createZoneSchema = z.object({
  kind: z.enum(["FESTIVAL_BOUNDARY", "STAGE", "EXTERNAL"]),
  name: z.string().trim().min(1).max(120),
  geometry: geometrySchema,
});
export const updateZoneSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  geometry: geometrySchema,
});

/** Generated RPC types mark every argument non-null; the SQL function accepts NULL here. */
const SQL_NULL = null as unknown as string;

function zoneError(error: { code: string; hint?: string | null; message: string }) {
  if (error.code === "22023" && error.hint) {
    return errors.validation([{ path: "geometry", message: `Invalid geometry: ${error.hint}.` }]);
  }
  if (error.code === "23505") return errors.conflict("The festival already has an active boundary.");
  return mapDbError(error, "Zone");
}

export async function listZones(festivalId: string) {
  const db = serviceDb();
  const rows = must(
    await db
      .from("festival_zones")
      .select("id, kind, name, owner_module, created_at, updated_at")
      .eq("festival_id", festivalId)
      .is("archived_at", null)
      .order("created_at"),
  );
  return Promise.all(
    rows.map(async (r) => ({
      id: r.id,
      kind: r.kind,
      name: r.name,
      ownerModule: r.owner_module,
      geometry: must(await db.rpc("geo_zone_geojson", { p_zone_id: r.id })),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    })),
  );
}

async function getZone(festivalId: string, zoneId: string) {
  const zones = await listZones(festivalId);
  const zone = zones.find((z) => z.id === zoneId);
  if (!zone) throw errors.notFound("Zone");
  return zone;
}

export async function createZone(
  accessToken: string,
  festivalId: string,
  input: z.infer<typeof createZoneSchema>,
) {
  const { data, error } = await userDb(accessToken).rpc("upsert_festival_zone", {
    p_festival_id: festivalId,
    p_zone_id: SQL_NULL,
    p_kind: input.kind,
    p_name: input.name,
    p_geojson: input.geometry as unknown as Json,
  });
  if (error) throw zoneError(error);
  return getZone(festivalId, data);
}

export async function updateZone(
  accessToken: string,
  festivalId: string,
  zoneId: string,
  input: z.infer<typeof updateZoneSchema>,
) {
  const db = serviceDb();
  const current = must(
    await db
      .from("festival_zones")
      .select("kind, owner_module")
      .eq("id", zoneId)
      .eq("festival_id", festivalId)
      .is("archived_at", null)
      .maybeSingle(),
    "Zone",
  );
  if (current.owner_module !== "core") throw errors.notFound("Zone");
  const { error } = await userDb(accessToken).rpc("upsert_festival_zone", {
    p_festival_id: festivalId,
    p_zone_id: zoneId,
    p_kind: current.kind,
    p_name: input.name ?? SQL_NULL,
    p_geojson: input.geometry as unknown as Json,
  });
  if (error) throw zoneError(error);
  return getZone(festivalId, zoneId);
}

/** Soft delete. Stages referencing the zone keep the reference (history); clients should reassign. */
export async function archiveZone(accessToken: string, festivalId: string, zoneId: string) {
  const { data, error } = await userDb(accessToken)
    .from("festival_zones")
    .update({ archived_at: new Date().toISOString() })
    .eq("id", zoneId)
    .eq("festival_id", festivalId)
    .eq("owner_module", "core")
    .is("archived_at", null)
    .select("id");
  if (error) throw mapDbError(error, "Zone");
  if (data.length === 0) throw errors.notFound("Zone");
}
