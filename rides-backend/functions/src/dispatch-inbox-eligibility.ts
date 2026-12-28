import { haversineKm, isValidGeoPoint } from "./dispatch-geo.js";
import { getTripEligibleZoneIds, resolveCaptainDispatchLocation, type ServiceArea } from "./dispatch-zones.js";

export type DispatchInboxRevalidationInput = Readonly<{
  trip: {
    tripId: string;
    state: string;
    captainId?: string | null;
    pickup: unknown;
    requestedAtMs: number;
  } | null;
  captain: {
    uid: string;
    verified: boolean;
    online: boolean;
    blocked: boolean;
    serviceZoneIds: readonly string[];
  } | null;
  location: {
    lat: number;
    lng: number;
    updatedAtMs: number;
  } | null;
  inbox: {
    tripId: string;
    captainUid: string;
    expiresAtMs: number;
    captainLocationUpdatedAtMs: number;
  };
  areas: readonly ServiceArea[];
  nowMs: number;
  radiusKm?: number;
  inviteTtlMs?: number;
  maxLocationAgeMs?: number;
}>;

/** Re-checks the exact current eligibility of an already-issued invitation. */
export function isDispatchInboxStillEligible(input: DispatchInboxRevalidationInput): boolean {
  if (typeof input !== "object" || input === null || !Number.isFinite(input.nowMs)) return false;
  const { trip, captain, location, inbox, areas, nowMs } = input;
  const radiusKm = input.radiusKm ?? 15;
  const inviteTtlMs = input.inviteTtlMs ?? 60_000;
  const maxLocationAgeMs = input.maxLocationAgeMs ?? 120_000;
  if (!trip || !captain || !location || !inbox || !Array.isArray(areas)) return false;
  if (typeof trip.tripId !== "string" || trip.tripId !== inbox.tripId
      || typeof captain.uid !== "string" || captain.uid !== inbox.captainUid) return false;
  if (trip.state !== "requested" || (trip.captainId !== undefined && trip.captainId !== null)) return false;
  if (!Number.isFinite(trip.requestedAtMs) || trip.requestedAtMs > nowMs
      || nowMs - trip.requestedAtMs > inviteTtlMs) return false;
  if (!Number.isFinite(inbox.expiresAtMs) || inbox.expiresAtMs <= nowMs
      || inbox.expiresAtMs - nowMs > inviteTtlMs) return false;
  if (!captain.verified || !captain.online || captain.blocked) return false;
  if (!isValidGeoPoint(location) || !Number.isFinite(location.updatedAtMs)
      || location.updatedAtMs > nowMs || nowMs - location.updatedAtMs > maxLocationAgeMs) return false;
  if (!Number.isFinite(inbox.captainLocationUpdatedAtMs)
      || inbox.captainLocationUpdatedAtMs !== location.updatedAtMs) return false;
  if (!Array.isArray(captain.serviceZoneIds) || !isValidGeoPoint(trip.pickup)) return false;

  const eligibleZoneIds = getTripEligibleZoneIds(trip.pickup, areas);
  if (!eligibleZoneIds.length
      || !captain.serviceZoneIds.some(id => eligibleZoneIds.includes(id))) return false;
  const resolved = resolveCaptainDispatchLocation({
    liveLocation: location,
    locationUpdatedAtMs: location.updatedAtMs,
    nowMs,
    selectedZoneIds: captain.serviceZoneIds,
    eligibleZoneIds,
    areas,
    pickup: trip.pickup,
    maxLocationAgeMs,
  });
  // The live fix must still be the same fix used to create the invitation.
  if (!resolved || resolved.source !== "live"
      || resolved.locationUpdatedAtMs !== inbox.captainLocationUpdatedAtMs) return false;
  try {
    return haversineKm(resolved.location, trip.pickup) <= radiusKm + 1e-9;
  } catch {
    return false;
  }
}
