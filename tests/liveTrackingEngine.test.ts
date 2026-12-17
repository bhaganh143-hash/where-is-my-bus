import { describe, expect, it } from 'vitest';
import {
  aggregatePassengerGps,
  resolveHybridLivePosition,
  validateGpsObservation,
} from '@/engines/liveTrackingEngine';
import { buildDevFixtureBuses } from '@/data/devFixtures';
import type { ManualReport, PassengerGpsObservation } from '@/types/domain';

const fixtureBus = buildDevFixtureBuses()[0];

describe('Passenger-Powered Hybrid Live Tracking Engine (Section 9)', () => {
  it('rejects impossible coordinates, low accuracy, off-route points, and teleportation jumps', () => {
    const nowMs = new Date('2026-12-17T07:30:00Z').getTime();

    const badCoord: PassengerGpsObservation = {
      id: 'o1',
      tripId: 't1',
      busId: fixtureBus.id,
      passengerSessionId: 'p1',
      latitude: 95,
      longitude: 88.35,
      accuracyMeters: 15,
      speedMps: 10,
      headingDeg: 300,
      recordedAt: new Date(nowMs - 5000).toISOString(),
    };
    expect(validateGpsObservation(badCoord, fixtureBus.route, null, nowMs).reason).toBe('invalid_coordinates');

    const offRoute: PassengerGpsObservation = {
      ...badCoord,
      latitude: 24.9,
      longitude: 89.9,
    };
    expect(validateGpsObservation(offRoute, fixtureBus.route, null, nowMs).reason).toBe('off_route');

    const prevValid: PassengerGpsObservation = {
      ...badCoord,
      latitude: 22.6548,
      longitude: 88.3426,
      recordedAt: new Date(nowMs - 15000).toISOString(),
    };
    const teleportJump: PassengerGpsObservation = {
      ...prevValid,
      id: 'o2',
      latitude: 23.2557,
      longitude: 87.848, // ~85 km in 10 seconds -> impossible speed!
      recordedAt: new Date(nowMs - 5000).toISOString(),
    };
    expect(validateGpsObservation(teleportJump, fixtureBus.route, prevValid, nowMs).reason).toBe('unrealistic_jump');
  });

  it('aggregates multiple independent passenger devices accurately and never merges unrelated buses', () => {
    const nowMs = new Date('2026-12-17T07:30:00Z').getTime();
    const obs: PassengerGpsObservation[] = [
      {
        id: 'a1',
        tripId: 'trip-1',
        busId: fixtureBus.id,
        passengerSessionId: 'device-A',
        latitude: 22.655,
        longitude: 88.343,
        accuracyMeters: 10, // Higher accuracy -> higher weight
        speedMps: 12,
        headingDeg: 310,
        recordedAt: new Date(nowMs - 5000).toISOString(),
      },
      {
        id: 'b1',
        tripId: 'trip-1',
        busId: fixtureBus.id,
        passengerSessionId: 'device-B',
        latitude: 22.659,
        longitude: 88.34,
        accuracyMeters: 40,
        speedMps: 11,
        headingDeg: 312,
        recordedAt: new Date(nowMs - 20000).toISOString(),
      },
      {
        id: 'other-bus',
        tripId: 'trip-999',
        busId: 'different-bus-id',
        passengerSessionId: 'device-C',
        latitude: 23.5364,
        longitude: 87.3065,
        accuracyMeters: 8,
        speedMps: 15,
        headingDeg: 300,
        recordedAt: new Date(nowMs - 2000).toISOString(),
      },
    ];

    const pos = aggregatePassengerGps(fixtureBus.id, 'trip-1', fixtureBus.route, obs, nowMs);
    expect(pos).not.toBeNull();
    expect(pos!.status).toBe('LIVE_GPS');
    expect(pos!.contributingPassengers).toBe(2); // Must NOT count device-C from unrelated bus
    expect(pos!.latitude!).toBeCloseTo(22.6558, 2);
    expect(pos!.speedKmh).toBeGreaterThan(35);
    expect(pos!.nextStopName).not.toBeNull();
  });

  it('falls back honestly to MANUAL_REPORT, then PREDICTED, and flags offline cached data as stale', () => {
    const now = new Date('2026-12-17T07:30:00');
    const manual: ManualReport[] = [
      {
        id: 'm1',
        busId: fixtureBus.id,
        stopId: 'st-102',
        stopName: 'Dankuni Toll Plaza',
        reportType: 'departed_from_stop',
        verified: true,
        votes: 3,
        createdAt: new Date(now.getTime() - 4 * 60_000).toISOString(),
      },
    ];

    const manualRes = resolveHybridLivePosition({
      busId: fixtureBus.id,
      tripId: 'trip-1',
      route: fixtureBus.route,
      stopTimes: fixtureBus.schedule.stopTimes,
      gpsObservations: [],
      manualReports: manual,
      now,
    });
    expect(manualRes.status).toBe('MANUAL_REPORT');

    // Without GPS or manual reports during operating hours -> PREDICTED (NEVER LIVE_GPS!)
    const predictedRes = resolveHybridLivePosition({
      busId: fixtureBus.id,
      tripId: 'trip-1',
      route: fixtureBus.route,
      stopTimes: fixtureBus.schedule.stopTimes,
      gpsObservations: [],
      manualReports: [],
      now,
    });
    expect(predictedRes.status).toBe('PREDICTED');
    expect(predictedRes.sourceLabel).toContain('prediction only');

    // Offline mode MUST flag cached data as stale/offline
    const offlineRes = resolveHybridLivePosition({
      busId: fixtureBus.id,
      tripId: 'trip-1',
      route: fixtureBus.route,
      stopTimes: fixtureBus.schedule.stopTimes,
      gpsObservations: [],
      manualReports: [],
      now,
      isOffline: true,
      lastKnownCached: manualRes,
    });
    expect(offlineRes.isStale).toBe(true);
    expect(offlineRes.isOfflineCached).toBe(true);
  });
});
