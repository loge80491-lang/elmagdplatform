import type { CaptainDispatchStatus } from "./dispatch-geo.js";
import { canDispatchTripToCaptain } from "./dispatch-eligibility.js";
import {
  buildMinimalDispatchPayload,
  type CaptainDispatchInboxPayload,
  type DispatchableTripInput,
} from "./dispatch-contract.js";

export type DispatchCandidate = Readonly<{
  uid: string;
  status: CaptainDispatchStatus;
}>;

export type DispatchPlanInput = Omit<DispatchableTripInput, "nowMs" | "ttlMs">;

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
): readonly CaptainDispatchInboxPayload[] {
  if (!Array.isArray(candidates) || !Number.isFinite(nowMs)) return Object.freeze([]);
  const seen = new Set<string>();
  const entries: CaptainDispatchInboxPayload[] = [];

  for (const candidate of candidates) {
    if (typeof candidate !== "object" || candidate === null
        || typeof candidate.uid !== "string" || candidate.uid.trim().length === 0
        || seen.has(candidate.uid.trim())) continue;
    const uid = candidate.uid.trim();
    seen.add(uid);

    if (!canDispatchTripToCaptain({
      trip,
      captain: candidate.status,
      nowMs,
      radiusKm,
    })) continue;

    try {
      entries.push(buildMinimalDispatchPayload({
        ...trip,
        nowMs,
        ttlMs,
      }, uid));
    } catch {
      // Malformed trip metadata or TTL must never produce an inbox entry.
      return Object.freeze([]);
    }
  }
  return Object.freeze(entries);
}
