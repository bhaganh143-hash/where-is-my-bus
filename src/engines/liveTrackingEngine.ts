import type {
  BusLivePosition,
  BusRoute,
  ManualReport,
  PassengerGpsObservation,
  ScheduleStopTime,
} from '@/types/domain';
import {
  calculateBearingDeg,
  distanceToPolylineKm,
  haversineDistanceKm,
  headingDifferenceDeg,
  isValidCoordinate,
} from './geo';
import { parseTimeToMinutes } from './timetableEngine';

/**
 * ============================================================================
 * PASSENGER-POWERED HYBRID LIVE BUS TRACKING ENGINE (Section 9)
 * ============================================================================
 * Sources (in strict truthfulness hierarchy):
 * A. LIVE_GPS: Validated, freshness- & accuracy-weighted aggregation across
 *    independent passenger sessions on the SAME bus & trip.
 * B. MANUAL_REPORT: Recent passenger arrival/departure/location event.
 * C. PREDICTED: Timetable + route geometry interpolation (explicitly labelled
 *    as Timetable Prediction — NEVER shown as Live GPS!).
 * D. UNAVAILABLE: Insufficient evidence.
 */

export interface ValidationResult {
  valid: boolean;
  reason?:
    | 'invalid_coordinates'
    | 'low_accuracy'
    | 'expired_observation'
    | 'future_timestamp'
    | 'off_route'
    | 'unrealistic_jump'
    | 'duplicate_observation'
    | 'wrong_direction';
}

export interface TrackingThresholds {
  maxAccuracyMeters: number;
  maxFreshnessSeconds: number;
  maxRouteDeviationKm: number;
  maxSpeedKmh: number;
  minDuplicateIntervalMs: number;
}

export const DEFAULT_TRACKING_THRESHOLDS: TrackingThresholds = {
  maxAccuracyMeters: 80,
  maxFreshnessSeconds: 300, // 5 min live GPS window
  maxRouteDeviationKm: 3.5, // Allow road detours/bypasses up to 3.5 km
  maxSpeedKmh: 125,         // Reject GPS teleportation > 125 km/h for buses
  minDuplicateIntervalMs: 3000,
};

export function validateGpsObservation(
  obs: PassengerGpsObservation,
  route: BusRoute,
  previousFromSameSession: PassengerGpsObservation | null,
  nowMs: number = Date.now(),
  thresholds: TrackingThresholds = DEFAULT_TRACKING_THRESHOLDS
): ValidationResult {
  if (!isValidCoordinate(obs.latitude, obs.longitude)) {
    return { valid: false, reason: 'invalid_coordinates' };
  }

  if (!Number.isFinite(obs.accuracyMeters) || obs.accuracyMeters > thresholds.maxAccuracyMeters) {
    return { valid: false, reason: 'low_accuracy' };
  }

  const obsTimeMs = new Date(obs.recordedAt).getTime();
  if (Number.isNaN(obsTimeMs)) {
    return { valid: false, reason: 'expired_observation' };
  }
  const ageSec = (nowMs - obsTimeMs) / 1000;
  if (ageSec > thresholds.maxFreshnessSeconds) {
    return { valid: false, reason: 'expired_observation' };
  }
  if (ageSec < -30) {
    return { valid: false, reason: 'future_timestamp' };
  }

  // Check alignment with the bus's route polyline
  const polyline: [number, number][] =
    route.geometryCoords.length >= 2
      ? route.geometryCoords
      : route.stops.map((s) => [s.latitude, s.longitude]);
  if (polyline.length >= 2) {
    const distKm = distanceToPolylineKm(
      { latitude: obs.latitude, longitude: obs.longitude },
      polyline
    );
    if (distKm > thresholds.maxRouteDeviationKm) {
      return { valid: false, reason: 'off_route' };
    }
  }

  // Check duplicate / teleportation against previous observation from the same session
  if (previousFromSameSession) {
    const prevTimeMs = new Date(previousFromSameSession.recordedAt).getTime();
    const dtMs = obsTimeMs - prevTimeMs;
    if (dtMs >= 0 && dtMs < thresholds.minDuplicateIntervalMs) {
      return { valid: false, reason: 'duplicate_observation' };
    }
    if (dtMs > 0) {
      const distKm = haversineDistanceKm(
        { latitude: previousFromSameSession.latitude, longitude: previousFromSameSession.longitude },
        { latitude: obs.latitude, longitude: obs.longitude }
      );
      const impliedKmh = distKm / (dtMs / 3_600_000);
      if (impliedKmh > thresholds.maxSpeedKmh) {
        return { valid: false, reason: 'unrealistic_jump' };
      }
    }
  }

  // Direction sanity check when heading and at least 2 stops exist
  if (obs.headingDeg !== null && route.stops.length >= 2) {
    const first = route.stops[0];
    const last = route.stops[route.stops.length - 1];
    const corridorHeading = calculateBearingDeg(
      { latitude: first.latitude, longitude: first.longitude },
      { latitude: last.latitude, longitude: last.longitude }
    );
    // Reject only if clearly moving directly opposite (> 150 deg) at > 25 km/h
    const speedKmh = (obs.speedMps ?? 0) * 3.6;
    if (speedKmh > 25 && headingDifferenceDeg(obs.headingDeg, corridorHeading) > 150) {
      return { valid: false, reason: 'wrong_direction' };
    }
  }

  return { valid: true };
}

