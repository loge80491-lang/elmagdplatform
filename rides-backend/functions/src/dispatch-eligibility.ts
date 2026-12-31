import {
  DEFAULT_DISPATCH_RADIUS_KM,
  isCaptainEligibleForDispatch,
  isWithinDispatchRadius,
  type CaptainDispatchStatus,
} from "./dispatch-geo.js";
import type { DispatchableTripInput } from "./dispatch-contract.js";

export type DispatchDecisionInput = Readonly<{
  trip: Pick<DispatchableTripInput, "state" | "captainId" | "pickup">;
  captain: CaptainDispatchStatus;
  nowMs: number;
  radiusKm?: number;
}>;

/**
 * Pure final eligibility gate for a single captain/one requested trip.
 * This is decision logic only: it does not authorize reads or writes and must
 * be called by a trusted dispatcher after loading authoritative records.
 *
 * Runtime guards are intentional: persisted Firestore values and JavaScript
 * callers are not protected by TypeScript's compile-time input types.
 */
export function canDispatchTripToCaptain(input: DispatchDecisionInput): boolean {
  if (typeof input !== "object" || input === null) return false;
  if (!Number.isFinite(input.nowMs)) return false;
  if (typeof input.trip !== "object" || input.trip === null
      || typeof input.captain !== "object" || input.captain === null) return false;

  const trip = input.trip;
  if (trip.state !== "requested" || trip.captainId != null) return false;
  if (!isCaptainEligibleForDispatch(input.captain, input.nowMs)) return false;

  const radiusKm = input.radiusKm ?? DEFAULT_DISPATCH_RADIUS_KM;
  try {
    return isWithinDispatchRadius(
      input.captain.location as {lat:number;lng:number},
      trip.pickup as {lat:number;lng:number},
      radiusKm
    );
  } catch {
    return false;
  }
}
