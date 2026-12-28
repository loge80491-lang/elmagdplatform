export type GeoPoint = Readonly<{ lat: number; lng: number }>;

export const EARTH_RADIUS_KM = 6371;
export const DEFAULT_DISPATCH_RADIUS_KM = 15;
export const DEFAULT_LOCATION_MAX_AGE_MS = 120_000;

export function isValidCoordinate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isValidGeoPoint(value: unknown): value is GeoPoint {
  if (typeof value !== "object" || value === null) return false;
  const point = value as Record<string, unknown>;
  return isValidCoordinate(point.lat) && isValidCoordinate(point.lng)
    && point.lat >= -90 && point.lat <= 90
    && point.lng >= -180 && point.lng <= 180;
}

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  if (!isValidGeoPoint(a) || !isValidGeoPoint(b)) {
    throw new TypeError("Both coordinates must be valid latitude/longitude points");
  }
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const lat1 = radians(a.lat);
  const lat2 = radians(b.lat);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  // Clamp floating-point drift to the mathematically valid interval.
  const bounded = Math.min(1, Math.max(0, h));
  return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(bounded), Math.sqrt(1 - bounded));
}

export function isWithinDispatchRadius(
  captain: GeoPoint,
  pickup: GeoPoint,
  radiusKm = DEFAULT_DISPATCH_RADIUS_KM
): boolean {
  if (!isValidCoordinate(radiusKm) || radiusKm < 0) {
    throw new RangeError("Dispatch radius must be a finite non-negative number");
  }
  // Small tolerance avoids excluding a mathematically exact boundary due to floating-point rounding.\n  return haversineKm(captain, pickup) <= radiusKm + 1e-9;
}

export type CaptainDispatchStatus = Readonly<{
  verified: boolean;
  online: boolean;
  blocked: boolean;
  location: unknown;
  locationUpdatedAtMs: number;
}>;

export function isCaptainEligibleForDispatch(
  captain: CaptainDispatchStatus,
  nowMs: number,
  maxLocationAgeMs = DEFAULT_LOCATION_MAX_AGE_MS
): boolean {
  if (!isValidCoordinate(nowMs) || !isValidCoordinate(maxLocationAgeMs) || maxLocationAgeMs < 0) {
    return false;
  }
  const age = nowMs - captain.locationUpdatedAtMs;
  return captain.verified === true
    && captain.online === true
    && captain.blocked === false
    && isValidGeoPoint(captain.location)
    && isValidCoordinate(captain.locationUpdatedAtMs)
    && age >= 0 && age <= maxLocationAgeMs;
}
