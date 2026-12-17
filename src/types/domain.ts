// ============================================================================
// WHERE IS MY BUS? — Canonical Domain Types (Aligned with 29 PostgreSQL Tables)
// ============================================================================

export type LanguageCode = 'en' | 'bn';
export type ThemeMode = 'dark' | 'light';

export type UserRole = 'guest' | 'passenger' | 'contributor' | 'operator' | 'moderator' | 'admin';

export type BusCategory =
  | 'Government'
  | 'Private'
  | 'Private Non-AC'
  | 'Private AC'
  | 'Express'
  | 'Deluxe'
  | 'Mini Bus'
  | 'Local Bus'
  | 'Long Distance';

export const BUS_CATEGORIES: BusCategory[] = [
  'Government',
  'Private',
  'Private Non-AC',
  'Private AC',
  'Express',
  'Deluxe',
  'Mini Bus',
  'Local Bus',
  'Long Distance',
];

export type BusAcType = 'AC' | 'Non-AC';
export type BusOwnership = 'Government' | 'Private';

/**
 * STRICT PROVENANCE RULE:
 * Never overwrite verified schedule times with estimated values.
 * Every displayed time MUST carry one of these explicit badges.
 */
export type TimingLabel =
  | 'Verified Schedule'
  | 'Estimated Schedule'
  | 'Community Suggested'
  | 'Admin Corrected'
  | 'Time unavailable';

/**
 * STRICT TRACKING INTEGRITY RULE:
 * Never claim LIVE GPS without fresh, validated passenger GPS observations.
 */
export type TrackingStatus =
  | 'LIVE_GPS'
  | 'MANUAL_REPORT'
  | 'PREDICTED'
  | 'UNAVAILABLE';

/**
 * STRICT SEAT HONESTY RULE:
 * Never claim exact seats without verified booking/operator data.
 */
export type OccupancyLevel =
  | 'SEATS_LIKELY_AVAILABLE'
  | 'LIMITED_AVAILABILITY'
  | 'NEARLY_FULL'
  | 'CROWDED'
  | 'OCCUPANCY_UNKNOWN';

export type SubmissionStatus =
  | 'draft'
  | 'submitted'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'needs_correction';

export type ManualReportType =
  | 'arrived_at_stop'
  | 'departed_from_stop'
  | 'currently_at_location'
  | 'delayed'
  | 'bus_full'
  | 'seats_available'
  | 'cancelled'
  | 'completed_journey';

export type DayOfWeek = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl?: string;
  role: UserRole;
  language: LanguageCode;
  points: number;
  isSuspended?: boolean;
  createdAt: string;
}

export interface Operator {
  id: string;
  name: string;
  nameBn?: string;
  ownership: BusOwnership;
  contactNumbers: string[];
  address?: string;
  verified: boolean;
  updatedAt: string;
}

export interface RouteStop {
  id: string;
  routeId: string;
  stopOrder: number;
  stopName: string;
  stopNameBn?: string;
  city: string;
  latitude: number;
  longitude: number;
  distanceFromPrevKm: number; // Road-network distance when available, fallback flagged
  distanceSource: 'road_network' | 'haversine_adjusted' | 'unknown';
  dwellMinutes: number;
  updatedAt: string;
}

export interface BusRoute {
  id: string;
  routeCode: string;
  routeName: string;
  routeNameBn?: string;
  direction: 'UP' | 'DOWN' | 'CIRCULAR';
  startingStop: string;
  endingStop: string;
  totalDistanceKm: number;
  geometryCoords: [number, number][]; // [lat, lng] polyline
  alternativeRouteIds?: string[];
  stops: RouteStop[];
  updatedAt: string;
}

