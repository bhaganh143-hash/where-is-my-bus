import type { OccupancyEstimate, OccupancyLevel, SeatCapacityConfig, SeatReport } from '@/types/domain';

/**
 * ============================================================================
 * ADVANCED SEAT AVAILABILITY & OCCUPANCY ESTIMATION ENGINE (Section 8)
 * ============================================================================
 * Integrity Rules:
 * - Never pretend to know exact bookings when no booking system exists.
 * - Prevent duplicate reports from the same passenger session within the window.
 * - Expire stale reports automatically.
 * - Support verified operator overrides.
 * - Display "Seat availability unknown" whenever reliable evidence is absent.
 * - Always include lastUpdatedAt, source, confidence, and non-guarantee disclaimer.
 */

const DUPLICATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes per passenger session
const DISCLAIMER_CROWD =
  'Probable occupancy estimated from passenger reports — seat availability is NOT guaranteed.';
const DISCLAIMER_OPERATOR =
  'Updated by verified operator/conductor — live boarding may still change seat count.';
const DISCLAIMER_UNKNOWN =
  'No recent verified occupancy reports available for this trip.';

const LEVEL_TO_OCCUPIED_RATIO: Record<Exclude<OccupancyLevel, 'OCCUPANCY_UNKNOWN'>, number> = {
  SEATS_LIKELY_AVAILABLE: 0.35,
  LIMITED_AVAILABILITY: 0.72,
  NEARLY_FULL: 0.9,
  CROWDED: 1.08,
};

function classifyOccupancyRatio(occupiedRatio: number): OccupancyLevel {
  if (occupiedRatio <= 0.55) return 'SEATS_LIKELY_AVAILABLE';
  if (occupiedRatio <= 0.82) return 'LIMITED_AVAILABILITY';
  if (occupiedRatio <= 0.98) return 'NEARLY_FULL';
  return 'CROWDED';
}

export function deduplicateSeatReports(reports: SeatReport[], nowMs: number): SeatReport[] {
  // Filter expired reports first
  const active = reports
    .filter((r) => new Date(r.expiresAt).getTime() > nowMs)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const seenBySessionAndKind = new Map<string, number>();
  const kept: SeatReport[] = [];

  for (const report of active) {
    // Operator overrides are always kept (most recent wins)
    if (report.reportKind === 'operator_override') {
      kept.push(report);
      continue;
    }

    const key = `${report.sessionHash}:${report.reportKind}:${report.stopId ?? 'any'}`;
    const reportTime = new Date(report.createdAt).getTime();
    const prevTime = seenBySessionAndKind.get(key);
    if (prevTime !== undefined && Math.abs(prevTime - reportTime) < DUPLICATE_WINDOW_MS) {
      continue; // Duplicate report suppressed
    }
    seenBySessionAndKind.set(key, reportTime);
    kept.push(report);
  }

  return kept;
}

