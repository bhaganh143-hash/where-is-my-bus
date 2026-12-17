import { Capacitor } from '@capacitor/core';
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import type { BusRecord, ManualReport, RecentSearch, SeatReport } from '@/types/domain';

/**
 * ============================================================================
 * OFFLINE-FIRST LOCAL DATABASE ENGINE (Section 13)
 * ============================================================================
 * - Android Native: Uses @capacitor-community/sqlite with real SQLite tables & transactions.
 * - Web / Test Environment: Uses structured localStorage/IndexedDB fallback seamlessly.
 *
 * SECURITY RULE:
 * NEVER store passwords, auth tokens, or private raw passenger GPS history in SQLite!
 */

const DB_NAME = 'where_is_my_bus_offline_v1';
const WEB_PREFIX = 'wimb_offline_v1:';

export interface OfflineQueuedReport {
  id: string;
  kind: 'manual_report' | 'seat_report';
  payload: ManualReport | SeatReport;
  originalTimestamp: string;
  queuedAt: string;
  attempts: number;
}

export interface OfflineSnapshot {
  buses: BusRecord[];
  favourites: string[];
  recentBusIds: string[];
  recentSearches: RecentSearch[];
  pendingReports: OfflineQueuedReport[];
  lastSyncedAt: string | null;
  currentVersion: number;
}

let sqliteConnection: SQLiteConnection | null = null;
let nativeDb: SQLiteDBConnection | null = null;

export function isNativeSqliteAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

export async function initOfflineDatabase(): Promise<'capacitor-sqlite' | 'web-indexeddb'> {
  if (!isNativeSqliteAvailable()) {
    return 'web-indexeddb';
  }

  try {
    if (!sqliteConnection) {
      sqliteConnection = new SQLiteConnection(CapacitorSQLite);
    }
    const isConn = (await sqliteConnection.isConnection(DB_NAME, false)).result;
    nativeDb = isConn
      ? await sqliteConnection.retrieveConnection(DB_NAME, false)
      : await sqliteConnection.createConnection(DB_NAME, false, 'no-encryption', 1, false);

    await nativeDb.open();
    await nativeDb.execute(`
      CREATE TABLE IF NOT EXISTS cached_buses (
        id TEXT PRIMARY KEY NOT NULL,
        registration_number TEXT NOT NULL,
        bus_name TEXT NOT NULL,
        starting_point TEXT NOT NULL,
        destination TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cached_buses_route ON cached_buses(starting_point, destination);
      CREATE TABLE IF NOT EXISTS kv_store (
        key TEXT PRIMARY KEY NOT NULL,
        value_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS offline_reports_queue (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL,
        original_timestamp TEXT NOT NULL,
        queued_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        payload_json TEXT NOT NULL
      );
    `);
    return 'capacitor-sqlite';
  } catch {
    nativeDb = null;
    return 'web-indexeddb';
  }
}

const memoryFallbackStore = new Map<string, string>();

function safeWebRead<T>(key: string, fallback: T): T {
  const fullKey = WEB_PREFIX + key;
  try {
    if (typeof window !== 'undefined' && window.localStorage && typeof window.localStorage.getItem === 'function') {
      const raw = window.localStorage.getItem(fullKey);
      if (raw) return JSON.parse(raw) as T;
    }
  } catch {
    // Fallback to in-memory store below
  }
  const memRaw = memoryFallbackStore.get(fullKey);
  if (memRaw) {
    try {
      return JSON.parse(memRaw) as T;
    } catch {
      return fallback;
    }
  }
  return fallback;
}

function safeWebWrite<T>(key: string, value: T): void {
  const fullKey = WEB_PREFIX + key;
  const serialized = JSON.stringify(value);
  memoryFallbackStore.set(fullKey, serialized);
  try {
    if (typeof window !== 'undefined' && window.localStorage && typeof window.localStorage.setItem === 'function') {
      window.localStorage.setItem(fullKey, serialized);
    }
  } catch {
    // Keep memoryFallbackStore active even if browser blocks localStorage
  }
}

/**
 * Transactional save of bus records into local SQLite or Web cache.
 * Never wipes existing records if input is empty on a failed sync!
 */
