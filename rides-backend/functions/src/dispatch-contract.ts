import { isValidGeoPoint, type GeoPoint } from "./dispatch-geo.js";

export type DispatchableTripInput = Readonly<{
  tripId: string;
  state: string;
  captainId?: string | null;
  pickup: unknown;
  requestedAtMs: number;
  nowMs: number;
  ttlMs: number;
  vehicleType?: string;
}>;

export type CaptainDispatchInboxPayload = Readonly<{
  tripId: string;
  captainUid: string;
  pickup: GeoPoint;
  requestedAtMs: number;
  expiresAtMs: number;
  captainLocationUpdatedAtMs: number;
  vehicleType?: string;
  distanceKm?: number;
}>;

const MAX_TTL_MS = 5 * 60_000;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Builds an allowlisted, pre-selection inbox projection.
 * Never pass a full trip document to this function: destination, customer identity,
 * phone numbers, notes, and payment data are intentionally not represented.
 */
export function buildMinimalDispatchPayload(
  trip: DispatchableTripInput,
  captainUid: string,
  captainLocationUpdatedAtMs = trip.nowMs
): CaptainDispatchInboxPayload {
  if (!isNonEmptyString(trip.tripId) || !isNonEmptyString(captainUid)) {
    throw new TypeError("Trip ID and captain UID are required");
  }
  if (trip.state !== "requested" || (trip.captainId !== undefined && trip.captainId !== null)) {
    throw new Error("Only unassigned requested trips can be dispatched");
  }
  if (!isValidGeoPoint(trip.pickup)) {
    throw new TypeError("A valid pickup coordinate is required");
  }
  if (!Number.isFinite(trip.requestedAtMs) || !Number.isFinite(trip.nowMs)
      || !Number.isFinite(trip.ttlMs) || trip.ttlMs <= 0 || trip.ttlMs > MAX_TTL_MS) {
    throw new RangeError("Dispatch timestamps or expiry are invalid");
  }
  if (trip.requestedAtMs > trip.nowMs || trip.nowMs - trip.requestedAtMs > MAX_TTL_MS) {
    throw new RangeError("Trip request is stale or has a future timestamp");
  }
  if (!Number.isFinite(captainLocationUpdatedAtMs)
      || captainLocationUpdatedAtMs > trip.nowMs
      || trip.nowMs - captainLocationUpdatedAtMs > 120_000) {
    throw new RangeError("Captain location snapshot is stale or invalid");
  }

  const payload: {
    tripId: string;
    captainUid: string;
    pickup: GeoPoint;
    requestedAtMs: number;
    expiresAtMs: number;
    captainLocationUpdatedAtMs: number;
    vehicleType?: string;
    distanceKm?: number;
  } = {
    tripId: trip.tripId.trim(),
    captainUid: captainUid.trim(),
    pickup: { lat: trip.pickup.lat, lng: trip.pickup.lng },
    requestedAtMs: trip.requestedAtMs,
    expiresAtMs: trip.nowMs + trip.ttlMs,
    captainLocationUpdatedAtMs
  };
  if (typeof trip.vehicleType === "string" && trip.vehicleType.trim()) {
    payload.vehicleType = trip.vehicleType.trim().slice(0, 40);
  }
  return Object.freeze(payload);
}

/**
 * Validates an inbox document at the read boundary. Unknown fields are rejected,
 * preventing accidental expansion of the pre-selection data contract.
 */
export function isValidCaptainDispatchInboxPayload(
  value: unknown,
  expectedCaptainUid: string,
  nowMs: number
): value is CaptainDispatchInboxPayload {
  if (typeof value !== "object" || value === null || !isNonEmptyString(expectedCaptainUid)
      || !Number.isFinite(nowMs)) return false;
  const item = value as Record<string, unknown>;
  const allowedKeys = new Set([
    "tripId", "captainUid", "pickup", "requestedAtMs", "expiresAtMs", "captainLocationUpdatedAtMs", "vehicleType", "distanceKm"
  ]);
  if (Object.keys(item).some(key => !allowedKeys.has(key))) return false;
  if (!isNonEmptyString(item.tripId) || item.captainUid !== expectedCaptainUid
      || !isValidGeoPoint(item.pickup)
      || !Number.isFinite(item.requestedAtMs)
      || !Number.isFinite(item.expiresAtMs)
      || !Number.isFinite(item.captainLocationUpdatedAtMs)) return false;
  // The nested coordinate map is also an allowlist boundary. Do not permit
  // metadata or private trip fields to be smuggled inside the pickup object.
  const pickup = item.pickup as Record<string, unknown>;
  if (Object.keys(pickup).some(key => key !== "lat" && key !== "lng")
      || Object.keys(pickup).length !== 2) return false;
  const requestedAtMs = item.requestedAtMs as number;
  const expiresAtMs = item.expiresAtMs as number;
  // Recheck request freshness at the read boundary as well as expiry. Otherwise
  // a malformed/stale inbox document could remain visible with a newly extended TTL.
  const captainLocationUpdatedAtMs = item.captainLocationUpdatedAtMs as number;
  if (requestedAtMs > nowMs
      || nowMs - requestedAtMs > MAX_TTL_MS
      || expiresAtMs <= nowMs
      || expiresAtMs - nowMs > MAX_TTL_MS
      || expiresAtMs <= requestedAtMs
      || captainLocationUpdatedAtMs > nowMs
      || nowMs - captainLocationUpdatedAtMs > 120_000) return false;
  if (item.distanceKm !== undefined && (!Number.isFinite(item.distanceKm) || (item.distanceKm as number) < 0 || (item.distanceKm as number) > 15.001)) return false;
  if (item.vehicleType !== undefined
      && (typeof item.vehicleType !== "string"
        || item.vehicleType.length > 40
        || item.vehicleType.trim().length === 0)) return false;
  return true;
}
