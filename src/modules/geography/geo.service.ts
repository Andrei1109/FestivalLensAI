import { serviceDb } from "@/infrastructure/supabase/clients";
import type {
  GeoValidationResult,
  GeoValidationService,
  GeometryValidationResult,
  ZoneGeometry,
} from "@/shared/contracts/geo";
import type { Json } from "@/shared/database/database.types";
import { errors } from "@/shared/errors/app-error";

/** FEST-04 — GeoValidationService on PostGIS (ST_Covers: boundary points count as inside). */
type ZoneRow = { status: string; zone_id: string | null; reason: string | null };

function toResult(row: ZoneRow | undefined): GeoValidationResult {
  if (!row) return { status: "unknown", reasonCode: "NO_ZONE_CONFIGURED" };
  const status = row.status === "inside" || row.status === "outside" ? row.status : "unknown";
  const reasonCode =
    row.reason === "OUTSIDE_ZONE" || row.reason === "NO_ZONE_CONFIGURED" ? row.reason : undefined;
  return { status, ...(row.zone_id ? { zoneId: row.zone_id } : {}), ...(reasonCode ? { reasonCode } : {}) };
}

export class PostgisGeoValidationService implements GeoValidationService {
  validateCoordinates(lat: number, lon: number): boolean {
    return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  }

  async validateGeometry(input: unknown): Promise<GeometryValidationResult> {
    const { data, error } = await serviceDb().rpc("geo_validate_geometry", { p_geojson: input as Json });
    if (error) throw errors.dependencyUnavailable(undefined, error);
    const row = data[0];
    if (!row?.valid) {
      const reason = row?.reason ?? "INVALID_GEOJSON";
      const known = [
        "INVALID_GEOJSON",
        "COORDINATE_OUT_OF_RANGE",
        "SELF_INTERSECTION",
        "EMPTY_GEOMETRY",
      ] as const;
      const reasonCode = known.find((k) => k === reason) ?? "INVALID_GEOJSON";
      return { valid: false, reasonCode };
    }
    return { valid: true, geometry: input as ZoneGeometry };
  }

  async checkPointInZone(input: {
    zoneId: string;
    latitude: number;
    longitude: number;
  }): Promise<GeoValidationResult> {
    if (!this.validateCoordinates(input.latitude, input.longitude)) {
      return { status: "unknown", reasonCode: "INVALID_COORDINATES" };
    }
    const { data, error } = await serviceDb().rpc("geo_point_in_zone", {
      p_zone_id: input.zoneId,
      p_lat: input.latitude,
      p_lon: input.longitude,
    });
    if (error) throw errors.dependencyUnavailable(undefined, error);
    return toResult(data[0]);
  }

  async checkPointInFestival(input: {
    festivalId: string;
    latitude: number | null;
    longitude: number | null;
  }): Promise<GeoValidationResult> {
    if (input.latitude === null || input.longitude === null) {
      return { status: "unknown", reasonCode: "MISSING_COORDINATES" };
    }
    if (!this.validateCoordinates(input.latitude, input.longitude)) {
      return { status: "unknown", reasonCode: "INVALID_COORDINATES" };
    }
    const { data, error } = await serviceDb().rpc("geo_point_in_festival", {
      p_festival_id: input.festivalId,
      p_lat: input.latitude,
      p_lon: input.longitude,
    });
    if (error) throw errors.dependencyUnavailable(undefined, error);
    return toResult(data[0]);
  }
}
