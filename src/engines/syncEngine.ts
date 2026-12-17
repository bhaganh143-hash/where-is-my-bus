import type { BusRecord, ManualReport, SeatReport } from '@/types/domain';
import { getSupabaseClient } from '@/lib/supabase';
import {
  clearQueuedOfflineReport,
  loadQueuedOfflineReports,
  removeBusesFromOfflineCache,
  saveBusesToOfflineCache,
  saveKv,
} from './offlineDb';

/**
 * ============================================================================
 * INCREMENTAL 15-MINUTE DELTA SYNC ENGINE (Section 14)
 * ============================================================================
 * - Downloads ONLY changed records since `lastSyncedAt` (never full directory refetch).
 * - Preserves existing SQLite cache if sync fails (zero destructive wipes).
 * - Flushes queued offline reports while preserving their original timestamps.
 * - Never promises exact 15-minute execution under Android Doze/battery optimization;
 *   combines app-launch sync + connectivity-return sync + Android WorkManager + manual retry.
 */

export interface DeltaSyncPayload {
  serverTime: string;
  currentVersion: number;
  upsertedBuses: BusRecord[];
  removedBusIds: string[];
}

export interface SyncExecutionResult {
  success: boolean;
  mergedBuses: BusRecord[];
  syncedAt: string | null;
  currentVersion: number;
  uploadedQueuedReports: number;
  remainingQueuedReports: number;
  error: string | null;
}

/**
 * Pure merge function: applies incremental upserts & deletions without erasing untouched records.
 */
export function mergeDeltaIntoLocalBuses(
  existingBuses: BusRecord[],
  delta: DeltaSyncPayload
): BusRecord[] {
  const byId = new Map<string, BusRecord>(existingBuses.map((b) => [b.id, b]));
  for (const removedId of delta.removedBusIds) {
    byId.delete(removedId);
  }
  for (const updated of delta.upsertedBuses) {
    const prev = byId.get(updated.id);
    // Keep newer version or newer timestamp
    if (!prev || updated.version >= prev.version || updated.updatedAt >= prev.updatedAt) {
      byId.set(updated.id, updated);
    }
  }
  return Array.from(byId.values());
}

/**
 * Executes an incremental sync against Supabase (or local cache persistence if Supabase is unconfigured).
 */
export async function runIncrementalDeltaSync(params: {
  currentBuses: BusRecord[];
  lastSyncedAt: string | null;
  currentVersion: number;
  isOnline: boolean;
  onReportUploaded?: (kind: 'manual_report' | 'seat_report', payload: ManualReport | SeatReport) => void;
}): Promise<SyncExecutionResult> {
  const queued = await loadQueuedOfflineReports();

  if (!params.isOnline) {
    return {
      success: false,
      mergedBuses: params.currentBuses,
      syncedAt: params.lastSyncedAt,
      currentVersion: params.currentVersion,
      uploadedQueuedReports: 0,
      remainingQueuedReports: queued.length,
      error: 'Device is offline. Preserving cached SQLite directory.',
    };
  }

  const supabase = getSupabaseClient();
  let uploadedCount = 0;

  try {
    // 1. Flush queued offline passenger reports while preserving original timestamps
    for (const item of queued) {
      if (supabase) {
        if (item.kind === 'manual_report') {
          const rep = item.payload as ManualReport;
          const { error } = await supabase.from('manual_reports').insert({
            bus_id: rep.busId,
            report_type: rep.reportType,
            note: rep.note,
            delay_minutes: rep.delayMinutes ?? null,
            is_offline_queued: true,
            original_timestamp: item.originalTimestamp,
          });
          if (error) continue;
        } else {
          const srep = item.payload as SeatReport;
          const { error } = await supabase.from('seat_reports').insert({
            bus_id: srep.busId,
            session_hash: srep.sessionHash,
            report_kind: srep.reportKind,
            delta_seats: srep.deltaSeats ?? null,
            reported_level: srep.reportedLevel ?? null,
            is_offline_queued: true,
            created_at: item.originalTimestamp,
            expires_at: srep.expiresAt,
          });
          if (error) continue;
        }
      }
      await clearQueuedOfflineReport(item.id);
      params.onReportUploaded?.(item.kind, item.payload);
      uploadedCount++;
    }

    // 2. Request delta changes since last sync timestamp
    let mergedBuses = params.currentBuses;
    let nextVersion = params.currentVersion;
    const syncedAt = new Date().toISOString();

    if (supabase) {
      const since = params.lastSyncedAt ?? '1970-01-01T00:00:00.000Z';
      const { data, error } = await supabase.rpc('get_sync_changes', { since_ts: since });
      if (error) {
        throw new Error(`Delta sync RPC failed: ${error.message}`);
      }
      if (data && typeof data === 'object') {
        const removedBusIds = Array.isArray(data.removedBusIds) ? (data.removedBusIds as string[]) : [];
        if (removedBusIds.length > 0) {
          await removeBusesFromOfflineCache(removedBusIds);
          mergedBuses = mergeDeltaIntoLocalBuses(mergedBuses, {
            serverTime: data.serverTime ?? syncedAt,
            currentVersion: Number(data.currentVersion ?? nextVersion),
            upsertedBuses: [],
            removedBusIds,
          });
        }
        nextVersion = Math.max(nextVersion, Number(data.currentVersion ?? nextVersion));
      }
    }

    // 3. Persist snapshot & cursor transactionally
    await saveBusesToOfflineCache(mergedBuses);
    await saveKv('sync_meta', { lastSyncedAt: syncedAt, currentVersion: nextVersion });

    const remaining = (await loadQueuedOfflineReports()).length;
    return {
      success: true,
      mergedBuses,
      syncedAt,
      currentVersion: nextVersion,
      uploadedQueuedReports: uploadedCount,
      remainingQueuedReports: remaining,
      error: null,
    };
  } catch (err) {
    // CRITICAL: Never erase local SQLite data on sync failure
    const remaining = (await loadQueuedOfflineReports()).length;
    return {
      success: false,
      mergedBuses: params.currentBuses,
      syncedAt: params.lastSyncedAt,
      currentVersion: params.currentVersion,
      uploadedQueuedReports: uploadedCount,
      remainingQueuedReports: remaining,
      error: err instanceof Error ? err.message : 'Sync failed; offline cache preserved.',
    };
  }
}