function findNextStopAndEta(
  lat: number,
  lng: number,
  speedKmh: number | null,
  route: BusRoute
): { nextStopName: string | null; etaMinutes: number | null } {
  if (route.stops.length === 0) return { nextStopName: null, etaMinutes: null };

  // Find closest stop index along ordered stops
  let closestIdx = 0;
  let minKm = Number.POSITIVE_INFINITY;
  route.stops.forEach((stop, idx) => {
    const d = haversineDistanceKm({ latitude: lat, longitude: lng }, stop);
    if (d < minKm) {
      minKm = d;
      closestIdx = idx;
    }
  });

  // If very close (< 0.4 km) to stop i and not at last stop, next stop is i+1
  const targetIdx =
    minKm < 0.4 && closestIdx < route.stops.length - 1 ? closestIdx + 1 : closestIdx;
  const targetStop = route.stops[targetIdx];
  const distToTargetKm = haversineDistanceKm({ latitude: lat, longitude: lng }, targetStop) * 1.22;
  const effectiveSpeedKmh = speedKmh && speedKmh >= 10 ? speedKmh : 32;
  const etaMinutes = Math.max(1, Math.round((distToTargetKm / effectiveSpeedKmh) * 60));

  return { nextStopName: targetStop.stopName, etaMinutes };
}

/**
 * Multi-passenger weighted GPS aggregation strictly scoped to a single busId + tripId.
 */
export function aggregatePassengerGps(
  busId: string,
  tripId: string,
  route: BusRoute,
  observations: PassengerGpsObservation[],
  nowMs: number = Date.now(),
  thresholds: TrackingThresholds = DEFAULT_TRACKING_THRESHOLDS
): BusLivePosition | null {
  // Never merge unrelated buses or trips
  const scoped = observations
    .filter((o) => o.busId === busId && o.tripId === tripId)
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());

  const validLatestBySession = new Map<string, PassengerGpsObservation>();
  const lastRawBySession = new Map<string, PassengerGpsObservation>();

  for (const obs of scoped) {
    const prev = lastRawBySession.get(obs.passengerSessionId) ?? null;
    const check = validateGpsObservation(obs, route, prev, nowMs, thresholds);
    if (check.valid) {
      validLatestBySession.set(obs.passengerSessionId, obs);
      lastRawBySession.set(obs.passengerSessionId, obs);
    }
  }

  const validSessions = Array.from(validLatestBySession.values());
  if (validSessions.length === 0) return null;

  const polyline: [number, number][] =
    route.geometryCoords.length >= 2
      ? route.geometryCoords
      : route.stops.map((s) => [s.latitude, s.longitude]);

  let totalWeight = 0;
  let latSum = 0;
  let lngSum = 0;
  let speedSum = 0;
  let speedWeight = 0;
  let bestAccuracy = Number.POSITIVE_INFINITY;
  let newestMs = 0;
  let headingSin = 0;
  let headingCos = 0;
  let headingWeight = 0;

  for (const obs of validSessions) {
    const tMs = new Date(obs.recordedAt).getTime();
    if (tMs > newestMs) newestMs = tMs;
    if (obs.accuracyMeters < bestAccuracy) bestAccuracy = obs.accuracyMeters;

    const ageSec = Math.max(1, (nowMs - tMs) / 1000);
    const freshnessW = Math.exp(-ageSec / 90);
    const accuracyW = 1 / Math.max(5, obs.accuracyMeters);
    const routeDistKm =
      polyline.length >= 2
        ? distanceToPolylineKm({ latitude: obs.latitude, longitude: obs.longitude }, polyline)
        : 0;
    const proximityW = 1 / (1 + routeDistKm);

    const w = freshnessW * accuracyW * proximityW;
    totalWeight += w;
    latSum += obs.latitude * w;
    lngSum += obs.longitude * w;

    if (obs.speedMps !== null && obs.speedMps >= 0 && obs.speedMps * 3.6 <= thresholds.maxSpeedKmh) {
      speedSum += obs.speedMps * 3.6 * w;
      speedWeight += w;
    }

    if (obs.headingDeg !== null) {
      const rad = (obs.headingDeg * Math.PI) / 180;
      headingSin += Math.sin(rad) * w;
      headingCos += Math.cos(rad) * w;
      headingWeight += w;
    }
  }

  const aggLat = Number((latSum / totalWeight).toFixed(6));
  const aggLng = Number((lngSum / totalWeight).toFixed(6));
  const aggSpeedKmh = speedWeight > 0 ? Number((speedSum / speedWeight).toFixed(1)) : null;
  const aggHeading =
    headingWeight > 0
      ? Number((((Math.atan2(headingSin, headingCos) * 180) / Math.PI + 360) % 360).toFixed(1))
      : null;

  const passengerCount = validSessions.length;
  const freshnessFactor = Math.exp(-Math.max(0, (nowMs - newestMs) / 1000) / 240);
  const confidence = Number(
    Math.min(0.98, (0.48 + Math.min(passengerCount, 5) * 0.1) * freshnessFactor).toFixed(2)
  );

  const { nextStopName, etaMinutes } = findNextStopAndEta(aggLat, aggLng, aggSpeedKmh, route);

  return {
    busId,
    tripId,
    status: 'LIVE_GPS',
    latitude: aggLat,
    longitude: aggLng,
    speedKmh: aggSpeedKmh,
    headingDeg: aggHeading,
    accuracyMeters: Number(bestAccuracy.toFixed(1)),
    confidence,
    contributingPassengers: passengerCount,
    nextStopName,
    nextStopEtaMinutes: etaMinutes,
    directionLabel: `${route.startingStop} → ${route.endingStop}`,
    sourceLabel: `Aggregated from ${passengerCount} active passenger GPS ${passengerCount === 1 ? 'session' : 'sessions'}`,
    lastUpdatedAt: new Date(newestMs).toISOString(),
    isStale: nowMs - newestMs > 180_000,
  };
}

