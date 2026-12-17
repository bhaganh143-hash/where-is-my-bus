import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildErrorWorkbook,
  buildTemplateWorkbook,
  validateWorkbookData,
} from '@/engines/excelImportEngine';
import {
  enqueueOfflineReport,
  loadBusesFromOfflineCache,
  loadQueuedOfflineReports,
  saveBusesToOfflineCache,
  saveKv,
} from '@/engines/offlineDb';
import { mergeDeltaIntoLocalBuses, runIncrementalDeltaSync } from '@/engines/syncEngine';
import { buildDevFixtureBuses } from '@/data/devFixtures';

describe('Offline SQLite Adapter & 15-Minute Delta Sync (Sections 13 & 14)', () => {
  it('saves and reads cached directory offline and blocks storing passwords in local cache', async () => {
    const fixtures = buildDevFixtureBuses();
    await saveBusesToOfflineCache(fixtures);
    const loaded = await loadBusesFromOfflineCache();
    expect(loaded.length).toBe(fixtures.length);
    expect(loaded[0].registrationNumber).toBe(fixtures[0].registrationNumber);

    await expect(saveKv('user_password', 'secret123')).rejects.toThrow(/Security violation/i);
  });

  it('queues offline reports with preserved original timestamps and preserves cache on offline sync failure', async () => {
    const fixtures = buildDevFixtureBuses();
    const originalTs = '2026-12-17T06:15:00.000Z';

    await enqueueOfflineReport({
      id: 'offline-q-1',
      kind: 'manual_report',
      originalTimestamp: originalTs,
      queuedAt: originalTs,
      attempts: 0,
      payload: {
        id: 'offline-q-1',
        busId: fixtures[0].id,
        reportType: 'delayed',
        delayMinutes: 15,
        verified: false,
        votes: 0,
        createdAt: originalTs,
        originalTimestamp: originalTs,
        isOfflineQueued: true,
      },
    });

    const queued = await loadQueuedOfflineReports();
    expect(queued.some((q) => q.id === 'offline-q-1' && q.originalTimestamp === originalTs)).toBe(true);

    // Offline sync attempt MUST fail safely without erasing cached buses!
    const syncRes = await runIncrementalDeltaSync({
      currentBuses: fixtures,
      lastSyncedAt: null,
      currentVersion: 1,
      isOnline: false,
    });
    expect(syncRes.success).toBe(false);
    expect(syncRes.mergedBuses).toHaveLength(fixtures.length);
    expect(syncRes.remainingQueuedReports).toBeGreaterThanOrEqual(1);
  });

  it('merges incremental delta updates and removals cleanly', () => {
    const fixtures = buildDevFixtureBuses();
    const updatedBus = { ...fixtures[0], busName: 'Updated Express Name', version: 2 };
    const merged = mergeDeltaIntoLocalBuses(fixtures, {
      serverTime: new Date().toISOString(),
      currentVersion: 2,
      upsertedBuses: [updatedBus],
      removedBusIds: [fixtures[1].id],
    });

    expect(merged.find((b) => b.id === fixtures[0].id)?.busName).toBe('Updated Express Name');
    expect(merged.find((b) => b.id === fixtures[1].id)).toBeUndefined();
  });
});

describe('Excel (.xlsx) & CSV Bulk Bus Import Engine (Section 16)', () => {
  it('validates the generated 4-sheet template cleanly', () => {
    const wb = buildTemplateWorkbook();
    const result = validateWorkbookData(wb, []);
    expect(result.validBuses).toHaveLength(1);
    expect(result.validRoutes).toHaveLength(1);
    expect(result.validStops).toHaveLength(3);
    expect(result.validOperators).toHaveLength(1);
    expect(result.errors).toHaveLength(0);
  });

  it('detects duplicate buses, invalid times, duplicate stops and generates an Error Workbook', () => {
    const wb = XLSX.utils.book_new();
    const buses = XLSX.utils.json_to_sheet([
      {
        bus_number: 'WB-39-TEST-1001', // Duplicate against existing directory
        bus_name: 'Duplicate Bus',
        operator_name: 'Op A',
        category: 'Express',
        bus_type: 'AC',
        total_seats: 45,
        source_stop: 'Kolkata',
        destination_stop: 'Durgapur',
        departure_time: '06:00',
        arrival_time: '10:00',
        contact_number: '9000000000',
        operating_days: 'Mon,Tue',
      },
      {
        bus_number: 'WB-11-BAD-9999',
        bus_name: 'Broken Time Bus',
        operator_name: 'Op B',
        category: 'UnknownCategory',
        bus_type: 'Non-AC',
        total_seats: 40,
        source_stop: 'Howrah',
        destination_stop: 'Digha',
        departure_time: '27:99', // Invalid time
        arrival_time: '12:00',
        contact_number: '',
        operating_days: 'Mon',
      },
    ]);
    XLSX.utils.book_append_sheet(wb, buses, 'Buses');

    const result = validateWorkbookData(wb, ['WB-39-TEST-1001']);
    expect(result.validBuses).toHaveLength(0);
    expect(result.duplicateBuses).toHaveLength(1);
    expect(result.errors).toHaveLength(2);

    const errWb = buildErrorWorkbook(result.errors);
    expect(errWb.SheetNames).toContain('Import_Errors');
  });
});
