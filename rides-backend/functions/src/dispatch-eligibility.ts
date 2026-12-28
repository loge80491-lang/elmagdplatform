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
 */
export function canDispatchTripToCaptain(input: DispatchDecisionInput): boolean {
  if (input.trip.state !== "requested" || input.trip.captainId != null) return false;
  if (!isCaptainEligibleForDispatch(input.captain, input.nowMs)) return false;
  const radiusKm = input.radiusKm ?? DEFAULT_DISPATCH_RADIUS_KM;
  try {
    return isWithinDispatchRadius(input.captain.location as {lat:number;lng:number}, input.trip.pickup as {lat:number;lng:number}, radiusKm);
  } catch {
    return false;
  }
}