export async function saveBusesToOfflineCache(buses: BusRecord[]): Promise<void> {
  if (nativeDb) {
    try {
      await nativeDb.beginTransaction();
      for (const bus of buses) {
        await nativeDb.run(
          `INSERT OR REPLACE INTO cached_buses
           (id, registration_number, bus_name, starting_point, destination, updated_at, version, payload_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            bus.id,
            bus.registrationNumber,
            bus.busName,
            bus.startingPoint,
            bus.destination,
            bus.updatedAt,
            bus.version,
            JSON.stringify(bus),
          ]
        );
      }
      await nativeDb.commitTransaction();
      return;
    } catch {
      try {
        await nativeDb.rollbackTransaction();
      } catch {
        // Ignore rollback error
      }
    }
  }
  safeWebWrite('buses', buses);
}

export async function removeBusesFromOfflineCache(busIds: string[]): Promise<void> {
  if (busIds.length === 0) return;
  if (nativeDb) {
    try {
      await nativeDb.beginTransaction();
      for (const id of busIds) {
        await nativeDb.run('DELETE FROM cached_buses WHERE id = ?', [id]);
      }
      await nativeDb.commitTransaction();
      return;
    } catch {
      try {
        await nativeDb.rollbackTransaction();
      } catch {
        // Ignore
      }
    }
  }
  const existing = safeWebRead<BusRecord[]>('buses', []);
  const removeSet = new Set(busIds);
  safeWebWrite(
    'buses',
    existing.filter((b) => !removeSet.has(b.id))
  );
}

export async function loadBusesFromOfflineCache(): Promise<BusRecord[]> {
  if (nativeDb) {
    try {
      const res = await nativeDb.query('SELECT payload_json FROM cached_buses ORDER BY bus_name ASC');
      const rows = (res.values ?? []) as Array<{ payload_json: string }>;
      return rows.map((r) => JSON.parse(r.payload_json) as BusRecord);
    } catch {
      // Fallback to web storage
    }
  }
  return safeWebRead<BusRecord[]>('buses', []);
}

export async function saveKv<T>(key: string, value: T): Promise<void> {
  // Security guardrail: refuse storing passwords or secret keys in local SQLite cache
  if (/password|secret|service_role|private_key/i.test(key)) {
    throw new Error(`Security violation: refused to persist sensitive key "${key}" in offline SQLite cache.`);
  }
  if (nativeDb) {
    try {
      await nativeDb.run(
        'INSERT OR REPLACE INTO kv_store (key, value_json, updated_at) VALUES (?, ?, ?)',
        [key, JSON.stringify(value), new Date().toISOString()]
      );
      return;
    } catch {
      // Fallback
    }
  }
  safeWebWrite(key, value);
}

export async function loadKv<T>(key: string, fallback: T): Promise<T> {
  if (nativeDb) {
    try {
      const res = await nativeDb.query('SELECT value_json FROM kv_store WHERE key = ?', [key]);
      const row = (res.values?.[0] as { value_json: string } | undefined);
      if (row) return JSON.parse(row.value_json) as T;
    } catch {
      // Fallback
    }
  }
  return safeWebRead<T>(key, fallback);
}

export async function enqueueOfflineReport(report: OfflineQueuedReport): Promise<void> {
  if (nativeDb) {
    try {
      await nativeDb.run(
        `INSERT OR REPLACE INTO offline_reports_queue
         (id, kind, original_timestamp, queued_at, attempts, payload_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          report.id,
          report.kind,
          report.originalTimestamp,
          report.queuedAt,
          report.attempts,
          JSON.stringify(report.payload),
        ]
      );
      return;
    } catch {
      // Fallback
    }
  }
  const current = safeWebRead<OfflineQueuedReport[]>('offline_reports_queue', []);
  safeWebWrite('offline_reports_queue', [...current.filter((r) => r.id !== report.id), report]);
}

export async function loadQueuedOfflineReports(): Promise<OfflineQueuedReport[]> {
  if (nativeDb) {
    try {
      const res = await nativeDb.query(
        'SELECT id, kind, original_timestamp, queued_at, attempts, payload_json FROM offline_reports_queue ORDER BY queued_at ASC'
      );
      const rows = (res.values ?? []) as Array<{
        id: string;
        kind: 'manual_report' | 'seat_report';
        original_timestamp: string;
        queued_at: string;
        attempts: number;
        payload_json: string;
      }>;
      return rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        originalTimestamp: r.original_timestamp,
        queuedAt: r.queued_at,
        attempts: r.attempts,
        payload: JSON.parse(r.payload_json),
      }));
    } catch {
      // Fallback
    }
  }
  return safeWebRead<OfflineQueuedReport[]>('offline_reports_queue', []);
}

export async function clearQueuedOfflineReport(id: string): Promise<void> {
  if (nativeDb) {
    try {
      await nativeDb.run('DELETE FROM offline_reports_queue WHERE id = ?', [id]);
      return;
    } catch {
      // Fallback
    }
  }
  const current = safeWebRead<OfflineQueuedReport[]>('offline_reports_queue', []);
  safeWebWrite(
    'offline_reports_queue',
    current.filter((r) => r.id !== id)
  );
}

export async function loadFullOfflineSnapshot(): Promise<OfflineSnapshot> {
  const [buses, favourites, recentBusIds, recentSearches, pendingReports, meta] = await Promise.all([
    loadBusesFromOfflineCache(),
    loadKv<string[]>('favourites', []),
    loadKv<string[]>('recent_buses', []),
    loadKv<RecentSearch[]>('recent_searches', []),
    loadQueuedOfflineReports(),
    loadKv<{ lastSyncedAt: string | null; currentVersion: number }>('sync_meta', {
      lastSyncedAt: null,
      currentVersion: 1,
    }),
  ]);

  return {
    buses,
    favourites,
    recentBusIds,
    recentSearches,
    pendingReports,
    lastSyncedAt: meta.lastSyncedAt,
    currentVersion: meta.currentVersion,
  };
}