export interface ScheduleStopTime {
  id: string;
  scheduleId: string;
  routeStopId: string;
  stopOrder: number;
  stopName: string;
  stopNameBn?: string;
  arrivalTime: string | null; // "HH:MM" 24-hour format, null if missing
  departureTime: string | null;
  timingLabel: TimingLabel;
  isVerified: boolean;
  distanceFromPrevKm: number;
  latitude: number;
  longitude: number;
  // Separate calculated estimate fields (NEVER overwrite arrivalTime/departureTime)
  estimatedArrivalTime?: string | null;
  estimatedDepartureTime?: string | null;
  estimateConfidence?: number; // 0..1
  estimateMethod?: string;
  etaMinutes?: number | null;
}

export interface BusSchedule {
  id: string;
  busId: string;
  routeId: string;
  departureTime: string; // "HH:MM"
  arrivalTime: string;   // "HH:MM"
  operatingDays: DayOfWeek[];
  isActive: boolean;
  stopTimes: ScheduleStopTime[];
  updatedAt: string;
}

export interface SeatCapacityConfig {
  busId: string;
  totalSeats: number | null;
  seatingCapacity: number | null;
  standingCapacity: number | null;
  verifiedByOperator: boolean;
  updatedAt: string;
}

export interface SeatReport {
  id: string;
  busId: string;
  tripId: string;
  stopId?: string;
  userId?: string;
  sessionHash: string;
  reportKind: 'boarding' | 'deboarding' | 'occupancy_feedback' | 'operator_override';
  deltaSeats?: number; // +N boarding, -N deboarding
  reportedLevel?: OccupancyLevel;
  exactRemainingOverride?: number | null;
  verified: boolean;
  createdAt: string;
  expiresAt: string;
  isOfflineQueued?: boolean;
}

export interface OccupancyEstimate {
  busId: string;
  tripId?: string;
  level: OccupancyLevel;
  estimatedRemainingMin: number | null;
  estimatedRemainingMax: number | null;
  totalSeats: number | null;
  confidence: number; // 0..1
  source: 'operator_verified' | 'booking_integrated' | 'crowd_reports' | 'unavailable';
  reportCount: number;
  lastUpdatedAt: string | null;
  disclaimer: string;
}

export interface BusLivePosition {
  busId: string;
  tripId?: string;
  status: TrackingStatus;
  latitude: number | null;
  longitude: number | null;
  speedKmh: number | null;
  headingDeg: number | null;
  accuracyMeters: number | null;
  confidence: number; // 0..1
  contributingPassengers: number;
  nextStopName: string | null;
  nextStopEtaMinutes: number | null;
  directionLabel: string | null;
  sourceLabel: string;
  lastUpdatedAt: string | null;
  isStale: boolean;
  isOfflineCached?: boolean;
}

export interface BusPhoto {
  id: string;
  busId: string;
  url: string;
  caption?: string;
  isPrimary: boolean;
  compressedKb?: number;
}

export interface BusRecord {
  id: string;
  busName: string;
  busNameBn?: string;
  registrationNumber: string;
  operatorId: string;
  operatorName: string;
  operatorContacts: string[];
  ownership: BusOwnership;
  category: BusCategory;
  busType: BusAcType;
  routeId: string;
  routeName: string;
  startingPoint: string;
  startingPointBn?: string;
  destination: string;
  destinationBn?: string;
  departureTime: string;
  arrivalTime: string;
  totalStops: number;
  viewCount: number;
  photos: BusPhoto[];
  verified: boolean;
  lastVerifiedDate: string | null;
  isActive: boolean;
  isDevFixture: boolean; // Explicit label so sample fixtures NEVER pose as genuine buses
  version: number;
  updatedAt: string;
  schedule: BusSchedule;
  route: BusRoute;
  seatCapacity: SeatCapacityConfig;
  occupancy: OccupancyEstimate;
  livePosition: BusLivePosition;
}

export interface PassengerGpsObservation {
  id: string;
  tripId: string;
  busId: string;
  passengerSessionId: string; // Anonymized, never exposed publicly
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  speedMps: number | null;
  headingDeg: number | null;
  recordedAt: string;
}

