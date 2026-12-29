export type GeoPoint = { lat: number; lng: number };
export type CaptainPresence = {
  id: string;
  role?: string;
  verificationStatus?: string;
  availability?: string;
  blocked?: boolean;
  lastLocation?: GeoPoint;
  lastLocationAt?: { toMillis?: () => number } | number;
};
export type NearbyCaptain = CaptainPresence & { distanceKm: number };

const validPoint = (p: any): p is GeoPoint =>
  !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng)
  && p.lat >= -90 && p.lat <= 90 && p.lng >= -180 && p.lng <= 180;

export function distanceKm(a: GeoPoint, b: GeoPoint): number {
  const rad = (n: number) => n * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Deterministic server-side selection: verified, online, unblocked, fresh GPS, <=15km, nearest 20. */
export function selectNearbyCaptains(
  pickup: GeoPoint,
  captains: CaptainPresence[],
  nowMs = Date.now(),
  radiusKm = 15,
  maxCaptains = 20,
  freshnessMs = 90_000
): NearbyCaptain[] {
  if (!validPoint(pickup)) throw new Error("Invalid pickup coordinates");
  if (!Number.isFinite(radiusKm) || radiusKm <= 0
    || !Number.isInteger(maxCaptains) || maxCaptains < 1
    || !Number.isFinite(freshnessMs) || freshnessMs <= 0) {
    throw new Error("Invalid dispatch limits");
  }
  return captains.flatMap(c => {
    if (!c || typeof c.id !== "string" || !c.id
      || c.role !== "captain" || c.verificationStatus !== "verified"
      || c.availability !== "online" || c.blocked === true
      || !validPoint(c.lastLocation)) return [];
    const rawTime = typeof c.lastLocationAt === "number"
      ? c.lastLocationAt : c.lastLocationAt?.toMillis?.();
    if (!Number.isFinite(rawTime) || nowMs - Number(rawTime) < 0
      || nowMs - Number(rawTime) > freshnessMs) return [];
    const distance = distanceKm(pickup, c.lastLocation);
    if (distance > radiusKm) return [];
    return [{ ...c, distanceKm: Math.round(distance * 1000) / 1000 }];
  }).sort((a, b) => a.distanceKm - b.distanceKm || a.id.localeCompare(b.id))
    .slice(0, maxCaptains);
}
