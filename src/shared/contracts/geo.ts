/**
 * CORE-09 / FEST-04 — Geographical validation contract.
 * Owner: Developer 1. Consumers: photos pipeline, artist matching, Developer 2 (brand zones).
 *
 * GeoJSON coordinate order is [longitude, latitude] (RFC 7946), WGS84 / SRID 4326.
 */
export const GEO_CONTRACT_VERSION = "1.1.0";

export interface DeviceLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  observedAt: string;
}

export type Position = [longitude: number, latitude: number];

export interface GeoJsonPolygon {
  type: "Polygon";
  coordinates: Position[][];
}

export interface GeoJsonMultiPolygon {
  type: "MultiPolygon";
  coordinates: Position[][][];
}

export type ZoneGeometry = GeoJsonPolygon | GeoJsonMultiPolygon;

export type ZoneKind = "festival_boundary" | "stage" | "external";

export interface GeoValidationResult {
  status: "inside" | "outside" | "unknown";
  zoneId?: string;
  reasonCode?: "MISSING_COORDINATES" | "INVALID_COORDINATES" | "NO_ZONE_CONFIGURED" | "OUTSIDE_ZONE";
}

export type GeometryValidationResult =
  | { valid: true; geometry: ZoneGeometry }
  | {
      valid: false;
      reasonCode:
        | "INVALID_GEOJSON"
        | "COORDINATE_OUT_OF_RANGE"
        | "RING_NOT_CLOSED"
        | "TOO_FEW_POINTS"
        | "SELF_INTERSECTION"
        | "EMPTY_GEOMETRY";
      detail?: string;
    };

export interface GeoValidationService {
  validateCoordinates(lat: number, lon: number): boolean;
  validateGeometry(input: unknown): Promise<GeometryValidationResult>;
  /** Is the point inside a specific zone (any kind, including Developer 2 external zones)? */
  checkPointInZone(input: {
    zoneId: string;
    latitude: number;
    longitude: number;
  }): Promise<GeoValidationResult>;
  /** Is the point inside the festival boundary? Missing coordinates → status "unknown". */
  checkPointInFestival(input: {
    festivalId: string;
    latitude: number | null;
    longitude: number | null;
  }): Promise<GeoValidationResult>;
}
