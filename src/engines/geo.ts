/**
 * Geospatial utilities for West Bengal Bus Routes & Tracking.
 * RULE: Never present straight-line Haversine distance as true road distance.
 * Always distinguish road_network distances from haversine_adjusted approximations.
 */

const EARTH_RADIUS_KM = 6371.0088;
const WEST_BENGAL_ROAD_DETOUR_FACTOR = 1.24; // Empirically conservative road curvature factor for WB corridors

export interface GeoPoint {
  latitude: number;
  longitude: number;
}

export function isValidCoordinate(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/**
 * Great-circle Haversine distance in kilometers.
 */
export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Estimates road distance when road-network routing is offline.
 * Explicitly applies a detour factor rather than pretending straight-line == road distance.
 */
export function estimateRoadDistanceKm(
  a: GeoPoint,
  b: GeoPoint,
  detourFactor = WEST_BENGAL_ROAD_DETOUR_FACTOR
): number {
  return Number((haversineDistanceKm(a, b) * detourFactor).toFixed(2));
}

/**
 * Computes forward azimuth bearing in degrees (0..360) from point A to B.
 */
export function calculateBearingDeg(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);
  const dLng = toRad(b.longitude - a.longitude);

  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Smallest angle difference between two compass headings (0..180).
 */
export function headingDifferenceDeg(h1: number, h2: number): number {
  const diff = Math.abs(h1 - h2) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Minimum distance in km from a point to a route polyline (array of [lat, lng] vertices).
 */
export function distanceToPolylineKm(point: GeoPoint, polyline: [number, number][]): number {
  if (polyline.length === 0) return Number.POSITIVE_INFINITY;
  if (polyline.length === 1) {
    return haversineDistanceKm(point, { latitude: polyline[0][0], longitude: polyline[0][1] });
  }

  let minKm = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polyline.length - 1; i++) {
    const segDist = pointToSegmentDistanceKm(
      point,
      { latitude: polyline[i][0], longitude: polyline[i][1] },
      { latitude: polyline[i + 1][0], longitude: polyline[i + 1][1] }
    );
    if (segDist < minKm) minKm = segDist;
  }
  return Number(minKm.toFixed(3));
}

function pointToSegmentDistanceKm(p: GeoPoint, v: GeoPoint, w: GeoPoint): number {
  const cosLat = Math.cos((p.latitude * Math.PI) / 180);
  const px = p.longitude * cosLat;
  const py = p.latitude;
  const vx = v.longitude * cosLat;
  const vy = v.latitude;
  const wx = w.longitude * cosLat;
  const wy = w.latitude;

  const l2 = (wx - vx) * (wx - vx) + (wy - vy) * (wy - vy);
  if (l2 === 0) return haversineDistanceKm(p, v);
  const t = Math.max(0, Math.min(1, ((px - vx) * (wx - vx) + (py - vy) * (wy - vy)) / l2));
  const projLat = v.latitude + t * (w.latitude - v.latitude);
  const projLng = v.longitude + t * (w.longitude - v.longitude);
  return haversineDistanceKm(p, { latitude: projLat, longitude: projLng });
}

/**
 * Optional online OSRM road-network route distance & geometry lookup.
 * Falls back cleanly to null when offline or rate-limited.
 */
export async function fetchOsrmRoadRoute(
  stops: GeoPoint[],
  osrmBaseUrl = (import.meta.env?.VITE_OSRM_BASE_URL as string | undefined) ||
    'https://router.project-osrm.org'
): Promise<{
  totalDistanceKm: number;
  legDistancesKm: number[];
  geometry: [number, number][];
} | null> {
  if (stops.length < 2) return null;
  try {
    const coords = stops.map((s) => `${s.longitude},${s.latitude}`).join(';');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(
      `${osrmBaseUrl}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      routes?: Array<{
        distance: number;
        legs: Array<{ distance: number }>;
        geometry: { coordinates: [number, number][] };
      }>;
    };
    const route = data.routes?.[0];
    if (!route) return null;

    return {
      totalDistanceKm: Number((route.distance / 1000).toFixed(2)),
      legDistancesKm: route.legs.map((leg) => Number((leg.distance / 1000).toFixed(2))),
      geometry: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    };
  } catch {
    return null;
  }
}