/**
 * Timetable-only prediction fallback when neither fresh GPS nor manual reports exist.
 * Explicitly returns status: 'PREDICTED' — NEVER falsely reports LIVE_GPS.
 */
export function predictPositionFromTimetable(
  busId: string,
  route: BusRoute,
  stopTimes: ScheduleStopTime[],
  now: Date = new Date()
): BusLivePosition {
  const ordered = [...stopTimes].sort((a, b) => a.stopOrder - b.stopOrder);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const timedStops = ordered
    .map((s) => ({
      stop: s,
      min:
        parseTimeToMinutes(s.departureTime ?? s.arrivalTime ?? s.estimatedDepartureTime ?? s.estimatedArrivalTime),
    }))
    .filter((entry): entry is { stop: ScheduleStopTime; min: number } => entry.min !== null);

  if (timedStops.length < 2) {
    return {
      busId,
      status: 'UNAVAILABLE',
      latitude: null,
      longitude: null,
      speedKmh: null,
      headingDeg: null,
      accuracyMeters: null,
      confidence: 0,
      contributingPassengers: 0,
      nextStopName: null,
      nextStopEtaMinutes: null,
      directionLabel: `${route.startingStop} → ${route.endingStop}`,
      sourceLabel: 'Insufficient timetable or live data',
      lastUpdatedAt: null,
      isStale: true,
    };
  }

  const startMin = timedStops[0].min;
  const endMin = timedStops[timedStops.length - 1].min;

  if (nowMinutes < startMin || nowMinutes > endMin) {
    return {
      busId,
      status: 'UNAVAILABLE',
      latitude: null,
      longitude: null,
      speedKmh: null,
      headingDeg: null,
      accuracyMeters: null,
      confidence: 0,
      contributingPassengers: 0,
      nextStopName: timedStops[0].stop.stopName,
      nextStopEtaMinutes: nowMinutes < startMin ? startMin - nowMinutes : null,
      directionLabel: `${route.startingStop} → ${route.endingStop}`,
      sourceLabel: 'Outside active scheduled operating window',
      lastUpdatedAt: now.toISOString(),
      isStale: true,
    };
  }

  // Locate surrounding stops
  for (let i = 0; i < timedStops.length - 1; i++) {
    const a = timedStops[i];
    const b = timedStops[i + 1];
    if (nowMinutes >= a.min && nowMinutes <= b.min) {
      const span = Math.max(1, b.min - a.min);
      const ratio = (nowMinutes - a.min) / span;
      const lat = Number((a.stop.latitude + (b.stop.latitude - a.stop.latitude) * ratio).toFixed(6));
      const lng = Number((a.stop.longitude + (b.stop.longitude - a.stop.longitude) * ratio).toFixed(6));

      return {
        busId,
        status: 'PREDICTED',
        latitude: lat,
        longitude: lng,
        speedKmh: null,
        headingDeg: calculateBearingDeg(a.stop, b.stop),
        accuracyMeters: null,
        confidence: 0.42,
        contributingPassengers: 0,
        nextStopName: b.stop.stopName,
        nextStopEtaMinutes: Math.max(1, b.min - nowMinutes),
        directionLabel: `${route.startingStop} → ${route.endingStop}`,
        sourceLabel: 'Timetable & route prediction only (no live GPS)',
        lastUpdatedAt: now.toISOString(),
        isStale: false,
      };
    }
  }

  return {
    busId,
    status: 'UNAVAILABLE',
    latitude: null,
    longitude: null,
    speedKmh: null,
    headingDeg: null,
    accuracyMeters: null,
    confidence: 0,
    contributingPassengers: 0,
    nextStopName: null,
    nextStopEtaMinutes: null,
    directionLabel: `${route.startingStop} → ${route.endingStop}`,
    sourceLabel: 'No live tracking available',
    lastUpdatedAt: null,
    isStale: true,
  };
}