export function estimateSeatOccupancy(
  capacity: SeatCapacityConfig,
  rawReports: SeatReport[],
  now: Date = new Date()
): OccupancyEstimate {
  const nowMs = now.getTime();
  const validReports = deduplicateSeatReports(rawReports, nowMs);

  if (validReports.length === 0) {
    return {
      busId: capacity.busId,
      level: 'OCCUPANCY_UNKNOWN',
      estimatedRemainingMin: null,
      estimatedRemainingMax: null,
      totalSeats: capacity.totalSeats,
      confidence: 0,
      source: 'unavailable',
      reportCount: 0,
      lastUpdatedAt: null,
      disclaimer: DISCLAIMER_UNKNOWN,
    };
  }

  const totalSeats = capacity.totalSeats ?? capacity.seatingCapacity;
  const newestReport = validReports[0];

  // 1. Operator override takes top precedence when verified
  const operatorOverride = validReports.find(
    (r) => r.reportKind === 'operator_override' && r.verified
  );
  if (operatorOverride) {
    const remaining = operatorOverride.exactRemainingOverride ?? null;
    let level: OccupancyLevel = operatorOverride.reportedLevel ?? 'OCCUPANCY_UNKNOWN';
    if (remaining !== null && totalSeats && totalSeats > 0) {
      const occupiedRatio = (totalSeats - remaining) / totalSeats;
      level = classifyOccupancyRatio(occupiedRatio);
    }
    return {
      busId: capacity.busId,
      tripId: operatorOverride.tripId,
      level,
      estimatedRemainingMin: remaining !== null ? Math.max(0, remaining - 2) : null,
      estimatedRemainingMax: remaining !== null ? Math.min(totalSeats ?? remaining + 2, remaining + 2) : null,
      totalSeats,
      confidence: 0.9,
      source: 'operator_verified',
      reportCount: validReports.length,
      lastUpdatedAt: operatorOverride.createdAt,
      disclaimer: DISCLAIMER_OPERATOR,
    };
  }

  // 2. Crowd reports: combine occupancy feedback + boarding/deboarding deltas
  const feedbackReports = validReports.filter(
    (r) => r.reportKind === 'occupancy_feedback' && r.reportedLevel && r.reportedLevel !== 'OCCUPANCY_UNKNOWN'
  );
  const deltaReports = validReports.filter(
    (r) => (r.reportKind === 'boarding' || r.reportKind === 'deboarding') && typeof r.deltaSeats === 'number'
  );

  // Freshness-weighted ratio from qualitative occupancy feedback
  let weightedRatioSum = 0;
  let weightTotal = 0;
  for (const rep of feedbackReports) {
    const ageMin = Math.max(0.5, (nowMs - new Date(rep.createdAt).getTime()) / 60000);
    const freshness = Math.exp(-ageMin / 25);
    const verifyBonus = rep.verified ? 1.4 : 1.0;
    const w = freshness * verifyBonus;
    const ratio = LEVEL_TO_OCCUPIED_RATIO[rep.reportedLevel as Exclude<OccupancyLevel, 'OCCUPANCY_UNKNOWN'>];
    weightedRatioSum += ratio * w;
    weightTotal += w;
  }

  // Net boarding/deboarding seat delta
  const netDeltaSeats = deltaReports.reduce((acc, rep) => {
    const sign = rep.reportKind === 'boarding' ? 1 : -1;
    const mag = Math.abs(rep.deltaSeats ?? 0);
    return acc + sign * mag;
  }, 0);

  let estimatedOccupiedRatio: number | null = null;
  if (weightTotal > 0) {
    estimatedOccupiedRatio = weightedRatioSum / weightTotal;
    if (totalSeats && totalSeats > 0 && netDeltaSeats !== 0) {
      estimatedOccupiedRatio = Math.max(0, Math.min(1.25, estimatedOccupiedRatio + netDeltaSeats / totalSeats));
    }
  } else if (totalSeats && totalSeats > 0 && deltaReports.length > 0) {
    // Only boarding/deboarding reports exist without baseline — start from conservative neutral baseline (0.4)
    const estimatedOccupied = Math.max(0, Math.round(totalSeats * 0.4) + netDeltaSeats);
    estimatedOccupiedRatio = estimatedOccupied / totalSeats;
  }

  if (estimatedOccupiedRatio === null) {
    return {
      busId: capacity.busId,
      level: 'OCCUPANCY_UNKNOWN',
      estimatedRemainingMin: null,
      estimatedRemainingMax: null,
      totalSeats,
      confidence: 0,
      source: 'unavailable',
      reportCount: validReports.length,
      lastUpdatedAt: newestReport.createdAt,
      disclaimer: DISCLAIMER_UNKNOWN,
    };
  }

  const level = classifyOccupancyRatio(estimatedOccupiedRatio);
  const uniqueSessions = new Set(validReports.map((r) => r.sessionHash)).size;
  const newestAgeMin = Math.max(0, (nowMs - new Date(newestReport.createdAt).getTime()) / 60000);
  const freshnessScore = Math.max(0.2, Math.exp(-newestAgeMin / 35));
  const confidence = Number(
    Math.min(0.85, (0.3 + Math.min(uniqueSessions, 5) * 0.11) * freshnessScore).toFixed(2)
  );

  // Only show approximate numeric seat range if capacity is known AND confidence >= 0.45
  let estimatedRemainingMin: number | null = null;
  let estimatedRemainingMax: number | null = null;
  if (totalSeats && totalSeats > 0 && confidence >= 0.45) {
    const centerRemaining = Math.max(0, Math.round(totalSeats * (1 - estimatedOccupiedRatio)));
    const spread = Math.max(2, Math.round(totalSeats * (0.14 - confidence * 0.08)));
    estimatedRemainingMin = Math.max(0, centerRemaining - spread);
    estimatedRemainingMax = Math.min(totalSeats, centerRemaining + spread);
  }

  return {
    busId: capacity.busId,
    tripId: newestReport.tripId,
    level,
    estimatedRemainingMin,
    estimatedRemainingMax,
    totalSeats,
    confidence,
    source: 'crowd_reports',
    reportCount: validReports.length,
    lastUpdatedAt: newestReport.createdAt,
    disclaimer: DISCLAIMER_CROWD,
  };
}
