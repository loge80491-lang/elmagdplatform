import { haversineKm, isValidGeoPoint, type GeoPoint } from "./dispatch-geo.js";

export type ServiceArea = Readonly<{
  id: string;
  center: GeoPoint;
  radiusKm: number;
  adjacentZoneIds: readonly string[];
  active: boolean;
}>;

export type ResolvedCaptainLocation = Readonly<{
  location: GeoPoint;
  locationUpdatedAtMs: number;
  source: "live" | "zone_center";
  fallbackZoneId?: string;
}>;

export const DEFAULT_LIVE_LOCATION_MAX_AGE_MS = 120_000;

export function isValidServiceArea(value: unknown): value is ServiceArea {
  if (typeof value !== "object" || value === null) return false;
  const area = value as Record<string, unknown>;
  return typeof area.id === "string" && area.id.trim().length > 0
    && isValidGeoPoint(area.center)
    && typeof area.radiusKm === "number" && Number.isFinite(area.radiusKm)
    && area.radiusKm > 0 && area.radiusKm <= 100
    && Array.isArray(area.adjacentZoneIds)
    && area.adjacentZoneIds.every(id => typeof id === "string" && id.trim().length > 0)
    && typeof area.active === "boolean";
}

/** Return service areas containing the pickup, plus their configured active neighbours. */
export function getTripEligibleZoneIds(
  pickup: GeoPoint,
  areas: readonly ServiceArea[]
): readonly string[] {
  if (!isValidGeoPoint(pickup) || !Array.isArray(areas)) return Object.freeze([]);
  const active = new Map(areas.filter(isValidServiceArea).filter(a => a.active).map(a => [a.id, a]));
  const selected = new Set<string>();
  for (const area of active.values()) {
    if (haversineKm(pickup, area.center) <= area.radiusKm) {
      selected.add(area.id);
      for (const adjacentId of area.adjacentZoneIds) {
        if (active.has(adjacentId)) selected.add(adjacentId);
      }
    }
  }
  return Object.freeze([...selected].sort());
}

/**
 * A fresh live location always wins, including when it is outside the 15 km
 * dispatch radius. A service-area centre is used only when live GPS is absent,
 * invalid, in the future, or stale.
 */
export function resolveCaptainDispatchLocation(input: {
  liveLocation: unknown;
  locationUpdatedAtMs: number;
  nowMs: number;
  selectedZoneIds: readonly string[];
  eligibleZoneIds: readonly string[];
  areas: readonly ServiceArea[];
  pickup: GeoPoint;
  maxLocationAgeMs?: number;
}): ResolvedCaptainLocation | null {
  const maxAge = input.maxLocationAgeMs ?? DEFAULT_LIVE_LOCATION_MAX_AGE_MS;
  const age = input.nowMs - input.locationUpdatedAtMs;
  if (isValidGeoPoint(input.liveLocation) && Number.isFinite(input.locationUpdatedAtMs)) {
    // A known but stale/future live fix is not equivalent to missing GPS.
    // Reject it rather than silently substituting a service-area centre.
    if (age < 0 || age > maxAge) return null;
    return {
      location: { lat: input.liveLocation.lat, lng: input.liveLocation.lng },
      locationUpdatedAtMs: input.locationUpdatedAtMs,
      source: "live",
    };
  }

  const eligible = new Set(input.eligibleZoneIds);
  const active = new Map(input.areas.filter(isValidServiceArea).filter(a => a.active).map(a => [a.id, a]));
  const fallbackAreas = input.selectedZoneIds
    .filter(id => eligible.has(id))
    .map(id => active.get(id))
    .filter((area): area is ServiceArea => Boolean(area));
  fallbackAreas.sort((a, b) =>
    haversineKm(a.center, input.pickup) - haversineKm(b.center, input.pickup)
    || a.id.localeCompare(b.id));
  const fallback = fallbackAreas[0];
  if (!fallback) return null;
  return {
    location: { lat: fallback.center.lat, lng: fallback.center.lng },
    // This timestamp marks the fallback decision, not a claim that GPS was received.
    locationUpdatedAtMs: input.nowMs,
    source: "zone_center",
    fallbackZoneId: fallback.id,
  };
}