/**
 * Full hybrid resolver: LIVE_GPS -> MANUAL_REPORT -> PREDICTED -> UNAVAILABLE.
 */
export function resolveHybridLivePosition(params: {
  busId: string;
  tripId: string;
  route: BusRoute;
  stopTimes: ScheduleStopTime[];
  gpsObservations: PassengerGpsObservation[];
  manualReports: ManualReport[];
  now?: Date;
  isOffline?: boolean;
  lastKnownCached?: BusLivePosition | null;
}): BusLivePosition {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();

  // If offline, NEVER pretend cached position is live
  if (params.isOffline && params.lastKnownCached) {
    return {
      ...params.lastKnownCached,
      isStale: true,
      isOfflineCached: true,
      sourceLabel: `Offline cached position (last updated ${params.lastKnownCached.lastUpdatedAt ?? 'unknown'})`,
    };
  }

  // 1. Live multi-passenger GPS
  const gpsPosition = aggregatePassengerGps(
    params.busId,
    params.tripId,
    params.route,
    params.gpsObservations,
    nowMs
  );
  if (gpsPosition) return gpsPosition;

  // 2. Recent manual passenger location / stop report (within 20 minutes)
  const freshManual = [...params.manualReports]
    .filter((r) => {
      const ageMin = (nowMs - new Date(r.createdAt).getTime()) / 60000;
      return (
        r.busId === params.busId &&
        ageMin >= 0 &&
        ageMin <= 20 &&
        ['arrived_at_stop', 'departed_from_stop', 'currently_at_location'].includes(r.reportType)
      );
    })
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0];

  if (freshManual) {
    const matchedStop = params.route.stops.find(
      (s) => s.id === freshManual.stopId || s.stopName === freshManual.stopName
    );
    const lat = freshManual.latitude ?? matchedStop?.latitude ?? null;
    const lng = freshManual.longitude ?? matchedStop?.longitude ?? null;
    const next =
      lat !== null && lng !== null
        ? findNextStopAndEta(lat, lng, null, params.route)
        : { nextStopName: freshManual.stopName ?? null, etaMinutes: null };

    return {
      busId: params.busId,
      tripId: params.tripId,
      status: 'MANUAL_REPORT',
      latitude: lat,
      longitude: lng,
      speedKmh: null,
      headingDeg: null,
      accuracyMeters: null,
      confidence: freshManual.verified ? 0.72 : 0.55,
      contributingPassengers: 1,
      nextStopName: next.nextStopName,
      nextStopEtaMinutes: next.etaMinutes,
      directionLabel: `${params.route.startingStop} → ${params.route.endingStop}`,
      sourceLabel: `Manual passenger report (${freshManual.reportType.replace(/_/g, ' ')})`,
      lastUpdatedAt: freshManual.createdAt,
      isStale: (nowMs - new Date(freshManual.createdAt).getTime()) / 60000 > 12,
    };
  }

  // 3. Timetable prediction fallback
  return predictPositionFromTimetable(params.busId, params.route, params.stopTimes, now);
}
