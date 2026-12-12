import type { GeoValidationResult, GeoValidationService, GeometryValidationResult } from "../geo";

/**
 * TEST DOUBLE — GeoValidationService stub with configurable answers. The real
 * implementation is PostGIS-backed (FEST-04).
 */
export class StubGeoValidationService implements GeoValidationService {
  constructor(private readonly answer: GeoValidationResult = { status: "inside", zoneId: "stub-zone" }) {}

  validateCoordinates(lat: number, lon: number): boolean {
    return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
  }

  validateGeometry(): Promise<GeometryValidationResult> {
    return Promise.resolve({
      valid: false,
      reasonCode: "INVALID_GEOJSON",
      detail: "stub does not validate geometry",
    });
  }

  checkPointInZone(input: {
    zoneId: string;
    latitude: number;
    longitude: number;
  }): Promise<GeoValidationResult> {
    if (!this.validateCoordinates(input.latitude, input.longitude)) {
      return Promise.resolve({ status: "unknown", reasonCode: "INVALID_COORDINATES" });
    }
    return Promise.resolve(this.answer);
  }

  checkPointInFestival(input: {
    festivalId: string;
    latitude: number | null;
    longitude: number | null;
  }): Promise<GeoValidationResult> {
    if (input.latitude === null || input.longitude === null) {
      return Promise.resolve({ status: "unknown", reasonCode: "MISSING_COORDINATES" });
    }
    return this.checkPointInZone({
      zoneId: "festival",
      latitude: input.latitude,
      longitude: input.longitude,
    });
  }
}
