import type { ScheduleStopTime } from '@/types/domain';
import { estimateRoadDistanceKm, isValidCoordinate } from './geo';

/**
 * ============================================================================
 * AUTOMATIC STOP TIMING CALCULATOR (Section 7)
 * ============================================================================
 * Strict Rules:
 * 1. NEVER overwrite verified timetable values (`arrivalTime` / `departureTime`).
 * 2. Use verified stop times as anchor points.
 * 3. Divide the route into segments between consecutive verified anchors.
 * 4. Allocate time proportionally by road distance, segment expected speed
 *    (urban vs highway/long-distance), traffic/time-of-day factor, and dwell time.
 * 5. Guarantee strict chronological ordering inside anchor bounds.
 * 6. If insufficient anchor or route distance data exists, mark "Time unavailable".
 */

export interface TimetableCalcOptions {
  baseSpeedKmh?: number;
  dwellMinutesPerStop?: number;
  isPeakHour?: boolean;
  historicalLegSpeedsKmh?: Record<string, number>; // optional stopId -> observed speed
}

export function parseTimeToMinutes(timeStr: string | null | undefined): number | null {
  if (!timeStr) return null;
  const match = timeStr.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(AM|PM))?$/i);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();

  if (minutes < 0 || minutes > 59) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'PM' && hours !== 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
  } else if (hours < 0 || hours > 23) {
    return null;
  }
  return hours * 60 + minutes;
}

