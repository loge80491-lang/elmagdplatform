import { haversineKm, type CaptainDispatchStatus } from "./dispatch-geo.js";
import { canDispatchTripToCaptain } from "./dispatch-eligibility.js";
import {
  buildMinimalDispatchPayload,
  type CaptainDispatchInboxPayload,
  type DispatchableTripInput,
} from "./dispatch-contract.js";

export type DispatchCandidate = Readonly<{
  uid: string;
  status: CaptainDispatchStatus;
  serviceZoneIds?: readonly string[];
}>;

export type DispatchPlanInput = Omit<DispatchableTripInput, "nowMs" | "ttlMs"> & Readonly<{eligibleZoneIds?: readonly string[]}>;

/**
 * Builds a deterministic, allowlisted fan-out plan from authoritative trip and
 * captain snapshots. It performs no reads or writes. A trusted dispatcher must
 * supply the snapshots and persist/revoke the returned entries.
 *
 * Invalid candidates are skipped fail-closed; duplicate captain UIDs are
 * collapsed so one trip produces at most one inbox item per captain.
 */
export function buildCaptainDispatchPlan(
  trip: DispatchPlanInput,
  candidates: readonly DispatchCandidate[],
  nowMs: number,
  ttlMs = 60_000,
  radiusKm?: number,
  maxCaptains = 20,
): readonly CaptainDispatchInboxPayload[] {
  if (!Array.isArray(candidates) || !Number.isFinite(nowMs)) return Object.freeze([]);
  const seen = new Set<string>();
  if (!Number.isSafeInteger(maxCaptains) || maxCaptains < 1 || maxCaptains > 100) return Object.freeze([]);
  const eligibleZones = Array.isArray(trip.eligibleZoneIds) ? new Set<string>(trip.eligibleZoneIds) : null;
  const ranked: Array<{uid:string;distanceKm:number;candidate:DispatchCandidate}> = [];

  for (const candidate of candidates) {
    if (typeof candidate !== "object" || candidate === null
        || typeof candidate.uid !== "string" || candidate.uid.trim().length === 0
        || seen.has(candidate.uid.trim())) continue;
    const uid = candidate.uid.trim();
    seen.add(uid);

    if (eligibleZones && (!Array.isArray(candidate.serviceZoneIds)
      || !candidate.serviceZoneIds.some((zoneId: string) => eligibleZones.has(zoneId)))) continue;

    if (!canDispatchTripToCaptain({
      trip,
      captain: candidate.status,
      nowMs,
      radiusKm,
    })) continue;

    try {
      const distanceKm = haversineKm(candidate.status.location as {lat:number;lng:number}, trip.pickup as {lat:number;lng:number});
      ranked.push({uid,distanceKm,candidate});
    } catch {
      continue;
    }
  }

  ranked.sort((a,b)=>a.distanceKm-b.distanceKm||a.uid.localeCompare(b.uid));
  const entries: CaptainDispatchInboxPayload[] = [];
  for (const item of ranked.slice(0,maxCaptains)) {
    try {
      const payload = buildMinimalDispatchPayload({
        ...trip,
        nowMs,
        ttlMs,
      }, item.uid, item.candidate.status.locationUpdatedAtMs);
      entries.push(Object.freeze({...payload,distanceKm:Math.round(item.distanceKm*1000)/1000}));
    } catch {
      // Malformed trip metadata or TTL must never produce an inbox entry.
      return Object.freeze([]);
    }
  }
  return Object.freeze(entries);
}
