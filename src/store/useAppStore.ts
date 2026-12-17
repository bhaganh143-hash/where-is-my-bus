import { create } from 'zustand';
import type {
  AdminAuditLog,
  AppSettingsConfig,
  ArrivalAlert,
  BusEditSuggestion,
  BusRecord,
  BusSubmission,
  ContributionPointEntry,
  LanguageCode,
  ManualReport,
  ManualReportType,
  NotificationItem,
  NotificationPreferences,
  OccupancyLevel,
  PassengerGpsObservation,
  QuotaMetric,
  RecentSearch,
  SeatReport,
  SyncStatusState,
  ThemeMode,
  UserProfile,
} from '@/types/domain';
import {
  buildDevFixtureBuses,
  buildInitialAuditLogs,
  buildInitialNotifications,
  buildInitialSeedState,
  INITIAL_QUOTA_METRICS,
} from '@/data/devFixtures';
import {
  enqueueOfflineReport,
  initOfflineDatabase,
  loadFullOfflineSnapshot,
  saveBusesToOfflineCache,
  saveKv,
} from '@/engines/offlineDb';
import { runIncrementalDeltaSync } from '@/engines/syncEngine';
import { calculateMissingStopTimings } from '@/engines/timetableEngine';
import { estimateSeatOccupancy } from '@/engines/seatOccupancyEngine';
import { resolveHybridLivePosition } from '@/engines/liveTrackingEngine';
import { getSupabaseClient, PRIMARY_ADMIN_EMAIL } from '@/lib/supabase';
import {
  scheduleNativeWorkManagerSync,
  startNativeForegroundGps,
  stopNativeForegroundGps,
} from '@/lib/nativeAndroidBridge';

export interface ActiveGpsSession {
  sessionId: string;
  busId: string;
  busName: string;
  tripId: string;
  startedAt: string;
  observationsSent: number;
  lastLat: number | null;
  lastLng: number | null;
  lastAccuracy: number | null;
  consentAccepted: boolean;
}

interface AppState {
  // Core Preferences
  language: LanguageCode;
  theme: ThemeMode;
  initialized: boolean;
  sidebarOpen: boolean;

  // Auth & User (Guest allowed without login!)
  user: UserProfile | null;
  isGuest: boolean;

  // Bus Directory & Personal Data
  buses: BusRecord[];
  favourites: string[];
  recentBusIds: string[];
  recentSearches: RecentSearch[];
  arrivalAlerts: ArrivalAlert[];

  // Community & Realtime Telemetry
  submissions: BusSubmission[];
  editSuggestions: BusEditSuggestion[];
  manualReports: ManualReport[];
  seatReports: SeatReport[];
  gpsObservations: PassengerGpsObservation[];
  activeGpsSession: ActiveGpsSession | null;
  myJourneys: Array<{
    id: string;
    busId: string;
    busName: string;
    startedAt: string;
    endedAt: string;
    pointsShared: number;
  }>;

  // Notifications, Points, Admin & Quotas
  notifications: NotificationItem[];
  notificationPrefs: NotificationPreferences;
  contributionPoints: ContributionPointEntry[];
  auditLogs: AdminAuditLog[];
  quotaMetrics: QuotaMetric[];
  appSettings: AppSettingsConfig;
  syncStatus: SyncStatusState;
  userLocation: { latitude: number; longitude: number } | null;

  // Actions
  bootstrapOfflineFirst: () => Promise<void>;
  setLanguage: (lang: LanguageCode) => void;
  toggleTheme: () => void;
  setSidebarOpen: (open: boolean) => void;
  setOnlineStatus: (online: boolean) => void;
  setUserLocation: (coords: { latitude: number; longitude: number } | null) => void;

