import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * TypeScript bridge to our custom Android Capacitor Plugin (`BusNativeBridgePlugin.java`),
 * controlling:
 * 1. Native Android Foreground GPS Tracking Service (with persistent notification & Stop button)
 * 2. Android WorkManager 15-minute Periodic Delta Synchronization Worker
 */
export interface BusNativeBridgePluginInterface {
  startForegroundGpsTracking(options: {
    busId: string;
    busName: string;
    tripId: string;
    intervalSeconds: number;
  }): Promise<{ started: boolean }>;

  stopForegroundGpsTracking(): Promise<{ stopped: boolean }>;

  schedulePeriodicDeltaSync(options: {
    intervalMinutes: number;
    syncEndpointUrl?: string;
    anonKey?: string;
  }): Promise<{ scheduled: boolean; intervalMinutes: number }>;

  requestImmediateDeltaSync(options?: {
    syncEndpointUrl?: string;
    anonKey?: string;
  }): Promise<{ enqueued: boolean }>;
}

const BusNativeBridge = registerPlugin<BusNativeBridgePluginInterface>('BusNativeBridge');

export async function startNativeForegroundGps(params: {
  busId: string;
  busName: string;
  tripId: string;
  intervalSeconds?: number;
}): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  try {
    const res = await BusNativeBridge.startForegroundGpsTracking({
      busId: params.busId,
      busName: params.busName,
      tripId: params.tripId,
      intervalSeconds: params.intervalSeconds ?? 15,
    });
    return res.started;
  } catch {
    return false;
  }
}

export async function stopNativeForegroundGps(): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  try {
    const res = await BusNativeBridge.stopForegroundGpsTracking();
    return res.stopped;
  } catch {
    return false;
  }
}

export async function scheduleNativeWorkManagerSync(intervalMinutes = 15): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return false;
  }
  try {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
    const endpoint =
      supabaseUrl && !supabaseUrl.includes('YOUR_PROJECT_REF')
        ? `${supabaseUrl}/functions/v1/sync-changes`
        : undefined;

    const res = await BusNativeBridge.schedulePeriodicDeltaSync({
      intervalMinutes: Math.max(15, intervalMinutes),
      syncEndpointUrl: endpoint,
      anonKey,
    });
    return res.scheduled;
  } catch {
    return false;
  }
}
