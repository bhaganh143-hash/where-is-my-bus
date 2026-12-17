import { describe, expect, it } from 'vitest';
import { deduplicateSeatReports, estimateSeatOccupancy } from '@/engines/seatOccupancyEngine';
import type { SeatCapacityConfig, SeatReport } from '@/types/domain';

const baseCapacity: SeatCapacityConfig = {
  busId: 'bus-1',
  totalSeats: 40,
  seatingCapacity: 40,
  standingCapacity: 0,
  verifiedByOperator: true,
  updatedAt: '2026-12-17T06:00:00Z',
};

describe('Seat Availability & Occupancy Estimation Engine (Section 8)', () => {
  it('returns OCCUPANCY_UNKNOWN when no active reports exist', () => {
    const now = new Date('2026-12-17T08:00:00Z');
    const expiredReport: SeatReport = {
      id: 'r-old',
      busId: 'bus-1',
      tripId: 't-1',
      sessionHash: 's-1',
      reportKind: 'occupancy_feedback',
      reportedLevel: 'SEATS_LIKELY_AVAILABLE',
      verified: false,
      createdAt: '2026-12-17T06:00:00Z',
      expiresAt: '2026-12-17T06:45:00Z',
    };

    const est = estimateSeatOccupancy(baseCapacity, [expiredReport], now);
    expect(est.level).toBe('OCCUPANCY_UNKNOWN');
    expect(est.estimatedRemainingMin).toBeNull();
    expect(est.source).toBe('unavailable');
  });

  it('prevents duplicate reports from the same passenger session within 10 minutes', () => {
    const now = new Date('2026-12-17T08:05:00Z');
    const reports: SeatReport[] = [
      {
        id: 'r-1',
        busId: 'bus-1',
        tripId: 't-1',
        sessionHash: 'same-passenger',
        reportKind: 'occupancy_feedback',
        reportedLevel: 'CROWDED',
        verified: false,
        createdAt: '2026-12-17T08:01:00Z',
        expiresAt: '2026-12-17T08:46:00Z',
      },
      {
        id: 'r-2',
        busId: 'bus-1',
        tripId: 't-1',
        sessionHash: 'same-passenger',
        reportKind: 'occupancy_feedback',
        reportedLevel: 'CROWDED',
        verified: false,
        createdAt: '2026-12-17T08:04:00Z',
        expiresAt: '2026-12-17T08:49:00Z',
      },
    ];

    const deduped = deduplicateSeatReports(reports, now.getTime());
    expect(deduped).toHaveLength(1);
  });

  it('computes crowd occupancy with boarding/deboarding deltas and non-guarantee disclaimer', () => {
    const now = new Date('2026-12-17T08:10:00Z');
    const reports: SeatReport[] = [
      {
        id: 'r-a',
        busId: 'bus-1',
        tripId: 't-1',
        sessionHash: 'pax-1',
        reportKind: 'occupancy_feedback',
        reportedLevel: 'SEATS_LIKELY_AVAILABLE',
        verified: false,
        createdAt: '2026-12-17T08:05:00Z',
        expiresAt: '2026-12-17T08:50:00Z',
      },
      {
        id: 'r-b',
        busId: 'bus-1',
        tripId: 't-1',
        sessionHash: 'pax-2',
        reportKind: 'occupancy_feedback',
        reportedLevel: 'SEATS_LIKELY_AVAILABLE',
        verified: false,
        createdAt: '2026-12-17T08:08:00Z',
        expiresAt: '2026-12-17T08:53:00Z',
      },
      {
        id: 'r-c',
        busId: 'bus-1',
        tripId: 't-1',
        sessionHash: 'pax-3',
        reportKind: 'boarding',
        deltaSeats: 16,
        verified: false,
        createdAt: '2026-12-17T08:09:00Z',
        expiresAt: '2026-12-17T08:54:00Z',
      },
    ];

    const est = estimateSeatOccupancy(baseCapacity, reports, now);
    expect(est.level).toBe('LIMITED_AVAILABILITY');
    expect(est.confidence).toBeGreaterThan(0.45);
    expect(est.estimatedRemainingMin).not.toBeNull();
    expect(est.disclaimer).toContain('NOT guaranteed');
  });

  it('gives verified operator override top precedence', () => {
    const now = new Date('2026-12-17T08:10:00Z');
    const reports: SeatReport[] = [
      {
        id: 'r-op',
        busId: 'bus-1',
        tripId: 't-1',
        sessionHash: 'conductor-1',
        reportKind: 'operator_override',
        exactRemainingOverride: 5,
        verified: true,
        createdAt: '2026-12-17T08:09:00Z',
        expiresAt: '2026-12-17T08:54:00Z',
      },
    ];

    const est = estimateSeatOccupancy(baseCapacity, reports, now);
    expect(est.source).toBe('operator_verified');
    expect(est.level).toBe('NEARLY_FULL');
    expect(est.confidence).toBe(0.9);
  });
});