export function formatMinutesTo24h(totalMinutes: number): string {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTimeDisplay12h(timeStr: string | null | undefined): string {
  const mins = parseTimeToMinutes(timeStr);
  if (mins === null) return '--:--';
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

function getLegDistanceKm(prev: ScheduleStopTime, curr: ScheduleStopTime): number {
  if (curr.distanceFromPrevKm > 0) {
    return curr.distanceFromPrevKm;
  }
  if (
    isValidCoordinate(prev.latitude, prev.longitude) &&
    isValidCoordinate(curr.latitude, curr.longitude)
  ) {
    return estimateRoadDistanceKm(
      { latitude: prev.latitude, longitude: prev.longitude },
      { latitude: curr.latitude, longitude: curr.longitude }
    );
  }
  return 0;
}

function inferSegmentSpeedKmh(
  legKm: number,
  anchorHour: number,
  options: TimetableCalcOptions,
  stopId: string
): number {
  if (options.historicalLegSpeedsKmh?.[stopId]) {
    return Math.max(12, options.historicalLegSpeedsKmh[stopId]);
  }
  const base = options.baseSpeedKmh ?? 36;
  // Short urban hops (< 6 km) move slower than intercity highway segments (> 20 km)
  let speed = legKm < 6 ? base * 0.68 : legKm > 20 ? base * 1.25 : base;

  // Peak hour congestion factor (08:00-11:00 and 17:00-20:30 IST)
  const peak =
    options.isPeakHour ??
    ((anchorHour >= 8 && anchorHour <= 11) || (anchorHour >= 17 && anchorHour <= 20));
  if (peak) {
    speed *= 0.85;
  }
  return Math.max(14, speed);
}

/**
 * Computes estimated intermediate stop timings without mutating verified times.
 */
export function calculateMissingStopTimings(
  rawStops: ScheduleStopTime[],
  options: TimetableCalcOptions = {}
): ScheduleStopTime[] {
  const ordered = [...rawStops]
    .sort((a, b) => a.stopOrder - b.stopOrder)
    .map((s) => ({ ...s }));

  if (ordered.length === 0) return ordered;

  const dwell = options.dwellMinutesPerStop ?? 2;

  // Identify verified anchor indices (stops that already have a valid verified time)
  const anchors: Array<{ index: number; depMin: number; arrMin: number }> = [];
  let dayRolloverOffset = 0;
  let lastAnchorMin: number | null = null;

  ordered.forEach((stop, idx) => {
    const rawArr = parseTimeToMinutes(stop.arrivalTime);
    const rawDep = parseTimeToMinutes(stop.departureTime);
    const hasVerifiedTime = (stop.isVerified || stop.timingLabel === 'Admin Corrected') && (rawArr !== null || rawDep !== null);

    if (hasVerifiedTime) {
      let arrMin = rawArr ?? rawDep!;
      let depMin = rawDep ?? rawArr!;
      // Handle overnight journeys crossing midnight (e.g., 22:30 -> 05:30)
      if (lastAnchorMin !== null && arrMin + dayRolloverOffset < lastAnchorMin - 30) {
        dayRolloverOffset += 1440;
      }
      arrMin += dayRolloverOffset;
      depMin += dayRolloverOffset;
      if (depMin < arrMin) depMin = arrMin;
      lastAnchorMin = depMin;
      anchors.push({ index: idx, arrMin, depMin });
    }
  });

  // If fewer than 2 anchors exist, check whether we can mark unanchored stops as Time unavailable
  if (anchors.length < 2) {
    return ordered.map((stop) => {
      if (stop.arrivalTime || stop.departureTime) return stop;
      return {
        ...stop,
        timingLabel: 'Time unavailable',
        estimatedArrivalTime: null,
        estimatedDepartureTime: null,
        estimateConfidence: 0,
        estimateMethod: 'insufficient_anchors',
      };
    });
  }

  // Process every segment between consecutive verified anchors
  for (let a = 0; a < anchors.length - 1; a++) {
    const startAnchor = anchors[a];
    const endAnchor = anchors[a + 1];
    const gapCount = endAnchor.index - startAnchor.index - 1;
    if (gapCount <= 0) continue;

    const availableDurationMin = endAnchor.arrMin - startAnchor.depMin;
    if (availableDurationMin <= 0) {
      // Chronologically impossible anchors: never invent misleading times
      for (let i = startAnchor.index + 1; i < endAnchor.index; i++) {
        ordered[i].timingLabel = 'Time unavailable';
        ordered[i].estimatedArrivalTime = null;
        ordered[i].estimatedDepartureTime = null;
        ordered[i].estimateConfidence = 0;
      }
      continue;
    }

    // Compute raw expected travel time per leg using road distance and expected segment speed
    const legWeights: number[] = [];
    let totalExpectedTravelMin = 0;
    let validDistanceLegs = 0;
    const anchorHour = Math.floor((startAnchor.depMin % 1440) / 60);

    for (let i = startAnchor.index + 1; i <= endAnchor.index; i++) {
      const legKm = getLegDistanceKm(ordered[i - 1], ordered[i]);
      if (legKm > 0) validDistanceLegs++;
      const speedKmh = inferSegmentSpeedKmh(legKm, anchorHour, options, ordered[i].routeStopId);
      const expectedMin = legKm > 0 ? (legKm / speedKmh) * 60 : 0;
      legWeights.push(expectedMin);
      totalExpectedTravelMin += expectedMin;
    }

    // Require genuine distance data; do NOT naively divide equally if all distances are missing
    if (totalExpectedTravelMin <= 0 || validDistanceLegs < legWeights.length) {
      for (let i = startAnchor.index + 1; i < endAnchor.index; i++) {
        ordered[i].timingLabel = 'Time unavailable';
        ordered[i].estimatedArrivalTime = null;
        ordered[i].estimatedDepartureTime = null;
        ordered[i].estimateConfidence = 0;
        ordered[i].estimateMethod = 'insufficient_route_distance';
      }
      continue;
    }

    // Reserve stop dwell times (capped so dwell never exceeds 25% of segment duration)
    const effectiveDwell = Math.min(dwell, (availableDurationMin * 0.25) / gapCount);
    const totalDwell = effectiveDwell * gapCount;
    const netTravelPool = Math.max(1, availableDurationMin - totalDwell);

    let cursorMin = startAnchor.depMin;
    for (let step = 0; step < gapCount; step++) {
      const stopIdx = startAnchor.index + 1 + step;
      const proportion = legWeights[step] / totalExpectedTravelMin;
      const legAllocatedMin = netTravelPool * proportion;
      const arrivalMin = Math.min(endAnchor.arrMin - 1, Math.max(cursorMin + 1, cursorMin + legAllocatedMin));
      const departureMin = Math.min(endAnchor.arrMin - 0.5, arrivalMin + effectiveDwell);

      // Preserve original arrivalTime/departureTime as null; store estimate separately!
      ordered[stopIdx] = {
        ...ordered[stopIdx],
        timingLabel:
          ordered[stopIdx].timingLabel === 'Community Suggested'
            ? 'Community Suggested'
            : 'Estimated Schedule',
        estimatedArrivalTime: formatMinutesTo24h(arrivalMin),
        estimatedDepartureTime: formatMinutesTo24h(departureMin),
        estimateConfidence: Number(Math.max(0.55, Math.min(0.92, 0.88 - gapCount * 0.04)).toFixed(2)),
        estimateMethod: 'anchor_road_distance_speed_weighted',
      };

      cursorMin = departureMin;
    }
  }

  // Stops outside first/last anchor without verified times cannot be safely interpolated
  const firstAnchorIdx = anchors[0].index;
  const lastAnchorIdx = anchors[anchors.length - 1].index;
  for (let i = 0; i < ordered.length; i++) {
    if ((i < firstAnchorIdx || i > lastAnchorIdx) && !ordered[i].arrivalTime && !ordered[i].departureTime) {
      ordered[i].timingLabel = 'Time unavailable';
      ordered[i].estimatedArrivalTime = null;
      ordered[i].estimatedDepartureTime = null;
      ordered[i].estimateConfidence = 0;
      ordered[i].estimateMethod = 'outside_verified_anchors';
    }
  }

  return ordered;
}