  // Auth Actions
  signInWithEmail: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  registerWithEmail: (fullName: string, email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;

  // Directory & Navigation Actions
  recordBusView: (busId: string) => void;
  toggleFavourite: (busId: string) => void;
  addRecentSearch: (search: Omit<RecentSearch, 'id' | 'createdAt'>) => void;
  clearRecentSearches: () => void;
  addArrivalAlert: (busId: string, stopName: string, minutesBefore: number) => void;
  removeArrivalAlert: (alertId: string) => void;

  // Timetable, Seats, Manual Reports & Passenger GPS
  recalculateBusTimetable: (busId: string) => void;
  submitSeatReport: (params: {
    busId: string;
    reportKind: SeatReport['reportKind'];
    deltaSeats?: number;
    reportedLevel?: OccupancyLevel;
    exactRemainingOverride?: number | null;
  }) => Promise<{ queuedOffline: boolean }>;
  submitManualReport: (params: {
    busId: string;
    reportType: ManualReportType;
    stopId?: string;
    stopName?: string;
    note?: string;
    delayMinutes?: number;
  }) => Promise<{ queuedOffline: boolean }>;
  upvoteManualReport: (reportId: string) => void;
  startPassengerGpsSession: (busId: string) => void;
  pushPassengerGpsObservation: (obs: {
    latitude: number;
    longitude: number;
    accuracyMeters: number;
    speedMps: number | null;
    headingDeg: number | null;
  }) => void;
  stopPassengerGpsSession: () => void;

  // User Bus Submissions & Edit Corrections
  checkDuplicateBus: (regNumber: string, busName: string, start: string, dest: string) => string | null;
  submitNewBus: (
    payload: Omit<BusSubmission, 'id' | 'submittedByUserId' | 'submittedByEmail' | 'status' | 'createdAt' | 'updatedAt'>
  ) => BusSubmission;
  submitEditSuggestion: (
    payload: Omit<BusEditSuggestion, 'id' | 'submittedByUserId' | 'submittedByEmail' | 'status' | 'createdAt'>
  ) => BusEditSuggestion;

  // Admin Operations (Audited!)
  adminApproveSubmission: (submissionId: string, note?: string) => void;
  adminRejectSubmission: (submissionId: string, reason: string) => void;
  adminApproveEditSuggestion: (suggestionId: string, note?: string) => void;
  adminRejectEditSuggestion: (suggestionId: string, reason: string) => void;
  adminUpsertBus: (bus: BusRecord) => void;
  adminDeactivateBus: (busId: string) => void;
  adminBulkImportBuses: (newBuses: BusRecord[], fileName: string) => void;
  adminUpdateSettings: (partial: Partial<AppSettingsConfig>) => void;
  adminSimulateQuotaPercent: (metricId: string, newPercent: number) => void;

  // Sync & Notifications
  triggerSyncNow: () => Promise<void>;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  updateNotificationPrefs: (prefs: Partial<NotificationPreferences>) => void;
}

const initialSeed = buildInitialSeedState();

export const useAppStore = create<AppState>((set, get) => ({
  language: 'en',
  theme: 'dark',
  initialized: false,
  sidebarOpen: false,

  user: null,
  isGuest: true,

  buses: buildDevFixtureBuses(),
  favourites: ['fixture-wb-001'],
  recentBusIds: ['fixture-wb-001', 'fixture-wb-002'],
  recentSearches: [
    {
      id: 'rs-1',
      tab: 'route',
      fromCity: 'Kolkata',
      toCity: 'Durgapur',
      createdAt: new Date().toISOString(),
    },
  ],
  arrivalAlerts: [],

  submissions: initialSeed.submissions,
  editSuggestions: initialSeed.editSuggestions,
  manualReports: initialSeed.manualReports,
  seatReports: initialSeed.seatReports,
  gpsObservations: [],
  activeGpsSession: null,
  myJourneys: [],

  notifications: buildInitialNotifications(),
  notificationPrefs: {
    approaching_stop: true,
    arrival_alert: true,
    departure_alert: true,
    schedule_change: true,
    cancellation: true,
    submission_status: true,
    seat_update: false,
    tracking_available: true,
  },
  contributionPoints: initialSeed.points,
  auditLogs: buildInitialAuditLogs(),
  quotaMetrics: INITIAL_QUOTA_METRICS,
  appSettings: {
    trackingIntervalSeconds: 15,
    maxGpsAccuracyMeters: 60,
    seatReportExpiryMinutes: 45,
    defaultAvgSpeedKmh: 36,
    defaultStopDwellMinutes: 2,
    rawLocationRetentionDays: 7,
    syncIntervalMinutes: 15,
    quotaDegradeThresholdPct: 90,
    lowQuotaSaverActive: false,
  },
  syncStatus: {
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    isSyncing: false,
    lastSyncedAt: null,
    currentVersion: 1,
    pendingOfflineReports: 0,
    lastError: null,
    storageEngine: 'web-indexeddb',
    syncIntervalMinutes: 15,
  },
  userLocation: null,

  bootstrapOfflineFirst: async () => {
    const engine = await initOfflineDatabase();
    const snapshot = await loadFullOfflineSnapshot();

    const freshFixtures = buildDevFixtureBuses();
    const freshById = new Map(freshFixtures.map((f) => [f.id, f]));
    const buses =
      snapshot.buses.length > 0
        ? snapshot.buses.map((cached) => {
            const newerFixture = freshById.get(cached.id);
            if (cached.isDevFixture && newerFixture && newerFixture.version > cached.version) {
              return newerFixture;
            }
            return cached;
          })
        : freshFixtures;
    await saveBusesToOfflineCache(buses);

    const savedLang = await saveOrLoadPref<LanguageCode>('lang', 'en');
    const savedTheme = await saveOrLoadPref<ThemeMode>('theme', 'dark');
    applyHtmlTheme(savedTheme);

    // Check existing Supabase session if configured
    let signedInUser: UserProfile | null = null;
    const supabase = getSupabaseClient();
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const authUser = data.session?.user;
      if (authUser?.email) {
        signedInUser = {
          id: authUser.id,
          email: authUser.email,
          fullName: (authUser.user_metadata?.full_name as string) || authUser.email.split('@')[0],
          role: authUser.email.toLowerCase() === PRIMARY_ADMIN_EMAIL.toLowerCase() ? 'admin' : 'passenger',
          language: savedLang,
          points: 100,
          createdAt: authUser.created_at,
        };
      }
    }

    set((state) => ({
      initialized: true,
      language: savedLang,
      theme: savedTheme,
      user: signedInUser ?? state.user,
      isGuest: !(signedInUser ?? state.user),
      buses,
      favourites: snapshot.favourites.length > 0 ? snapshot.favourites : state.favourites,
      recentBusIds: snapshot.recentBusIds.length > 0 ? snapshot.recentBusIds : state.recentBusIds,
      recentSearches: snapshot.recentSearches.length > 0 ? snapshot.recentSearches : state.recentSearches,
      syncStatus: {
        ...state.syncStatus,
        storageEngine: engine,
        lastSyncedAt: snapshot.lastSyncedAt ?? new Date().toISOString(),
        currentVersion: snapshot.currentVersion,
        pendingOfflineReports: snapshot.pendingReports.length,
      },
    }));

    // Schedule native Android WorkManager 15-min delta sync when running as APK
    void scheduleNativeWorkManagerSync(get().appSettings.syncIntervalMinutes);

    // Request background delta sync on app launch when online
    if (typeof navigator === 'undefined' || navigator.onLine) {
      void get().triggerSyncNow();
    }
  },

  setLanguage: (language) => {
    set({ language });
    void saveKv('pref_lang', language);
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark';
    applyHtmlTheme(next);
    set({ theme: next });
    void saveKv('pref_theme', next);
  },

  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

  setOnlineStatus: (isOnline) => {
    set((state) => ({
      syncStatus: { ...state.syncStatus, isOnline },
    }));
    if (isOnline) {
      void get().triggerSyncNow();
    }
  },

  setUserLocation: (userLocation) => set({ userLocation }),

  signInWithEmail: async (email, password) => {
    const normalized = email.trim().toLowerCase();
    if (!normalized || !password || password.length < 6) {
      return { ok: false, error: 'Enter a valid email and password (minimum 6 characters).' };
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: normalized,
        password,
      });
      if (error || !data.user) {
        return { ok: false, error: error?.message ?? 'Sign in failed.' };
      }
      const role = normalized === PRIMARY_ADMIN_EMAIL.toLowerCase() ? 'admin' : 'passenger';
      set({
        user: {
          id: data.user.id,
          email: normalized,
          fullName: (data.user.user_metadata?.full_name as string) || normalized.split('@')[0],
          role,
          language: get().language,
          points: role === 'admin' ? 250 : 20,
          createdAt: data.user.created_at,
        },
        isGuest: false,
      });
      return { ok: true };
    }

    // Local development auth fallback (NO password stored in SQLite!)
    const isAdmin = normalized === PRIMARY_ADMIN_EMAIL.toLowerCase();
    set({
      user: {
        id: isAdmin ? 'admin-bhaganh' : `user-${Date.now()}`,
        email: normalized,
        fullName: isAdmin ? 'Primary Admin (West Bengal)' : normalized.split('@')[0],
        role: isAdmin ? 'admin' : 'passenger',
        language: get().language,
        points: isAdmin ? 250 : 25,
        createdAt: new Date().toISOString(),
      },
      isGuest: false,
    });
    return { ok: true };
  },