export interface ManualReport {
  id: string;
  busId: string;
  tripId?: string;
  stopId?: string;
  stopName?: string;
  userId?: string;
  reportType: ManualReportType;
  note?: string;
  delayMinutes?: number;
  latitude?: number;
  longitude?: number;
  verified: boolean;
  votes: number;
  createdAt: string;
  isOfflineQueued?: boolean;
  originalTimestamp?: string;
}

export interface BusSubmission {
  id: string;
  submittedByUserId: string;
  submittedByEmail: string;
  busName: string;
  registrationNumber: string;
  operatorName: string;
  ownership: BusOwnership;
  startingPoint: string;
  destination: string;
  category: BusCategory;
  busType: BusAcType;
  departureTime: string;
  arrivalTime: string;
  contactNumber: string;
  seatCapacity: number | null;
  operatingDays: DayOfWeek[];
  photoUrl?: string;
  additionalInfo?: string;
  stops: Array<{
    stopOrder: number;
    stopName: string;
    arrivalTime: string | null;
    departureTime: string | null;
    latitude?: number;
    longitude?: number;
  }>;
  status: SubmissionStatus;
  duplicateWarning?: string | null;
  adminNote?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BusEditSuggestion {
  id: string;
  busId: string;
  busName: string;
  field:
    | 'departure_time'
    | 'arrival_time'
    | 'stop_name'
    | 'missing_stop'
    | 'contact_number'
    | 'bus_photo'
    | 'route'
    | 'operating_days';
  previousValue: string;
  proposedValue: string;
  reason?: string;
  submittedByUserId: string;
  submittedByEmail: string;
  status: SubmissionStatus;
  adminDecisionNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface NotificationItem {
  id: string;
  category:
    | 'approaching_stop'
    | 'arrival_alert'
    | 'departure_alert'
    | 'schedule_change'
    | 'cancellation'
    | 'submission_status'
    | 'seat_update'
    | 'tracking_available';
  title: string;
  body: string;
  busId?: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationPreferences {
  approaching_stop: boolean;
  arrival_alert: boolean;
  departure_alert: boolean;
  schedule_change: boolean;
  cancellation: boolean;
  submission_status: boolean;
  seat_update: boolean;
  tracking_available: boolean;
}

export interface ContributionPointEntry {
  id: string;
  userId: string;
  reason: string;
  points: number;
  verified: boolean;
  createdAt: string;
}

export interface AdminAuditLog {
  id: string;
  adminEmail: string;
  action: string;
  entityType: string;
  entityId: string;
  details: string;
  createdAt: string;
}

export interface QuotaMetric {
  id: string;
  provider: 'Supabase' | 'Firebase FCM' | 'GitHub Actions' | 'Neon Backup';
  label: string;
  used: number;
  limit: number;
  unit: string;
  percentUsed: number;
  status: 'healthy' | 'warn_50' | 'warn_75' | 'critical_90';
}

export interface SyncStatusState {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  currentVersion: number;
  pendingOfflineReports: number;
  lastError: string | null;
  storageEngine: 'capacitor-sqlite' | 'web-indexeddb';
  syncIntervalMinutes: number;
}

export interface RecentSearch {
  id: string;
  tab: 'route' | 'stoppage' | 'bus';
  fromCity?: string;
  toCity?: string;
  query?: string;
  createdAt: string;
}

export interface ArrivalAlert {
  id: string;
  busId: string;
  busName: string;
  stopName: string;
  minutesBefore: number;
  active: boolean;
  createdAt: string;
}

export interface AppSettingsConfig {
  trackingIntervalSeconds: number;
  maxGpsAccuracyMeters: number;
  seatReportExpiryMinutes: number;
  defaultAvgSpeedKmh: number;
  defaultStopDwellMinutes: number;
  rawLocationRetentionDays: number;
  syncIntervalMinutes: number;
  quotaDegradeThresholdPct: number;
  lowQuotaSaverActive: boolean;
}
