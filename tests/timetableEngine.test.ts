import { describe, expect, it } from 'vitest';
import { calculateMissingStopTimings, parseTimeToMinutes } from '@/engines/timetableEngine';
import type { ScheduleStopTime } from '@/types/domain';

function makeStop(partial: Partial<ScheduleStopTime> & { stopOrder: number; stopName: string }): ScheduleStopTime {
  return {
    id: `tm-${partial.stopOrder}`,
    scheduleId: 'sch-1',
    routeStopId: `st-${partial.stopOrder}`,
    stopOrder: partial.stopOrder,
    stopName: partial.stopName,
    arrivalTime: partial.arrivalTime ?? null,
    departureTime: partial.departureTime ?? null,
    timingLabel: partial.timingLabel ?? (partial.isVerified ? 'Verified Schedule' : 'Estimated Schedule'),
    isVerified: partial.isVerified ?? false,
    distanceFromPrevKm: partial.distanceFromPrevKm ?? 0,
    latitude: partial.latitude ?? 22.56,
    longitude: partial.longitude ?? 88.35,
  };
}

describe('Automatic Stop Timing Calculator (Section 7)', () => {
  it('allocates missing stop times proportionally by distance (NOT equal split) and preserves verified anchors', () => {
    // Stop A (06:00) --10km--> Stop B (missing) --50km--> Stop C (07:30)
    const stops: ScheduleStopTime[] = [
      makeStop({ stopOrder: 1, stopName: 'Stop A', arrivalTime: '06:00', departureTime: '06:00', isVerified: true, distanceFromPrevKm: 0 }),
      makeStop({ stopOrder: 2, stopName: 'Stop B', arrivalTime: null, departureTime: null, isVerified: false, distanceFromPrevKm: 10 }),
      makeStop({ stopOrder: 3, stopName: 'Stop C', arrivalTime: '07:30', departureTime: '07:30', isVerified: true, distanceFromPrevKm: 50 }),
    ];

    const result = calculateMissingStopTimings(stops, { dwellMinutesPerStop: 2 });

    // Verified anchor values MUST remain untouched
    expect(result[0].arrivalTime).toBe('06:00');
    expect(result[2].arrivalTime).toBe('07:30');

    // Original null values on missing stop are preserved; estimate stored separately
    expect(result[1].arrivalTime).toBeNull();
    expect(result[1].estimatedArrivalTime).not.toBeNull();
    expect(result[1].timingLabel).toBe('Estimated Schedule');

    const estMin = parseTimeToMinutes(result[1].estimatedArrivalTime)!;
    // Equal split would put Stop B at 06:45 (405 min). Distance-weighted (10km vs 50km) MUST be much earlier (< 06:30 / 390 min)
    expect(estMin).toBeGreaterThan(parseTimeToMinutes('06:00')!);
    expect(estMin).toBeLessThan(parseTimeToMinutes('06:30')!);
  });

  it('maintains strict chronological order across multi-anchor routes including overnight journeys', () => {
    const stops: ScheduleStopTime[] = [
      makeStop({ stopOrder: 1, stopName: 'Kolkata', arrivalTime: '22:00', departureTime: '22:00', isVerified: true, distanceFromPrevKm: 0 }),
      makeStop({ stopOrder: 2, stopName: 'Krishnanagar', distanceFromPrevKm: 110 }),
      makeStop({ stopOrder: 3, stopName: 'Malda', arrivalTime: '04:00', departureTime: '04:15', isVerified: true, distanceFromPrevKm: 210 }),
      makeStop({ stopOrder: 4, stopName: 'Raiganj', distanceFromPrevKm: 75 }),
      makeStop({ stopOrder: 5, stopName: 'Siliguri', arrivalTime: '09:15', departureTime: '09:15', isVerified: true, distanceFromPrevKm: 165 }),
    ];

    const result = calculateMissingStopTimings(stops);
    expect(result[1].estimatedArrivalTime).not.toBeNull();
    expect(result[3].estimatedArrivalTime).not.toBeNull();
    // Stop 4 (Raiganj) must fall strictly between 04:15 and 09:15
    const raiganjMin = parseTimeToMinutes(result[3].estimatedArrivalTime)!;
    expect(raiganjMin).toBeGreaterThan(parseTimeToMinutes('04:15')!);
    expect(raiganjMin).toBeLessThan(parseTimeToMinutes('09:15')!);
  });

  it('marks missing stops as "Time unavailable" when insufficient route distance or anchors exist', () => {
    const stops: ScheduleStopTime[] = [
      makeStop({ stopOrder: 1, stopName: 'Start', arrivalTime: '06:00', departureTime: '06:00', isVerified: true, latitude: 0, longitude: 0, distanceFromPrevKm: 0 }),
      makeStop({ stopOrder: 2, stopName: 'Unknown Mid', latitude: 0, longitude: 0, distanceFromPrevKm: 0 }),
      makeStop({ stopOrder: 3, stopName: 'End', arrivalTime: '08:00', departureTime: '08:00', isVerified: true, latitude: 0, longitude: 0, distanceFromPrevKm: 0 }),
    ];

    const result = calculateMissingStopTimings(stops);
    expect(result[1].timingLabel).toBe('Time unavailable');
    expect(result[1].estimatedArrivalTime).toBeNull();
  });
});
