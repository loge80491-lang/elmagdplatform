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
  vehicleType?: string;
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
  captainUid: string
): CaptainDispatchInboxPayload {
  if (!isNonEmptyString(trip.tripId) || !isNonEmptyString(captainUid)) {
    throw new TypeError("Trip ID and captain UID are required");
  }
  if (trip.state !== "requested" || (trip.captainId && trip.captainId.length > 0)) {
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

  const payload: {
    tripId: string;
    captainUid: string;
    pickup: GeoPoint;
    requestedAtMs: number;
    expiresAtMs: number;
    vehicleType?: string;
  } = {
    tripId: trip.tripId.trim(),
    captainUid: captainUid.trim(),
    pickup: { lat: trip.pickup.lat, lng: trip.pickup.lng },
    requestedAtMs: trip.requestedAtMs,
    expiresAtMs: trip.nowMs + trip.ttlMs
  };
  if (typeof trip.vehicleType === "string" && trip.vehicleType.trim()) {
    payload.vehicleType = trip.vehicleType.trim().slice(0, 40);
  }
  return Object.freeze(payload);
}