  registerWithEmail: async (fullName, email, password) => {
    const normalized = email.trim().toLowerCase();
    if (!fullName.trim() || !normalized.includes('@') || password.length < 6) {
      return { ok: false, error: 'Provide your name, a valid email, and a password of at least 6 characters.' };
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: normalized,
        password,
        options: { data: { full_name: fullName.trim() } },
      });
      if (error) {
        return { ok: false, error: error.message };
      }
      const isAdmin = normalized === PRIMARY_ADMIN_EMAIL.toLowerCase();
      set({
        user: {
          id: data.user?.id ?? `user-${Date.now()}`,
          email: normalized,
          fullName: fullName.trim(),
          role: isAdmin ? 'admin' : 'passenger',
          language: get().language,
          points: 10,
          createdAt: new Date().toISOString(),
        },
        isGuest: false,
      });
      return { ok: true };
    }

    const isAdmin = normalized === PRIMARY_ADMIN_EMAIL.toLowerCase();
    set({
      user: {
        id: isAdmin ? 'admin-bhaganh' : `user-${Date.now()}`,
        email: normalized,
        fullName: fullName.trim(),
        role: isAdmin ? 'admin' : 'passenger',
        language: get().language,
        points: 10,
        createdAt: new Date().toISOString(),
      },
      isGuest: false,
    });
    return { ok: true };
  },

  signOut: async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    set({ user: null, isGuest: true, activeGpsSession: null });
  },

  deleteAccount: async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.rpc('delete_my_account');
      await supabase.auth.signOut();
    }
    set({
      user: null,
      isGuest: true,
      activeGpsSession: null,
      favourites: [],
      recentSearches: [],
    });
    await saveKv('favourites', []);
    await saveKv('recent_searches', []);
  },

  recordBusView: (busId) => {
    set((state) => {
      const recentBusIds = [busId, ...state.recentBusIds.filter((id) => id !== busId)].slice(0, 12);
      const buses = state.buses.map((b) =>
        b.id === busId ? { ...b, viewCount: b.viewCount + 1 } : b
      );
      void saveKv('recent_buses', recentBusIds);
      return { recentBusIds, buses };
    });
  },

  toggleFavourite: (busId) => {
    set((state) => {
      const exists = state.favourites.includes(busId);
      const favourites = exists
        ? state.favourites.filter((id) => id !== busId)
        : [busId, ...state.favourites];
      void saveKv('favourites', favourites);
      return { favourites };
    });
  },

  addRecentSearch: (search) => {
    set((state) => {
      const entry: RecentSearch = {
        ...search,
        id: `rs-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      const next = [entry, ...state.recentSearches].slice(0, 10);
      void saveKv('recent_searches', next);
      return { recentSearches: next };
    });
  },

  clearRecentSearches: () => {
    set({ recentSearches: [] });
    void saveKv('recent_searches', []);
  },

  addArrivalAlert: (busId, stopName, minutesBefore) => {
    const bus = get().buses.find((b) => b.id === busId);
    if (!bus) return;
    const alert: ArrivalAlert = {
      id: `alert-${Date.now()}`,
      busId,
      busName: bus.busName,
      stopName,
      minutesBefore,
      active: true,
      createdAt: new Date().toISOString(),
    };
    set((state) => ({
      arrivalAlerts: [alert, ...state.arrivalAlerts],
      notifications: [
        {
          id: `notif-alert-${Date.now()}`,
          category: 'arrival_alert',
          title: `Arrival Alert Set: ${stopName}`,
          body: `You will be alerted ${minutesBefore} mins before ${bus.busName} reaches ${stopName}.`,
          busId,
          read: false,
          createdAt: new Date().toISOString(),
        },
        ...state.notifications,
      ],
    }));
  },

  removeArrivalAlert: (alertId) => {
    set((state) => ({
      arrivalAlerts: state.arrivalAlerts.filter((a) => a.id !== alertId),
    }));
  },

  recalculateBusTimetable: (busId) => {
    const { appSettings } = get();
    set((state) => ({
      buses: state.buses.map((b) => {
        if (b.id !== busId) return b;
        return {
          ...b,
          schedule: {
            ...b.schedule,
            stopTimes: calculateMissingStopTimings(b.schedule.stopTimes, {
              baseSpeedKmh: appSettings.defaultAvgSpeedKmh,
              dwellMinutesPerStop: appSettings.defaultStopDwellMinutes,
            }),
          },
        };
      }),
    }));
  },

  submitSeatReport: async ({ busId, reportKind, deltaSeats, reportedLevel, exactRemainingOverride }) => {
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    if (!bus) return { queuedOffline: false };

    const nowIso = new Date().toISOString();
    const expiresIso = new Date(
      Date.now() + state.appSettings.seatReportExpiryMinutes * 60_000
    ).toISOString();

    const report: SeatReport = {
      id: `srep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      busId,
      tripId: `trip-${busId}-${nowIso.slice(0, 10)}`,
      userId: state.user?.id,
      sessionHash: state.user?.id ?? 'guest-session',
      reportKind,
      deltaSeats,
      reportedLevel,
      exactRemainingOverride,
      verified: state.user?.role === 'operator' || state.user?.role === 'admin',
      createdAt: nowIso,
      expiresAt: expiresIso,
      isOfflineQueued: !state.syncStatus.isOnline,
    };

    const nextReports = [report, ...state.seatReports];
    const busReports = nextReports.filter((r) => r.busId === busId);
    const updatedEstimate = estimateSeatOccupancy(bus.seatCapacity, busReports);

    if (!state.syncStatus.isOnline) {
      await enqueueOfflineReport({
        id: report.id,
        kind: 'seat_report',
        payload: report,
        originalTimestamp: nowIso,
        queuedAt: nowIso,
        attempts: 0,
      });
    }

    set((s) => ({
      seatReports: nextReports,
      buses: s.buses.map((b) => (b.id === busId ? { ...b, occupancy: updatedEstimate } : b)),
      syncStatus: {
        ...s.syncStatus,
        pendingOfflineReports: s.syncStatus.isOnline
          ? s.syncStatus.pendingOfflineReports
          : s.syncStatus.pendingOfflineReports + 1,
      },
    }));

    return { queuedOffline: !state.syncStatus.isOnline };
  },

  submitManualReport: async ({ busId, reportType, stopId, stopName, note, delayMinutes }) => {
    const state = get();
    const bus = state.buses.find((b) => b.id === busId);
    if (!bus) return { queuedOffline: false };

    const nowIso = new Date().toISOString();
    const report: ManualReport = {
      id: `mrep-${Date.now()}`,
      busId,
      stopId,
      stopName,
      userId: state.user?.id,
      reportType,
      note,
      delayMinutes,
      verified: state.user?.role === 'admin' || state.user?.role === 'operator',
      votes: 0,
      createdAt: nowIso,
      isOfflineQueued: !state.syncStatus.isOnline,
      originalTimestamp: nowIso,
    };

    if (!state.syncStatus.isOnline) {
      await enqueueOfflineReport({
        id: report.id,
        kind: 'manual_report',
        payload: report,
        originalTimestamp: nowIso,
        queuedAt: nowIso,
        attempts: 0,
      });
    }

    const nextManualReports = [report, ...state.manualReports];
    const updatedLive = resolveHybridLivePosition({
      busId,
      tripId: `trip-${busId}-${nowIso.slice(0, 10)}`,
      route: bus.route,
      stopTimes: bus.schedule.stopTimes,
      gpsObservations: state.gpsObservations,
      manualReports: nextManualReports,
      isOffline: !state.syncStatus.isOnline,
      lastKnownCached: bus.livePosition,
    });

    set((s) => ({
      manualReports: nextManualReports,
      buses: s.buses.map((b) => (b.id === busId ? { ...b, livePosition: updatedLive } : b)),
      syncStatus: {
        ...s.syncStatus,
        pendingOfflineReports: s.syncStatus.isOnline
          ? s.syncStatus.pendingOfflineReports
          : s.syncStatus.pendingOfflineReports + 1,
      },
    }));

    return { queuedOffline: !state.syncStatus.isOnline };
  },

  upvoteManualReport: (reportId) => {
    set((state) => ({
      manualReports: state.manualReports.map((r) =>
        r.id === reportId ? { ...r, votes: r.votes + 1, verified: r.votes + 1 >= 3 ? true : r.verified } : r
      ),
    }));
  },

  startPassengerGpsSession: (busId) => {
    const bus = get().buses.find((b) => b.id === busId);
    if (!bus) return;
    const today = new Date().toISOString().slice(0, 10);
    const tripId = `trip-${busId}-${today}`;
    set({
      activeGpsSession: {
        sessionId: `sess-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        busId,
        busName: bus.busName,
        tripId,
        startedAt: new Date().toISOString(),
        observationsSent: 0,
        lastLat: null,
        lastLng: null,
        lastAccuracy: null,
        consentAccepted: true,
      },
    });
    void startNativeForegroundGps({
      busId,
      busName: bus.busName,
      tripId,
      intervalSeconds: get().appSettings.trackingIntervalSeconds,
    });
  },

  pushPassengerGpsObservation: ({ latitude, longitude, accuracyMeters, speedMps, headingDeg }) => {
    const state = get();
    const session = state.activeGpsSession;
    if (!session) return;
    const bus = state.buses.find((b) => b.id === session.busId);
    if (!bus) return;

    const obs: PassengerGpsObservation = {
      id: `obs-${Date.now()}`,
      tripId: session.tripId,
      busId: session.busId,
      passengerSessionId: session.sessionId,
      latitude,
      longitude,
      accuracyMeters,
      speedMps,
      headingDeg,
      recordedAt: new Date().toISOString(),
    };

    const nextObs = [...state.gpsObservations, obs].slice(-200);
    const updatedLive = resolveHybridLivePosition({
      busId: session.busId,
      tripId: session.tripId,
      route: bus.route,
      stopTimes: bus.schedule.stopTimes,
      gpsObservations: nextObs,
      manualReports: state.manualReports,
      isOffline: !state.syncStatus.isOnline,
      lastKnownCached: bus.livePosition,
    });

    set((s) => ({
      gpsObservations: nextObs,
      activeGpsSession: s.activeGpsSession
        ? {
            ...s.activeGpsSession,
            observationsSent: s.activeGpsSession.observationsSent + 1,
            lastLat: latitude,
            lastLng: longitude,
            lastAccuracy: accuracyMeters,
          }
        : null,
      buses: s.buses.map((b) => (b.id === session.busId ? { ...b, livePosition: updatedLive } : b)),
    }));
  },

  stopPassengerGpsSession: () => {
    const session = get().activeGpsSession;
    if (!session) return;
    void stopNativeForegroundGps();
    set((state) => ({
      activeGpsSession: null,
      myJourneys: [
        {
          id: session.sessionId,
          busId: session.busId,
          busName: session.busName,
          startedAt: session.startedAt,
          endedAt: new Date().toISOString(),
          pointsShared: session.observationsSent,
        },
        ...state.myJourneys,
      ],
    }));
  },

  checkDuplicateBus: (regNumber, busName, start, dest) => {
    const normReg = regNumber.trim().toUpperCase();
    const normName = busName.trim().toLowerCase();
    const existing = get().buses.find(
      (b) =>
        b.registrationNumber.toUpperCase() === normReg ||
        (b.busName.toLowerCase() === normName &&
          b.startingPoint.toLowerCase() === start.trim().toLowerCase() &&
          b.destination.toLowerCase() === dest.trim().toLowerCase())
    );
    if (existing) {
      return `Potential duplicate found: "${existing.busName}" (${existing.registrationNumber}) already exists on ${existing.startingPoint} → ${existing.destination}.`;
    }
    const existingSub = get().submissions.find(
      (s) => s.registrationNumber.toUpperCase() === normReg && s.status !== 'rejected'
    );
    if (existingSub) {
      return `A pending submission with registration ${normReg} is already under review.`;
    }
    return null;
  },

  submitNewBus: (payload) => {
    const state = get();
    const nowIso = new Date().toISOString();
    const dupWarning = state.checkDuplicateBus(
      payload.registrationNumber,
      payload.busName,
      payload.startingPoint,
      payload.destination
    );
    const submission: BusSubmission = {
      ...payload,
      id: `sub-${Date.now()}`,
      submittedByUserId: state.user?.id ?? 'guest-contributor',
      submittedByEmail: state.user?.email ?? 'guest@whereismybus.local',
      status: 'pending_review',
      duplicateWarning: dupWarning,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    set((s) => ({
      submissions: [submission, ...s.submissions],
      notifications: [
        {
          id: `notif-sub-${Date.now()}`,
          category: 'submission_status',
          title: 'New Bus Submitted for Admin Review',
          body: `${submission.busName} (${submission.registrationNumber}) is queued for verification before publishing.`,
          read: false,
          createdAt: nowIso,
        },
        ...s.notifications,
      ],
    }));
    return submission;
  },

  submitEditSuggestion: (payload) => {
    const state = get();
    const nowIso = new Date().toISOString();
    const suggestion: BusEditSuggestion = {
      ...payload,
      id: `edit-${Date.now()}`,
      submittedByUserId: state.user?.id ?? 'guest-contributor',
      submittedByEmail: state.user?.email ?? 'guest@whereismybus.local',
      status: 'pending_review',
      createdAt: nowIso,
    };
    set((s) => ({
      editSuggestions: [suggestion, ...s.editSuggestions],
    }));
    return suggestion;
  },

  adminApproveSubmission: (submissionId, note) => {
    const state = get();
    const sub = state.submissions.find((s) => s.id === submissionId);
    if (!sub) return;

    const nowIso = new Date().toISOString();
    const busId = `bus-approved-${Date.now()}`;
    const routeId = `route-approved-${Date.now()}`;
    const scheduleId = `sch-approved-${Date.now()}`;

    const rawStopTimes = sub.stops.map((st, idx) => ({
      id: `${scheduleId}-st-${idx}`,
      scheduleId,
      routeStopId: `${routeId}-st-${idx}`,
      stopOrder: st.stopOrder,
      stopName: st.stopName,
      arrivalTime: st.arrivalTime,
      departureTime: st.departureTime,
      timingLabel: (st.arrivalTime || st.departureTime ? 'Verified Schedule' : 'Estimated Schedule') as
        | 'Verified Schedule'
        | 'Estimated Schedule',
      isVerified: Boolean(st.arrivalTime || st.departureTime),
      distanceFromPrevKm: idx === 0 ? 0 : 18,
      latitude: st.latitude ?? 22.57 + idx * 0.12,
      longitude: st.longitude ?? 88.36 - idx * 0.14,
    }));

    const calculatedStops = calculateMissingStopTimings(rawStopTimes);

    const publishedBus: BusRecord = {
      id: busId,
      busName: sub.busName,
      registrationNumber: sub.registrationNumber.toUpperCase(),
      operatorId: `op-${Date.now()}`,
      operatorName: sub.operatorName,
      operatorContacts: sub.contactNumber ? [sub.contactNumber] : [],
      ownership: sub.ownership,
      category: sub.category,
      busType: sub.busType,
      routeId,
      routeName: `${sub.startingPoint} – ${sub.destination}`,
      startingPoint: sub.startingPoint,
      destination: sub.destination,
      departureTime: sub.departureTime,
      arrivalTime: sub.arrivalTime,
      totalStops: calculatedStops.length,
      viewCount: 0,
      photos: sub.photoUrl
        ? [{ id: `ph-${Date.now()}`, busId, url: sub.photoUrl, isPrimary: true }]
        : [],
      verified: true,
      lastVerifiedDate: nowIso,
      isActive: true,
      isDevFixture: false,
      version: 1,
      updatedAt: nowIso,
      route: {
        id: routeId,
        routeCode: `WB-USR-${Date.now().toString().slice(-4)}`,
        routeName: `${sub.startingPoint} – ${sub.destination}`,
        direction: 'UP',
        startingStop: sub.startingPoint,
        endingStop: sub.destination,
        totalDistanceKm: Math.max(20, (calculatedStops.length - 1) * 18),
        geometryCoords: calculatedStops.map((s) => [s.latitude, s.longitude]),
        stops: calculatedStops.map((s) => ({
          id: s.routeStopId,
          routeId,
          stopOrder: s.stopOrder,
          stopName: s.stopName,
          city: s.stopName.split(' ')[0],
          latitude: s.latitude,
          longitude: s.longitude,
          distanceFromPrevKm: s.distanceFromPrevKm,
          distanceSource: 'haversine_adjusted',
          dwellMinutes: 2,
          updatedAt: nowIso,
        })),
        updatedAt: nowIso,
      },
      schedule: {
        id: scheduleId,
        busId,
        routeId,
        departureTime: sub.departureTime,
        arrivalTime: sub.arrivalTime,
        operatingDays: sub.operatingDays,
        isActive: true,
        stopTimes: calculatedStops,
        updatedAt: nowIso,
      },
      seatCapacity: {
        busId,
        totalSeats: sub.seatCapacity,
        seatingCapacity: sub.seatCapacity,
        standingCapacity: 0,
        verifiedByOperator: false,
        updatedAt: nowIso,
      },
      occupancy: {
        busId,
        level: 'OCCUPANCY_UNKNOWN',
        estimatedRemainingMin: null,
        estimatedRemainingMax: null,
        totalSeats: sub.seatCapacity,
        confidence: 0,
        source: 'unavailable',
        reportCount: 0,
        lastUpdatedAt: null,
        disclaimer: 'No recent verified occupancy reports available for this trip.',
      },
      livePosition: {
        busId,
        status: 'UNAVAILABLE',
        latitude: null,
        longitude: null,
        speedKmh: null,
        headingDeg: null,
        accuracyMeters: null,
        confidence: 0,
        contributingPassengers: 0,
        nextStopName: calculatedStops[0]?.stopName ?? null,
        nextStopEtaMinutes: null,
        directionLabel: `${sub.startingPoint} → ${sub.destination}`,
        sourceLabel: 'No live GPS observations yet',
        lastUpdatedAt: null,
        isStale: true,
      },
    };

    const nextBuses = [publishedBus, ...state.buses];
    void saveBusesToOfflineCache(nextBuses);

    set((s) => ({
      buses: nextBuses,
      submissions: s.submissions.map((item) =>
        item.id === submissionId
          ? { ...item, status: 'approved', adminNote: note ?? 'Approved and published to directory.', updatedAt: nowIso }
          : item
      ),
      contributionPoints: [
        {
          id: `pt-${Date.now()}`,
          userId: sub.submittedByUserId,
          reason: `Verified new bus approved: ${sub.busName}`,
          points: 50,
          verified: true,
          createdAt: nowIso,
        },
        ...s.contributionPoints,
      ],
      auditLogs: [
        {
          id: `audit-${Date.now()}`,
          adminEmail: s.user?.email ?? PRIMARY_ADMIN_EMAIL,
          action: 'APPROVE_BUS_SUBMISSION',
          entityType: 'bus_submissions',
          entityId: submissionId,
          details: `Approved and published ${sub.busName} (${sub.registrationNumber}).`,
          createdAt: nowIso,
        },
        ...s.auditLogs,
      ],
      notifications: [
        {
          id: `notif-app-${Date.now()}`,
          category: 'submission_status',
          title: 'Bus Submission Approved (+50 Points)',
          body: `${sub.busName} is now verified and live in the directory.`,
          busId,
          read: false,
          createdAt: nowIso,
        },
        ...s.notifications,
      ],
    }));
  },

  adminRejectSubmission: (submissionId, reason) => {
    const nowIso = new Date().toISOString();
    set((s) => ({
      submissions: s.submissions.map((item) =>
        item.id === submissionId
          ? { ...item, status: 'rejected', adminNote: reason, updatedAt: nowIso }
          : item
      ),
      auditLogs: [
        {
          id: `audit-${Date.now()}`,
          adminEmail: s.user?.email ?? PRIMARY_ADMIN_EMAIL,
          action: 'REJECT_BUS_SUBMISSION',
          entityType: 'bus_submissions',
          entityId: submissionId,
          details: `Rejected submission: ${reason}`,
          createdAt: nowIso,
        },
        ...s.auditLogs,
      ],
    }));
  },

  adminApproveEditSuggestion: (suggestionId, note) => {
    const state = get();
    const sug = state.editSuggestions.find((e) => e.id === suggestionId);
    if (!sug) return;
    const nowIso = new Date().toISOString();

    const nextBuses = state.buses.map((b) => {
      if (b.id !== sug.busId) return b;
      const updated = { ...b, version: b.version + 1, updatedAt: nowIso };
      if (sug.field === 'departure_time') updated.departureTime = sug.proposedValue;
      if (sug.field === 'arrival_time') updated.arrivalTime = sug.proposedValue;
      if (sug.field === 'contact_number') updated.operatorContacts = [sug.proposedValue, ...b.operatorContacts];
      return updated;
    });
    void saveBusesToOfflineCache(nextBuses);

    set((s) => ({
      buses: nextBuses,
      editSuggestions: s.editSuggestions.map((e) =>
        e.id === suggestionId
          ? { ...e, status: 'approved', adminDecisionNote: note ?? 'Applied by admin', reviewedAt: nowIso }
          : e
      ),
      contributionPoints: [
        {
          id: `pt-edit-${Date.now()}`,
          userId: sug.submittedByUserId,
          reason: `Approved timetable/info correction (${sug.field})`,
          points: 20,
          verified: true,
          createdAt: nowIso,
        },
        ...s.contributionPoints,
      ],
      auditLogs: [
        {
          id: `audit-${Date.now()}`,
          adminEmail: s.user?.email ?? PRIMARY_ADMIN_EMAIL,
          action: 'APPROVE_EDIT_SUGGESTION',
          entityType: 'bus_edit_suggestions',
          entityId: suggestionId,
          details: `Updated ${sug.field} on ${sug.busName}: "${sug.previousValue}" → "${sug.proposedValue}"`,
          createdAt: nowIso,
        },
        ...s.auditLogs,
      ],
    }));
  },

  adminRejectEditSuggestion: (suggestionId, reason) => {
    const nowIso = new Date().toISOString();
    set((s) => ({
      editSuggestions: s.editSuggestions.map((e) =>
        e.id === suggestionId
          ? { ...e, status: 'rejected', adminDecisionNote: reason, reviewedAt: nowIso }
          : e
      ),
      auditLogs: [
        {
          id: `audit-${Date.now()}`,
          adminEmail: s.user?.email ?? PRIMARY_ADMIN_EMAIL,
          action: 'REJECT_EDIT_SUGGESTION',
          entityType: 'bus_edit_suggestions',
          entityId: suggestionId,
          details: `Rejected correction: ${reason}`,
          createdAt: nowIso,
        },
        ...s.auditLogs,
      ],
    }));
  },

  adminUpsertBus: (bus) => {
    const nowIso = new Date().toISOString();
    const withCalc: BusRecord = {
      ...bus,
      updatedAt: nowIso,
      version: bus.version + 1,
      schedule: {
        ...bus.schedule,
        stopTimes: calculateMissingStopTimings(bus.schedule.stopTimes),
      },
    };
    set((s) => {
      const exists = s.buses.some((b) => b.id === bus.id);
      const nextBuses = exists
        ? s.buses.map((b) => (b.id === bus.id ? withCalc : b))
        : [withCalc, ...s.buses];
      void saveBusesToOfflineCache(nextBuses);
      return {
        buses: nextBuses,
        auditLogs: [
          {
            id: `audit-${Date.now()}`,
            adminEmail: s.user?.email ?? PRIMARY_ADMIN_EMAIL,
            action: exists ? 'UPDATE_BUS' : 'CREATE_BUS',
            entityType: 'buses',
            entityId: bus.id,
            details: `${exists ? 'Updated' : 'Created'} bus ${bus.busName} (${bus.registrationNumber})`,
            createdAt: nowIso,
          },
          ...s.auditLogs,
        ],
      };
    });
  },

  adminDeactivateBus: (busId) => {
    const nowIso = new Date().toISOString();
    set((s) => {
      const target = s.buses.find((b) => b.id === busId);
      const nextBuses = s.buses.filter((b) => b.id !== busId);
      void saveBusesToOfflineCache(nextBuses);
      return {
        buses: nextBuses,
        auditLogs: [
          {
            id: `audit-${Date.now()}`,
            adminEmail: s.user?.email ?? PRIMARY_ADMIN_EMAIL,
            action: 'DEACTIVATE_BUS',
            entityType: 'buses',
            entityId: busId,
            details: `Deactivated bus ${target?.busName ?? busId}`,
            createdAt: nowIso,
          },
          ...s.auditLogs,
        ],
      };
    });
  },

  adminBulkImportBuses: (newBuses, fileName) => {
    const nowIso = new Date().toISOString();
    const computed = newBuses.map((bus) => ({
      ...bus,
      schedule: {
        ...bus.schedule,
        stopTimes: calculateMissingStopTimings(bus.schedule.stopTimes),
      },
    }));

    set((s) => {
      const nextBuses = [...computed, ...s.buses];
      void saveBusesToOfflineCache(nextBuses);
      return {
        buses: nextBuses,
        auditLogs: [
          {
            id: `audit-imp-${Date.now()}`,
            adminEmail: s.user?.email ?? PRIMARY_ADMIN_EMAIL,
            action: 'BULK_IMPORT_EXCEL',
            entityType: 'import_jobs',
            entityId: fileName,
            details: `Imported ${computed.length} buses from ${fileName}.`,
            createdAt: nowIso,
          },
          ...s.auditLogs,
        ],
      };
    });
  },

  adminUpdateSettings: (partial) => {
    const nowIso = new Date().toISOString();
    set((s) => ({
      appSettings: { ...s.appSettings, ...partial },
      auditLogs: [
        {
          id: `audit-set-${Date.now()}`,
          adminEmail: s.user?.email ?? PRIMARY_ADMIN_EMAIL,
          action: 'UPDATE_APP_SETTINGS',
          entityType: 'app_settings',
          entityId: 'global',
          details: `Updated settings: ${Object.keys(partial).join(', ')}`,
          createdAt: nowIso,
        },
        ...s.auditLogs,
      ],
    }));
  },

  adminSimulateQuotaPercent: (metricId, newPercent) => {
    const clamped = Math.max(0, Math.min(100, newPercent));
    set((s) => {
      const nextMetrics = s.quotaMetrics.map((m) => {
        if (m.id !== metricId) return m;
        const status: QuotaMetric['status'] =
          clamped >= 90
            ? 'critical_90'
            : clamped >= 75
              ? 'warn_75'
              : clamped >= 50
                ? 'warn_50'
                : 'healthy';
        return {
          ...m,
          percentUsed: clamped,
          used: Number(((m.limit * clamped) / 100).toFixed(1)),
          status,
        };
      });
      const hitCritical = nextMetrics.some((m) => m.percentUsed >= s.appSettings.quotaDegradeThresholdPct);
      return {
        quotaMetrics: nextMetrics,
        appSettings: {
          ...s.appSettings,
          lowQuotaSaverActive: hitCritical,
          syncIntervalMinutes: hitCritical ? 60 : 15,
        },
      };
    });
  },

  triggerSyncNow: async () => {
    const state = get();
    if (state.syncStatus.isSyncing) return;

    set((s) => ({ syncStatus: { ...s.syncStatus, isSyncing: true, lastError: null } }));
    const res = await runIncrementalDeltaSync({
      currentBuses: state.buses,
      lastSyncedAt: state.syncStatus.lastSyncedAt,
      currentVersion: state.syncStatus.currentVersion,
      isOnline: state.syncStatus.isOnline,
    });

    set((s) => ({
      buses: res.mergedBuses,
      syncStatus: {
        ...s.syncStatus,
        isSyncing: false,
        lastSyncedAt: res.syncedAt,
        currentVersion: res.currentVersion,
        pendingOfflineReports: res.remainingQueuedReports,
        lastError: res.error,
      },
    }));
  },

  markNotificationRead: (id) => {
    set((s) => ({
      notifications: s.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  },

  markAllNotificationsRead: () => {
    set((s) => ({
      notifications: s.notifications.map((n) => ({ ...n, read: true })),
    }));
  },

  updateNotificationPrefs: (prefs) => {
    set((s) => ({
      notificationPrefs: { ...s.notificationPrefs, ...prefs },
    }));
  },
}));

async function saveOrLoadPref<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = window.localStorage.getItem('wimb_offline_v1:pref_' + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function applyHtmlTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.remove('dark', 'light');
  document.documentElement.classList.add(theme);
}
