-- ============================================================================
-- WHERE IS MY BUS? — Migration 0001: Complete Normalized 29-Table Schema
-- Authoritative Database: Supabase PostgreSQL (West Bengal, expandable to India)
-- Primary Administrator Account: bhaganh143@gmail.com
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- Enable PostGIS when supported by the Supabase instance
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS postgis;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'PostGIS extension unavailable; using validated numeric lat/lng + bounding box indexes.';
END $$;

-- Shared updated_at trigger function (pinned search_path for Supabase security advisors)
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 1. roles
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE CHECK (code IN ('guest', 'passenger', 'contributor', 'operator', 'moderator', 'admin')),
  name TEXT NOT NULL,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.roles (code, name, description) VALUES
  ('guest', 'Guest', 'Unauthenticated browsing of public bus directory'),
  ('passenger', 'Passenger', 'Registered user able to bookmark, report, and share GPS'),
  ('contributor', 'Contributor', 'Trusted community member submitting buses and timetable updates'),
  ('operator', 'Operator', 'Verified bus operator or conductor able to post official seat/trip updates'),
  ('moderator', 'Moderator', 'Community reviewer for submissions and corrections'),
  ('admin', 'Administrator', 'Full platform administrator with audited privileges')
ON CONFLICT (code) DO NOTHING;

-- ============================================================================
-- 2. profiles
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL DEFAULT 'Passenger',
  avatar_url TEXT,
  role_id UUID NOT NULL REFERENCES public.roles(id),
  language_code TEXT NOT NULL DEFAULT 'en' CHECK (language_code IN ('en', 'bn')),
  theme_mode TEXT NOT NULL DEFAULT 'dark' CHECK (theme_mode IN ('dark', 'light')),
  total_points INTEGER NOT NULL DEFAULT 0 CHECK (total_points >= 0),
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  notification_prefs JSONB NOT NULL DEFAULT '{
    "approaching_stop": true,
    "arrival_alert": true,
    "departure_alert": true,
    "schedule_change": true,
    "cancellation": true,
    "submission_status": true,
    "seat_update": false,
    "tracking_available": true
  }'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. operators
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.operators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  name_bn TEXT,
  ownership TEXT NOT NULL DEFAULT 'Private' CHECK (ownership IN ('Government', 'Private')),
  contact_numbers TEXT[] NOT NULL DEFAULT '{}',
  address TEXT,
  state_code TEXT NOT NULL DEFAULT 'WB',
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (name, state_code)
);

-- ============================================================================
-- 4. routes
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.routes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_code TEXT NOT NULL UNIQUE,
  route_name TEXT NOT NULL,
  route_name_bn TEXT,
  direction TEXT NOT NULL DEFAULT 'UP' CHECK (direction IN ('UP', 'DOWN', 'CIRCULAR')),
  starting_stop TEXT NOT NULL,
  ending_stop TEXT NOT NULL,
  route_distance_km NUMERIC(8,2) NOT NULL DEFAULT 0 CHECK (route_distance_km >= 0),
  geometry_geojson JSONB, -- GeoJSON LineString coordinates for OpenStreetMap/Leaflet
  alternative_route_ids UUID[] NOT NULL DEFAULT '{}',
  state_code TEXT NOT NULL DEFAULT 'WB',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. buses
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.buses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_name TEXT NOT NULL,
  bus_name_bn TEXT,
  registration_number TEXT NOT NULL UNIQUE,
  operator_id UUID NOT NULL REFERENCES public.operators(id) ON DELETE RESTRICT,
  route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE RESTRICT,
  ownership TEXT NOT NULL DEFAULT 'Private' CHECK (ownership IN ('Government', 'Private')),
  category TEXT NOT NULL CHECK (category IN (
    'Government', 'Private', 'Private Non-AC', 'Private AC',
    'Express', 'Deluxe', 'Mini Bus', 'Local Bus', 'Long Distance'
  )),
  bus_type TEXT NOT NULL DEFAULT 'Non-AC' CHECK (bus_type IN ('AC', 'Non-AC')),
  starting_point TEXT NOT NULL,
  starting_point_bn TEXT,
  destination TEXT NOT NULL,
  destination_bn TEXT,
  departure_time TIME NOT NULL,
  arrival_time TIME NOT NULL,
  total_stops INTEGER NOT NULL DEFAULT 2 CHECK (total_stops >= 2),
  view_count INTEGER NOT NULL DEFAULT 0 CHECK (view_count >= 0),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  last_verified_at TIMESTAMPTZ,
  is_dev_fixture BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. bus_photos
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bus_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  storage_path TEXT NOT NULL,
  public_url TEXT NOT NULL,
  sha256_hash TEXT, -- Deduplication to save free storage quota
  size_kb INTEGER CHECK (size_kb > 0 AND size_kb <= 2048),
  caption TEXT,
  is_primary BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. route_stops
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.route_stops (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL CHECK (stop_order >= 1),
  stop_name TEXT NOT NULL,
  stop_name_bn TEXT,
  city TEXT NOT NULL,
  latitude NUMERIC(9,6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude NUMERIC(9,6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  distance_from_prev_km NUMERIC(7,2) NOT NULL DEFAULT 0 CHECK (distance_from_prev_km >= 0),
  distance_source TEXT NOT NULL DEFAULT 'haversine_adjusted' CHECK (distance_source IN ('road_network', 'haversine_adjusted', 'unknown')),
  dwell_minutes NUMERIC(4,1) NOT NULL DEFAULT 2.0 CHECK (dwell_minutes >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (route_id, stop_order)
);

-- ============================================================================
-- 8. schedules
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.schedules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  route_id UUID NOT NULL REFERENCES public.routes(id) ON DELETE RESTRICT,
  departure_time TIME NOT NULL,
  arrival_time TIME NOT NULL,
  operating_days TEXT[] NOT NULL DEFAULT ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 9. schedule_stop_times (Verified / Original Authoritative Stop Timings)
-- NEVER overwritten by automatic timetable calculation!
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.schedule_stop_times (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id UUID NOT NULL REFERENCES public.schedules(id) ON DELETE CASCADE,
  route_stop_id UUID NOT NULL REFERENCES public.route_stops(id) ON DELETE CASCADE,
  stop_order INTEGER NOT NULL CHECK (stop_order >= 1),
  arrival_time TIME,   -- NULL means missing verified timing
  departure_time TIME, -- NULL means missing verified timing
  timing_label TEXT NOT NULL DEFAULT 'Verified Schedule' CHECK (timing_label IN (
    'Verified Schedule', 'Community Suggested', 'Admin Corrected', 'Time unavailable'
  )),
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  verified_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (schedule_id, route_stop_id)
);

-- ============================================================================
-- 10. timetable_estimates (Stored SEPARATELY from verified schedule_stop_times)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.timetable_estimates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id UUID NOT NULL REFERENCES public.schedules(id) ON DELETE CASCADE,
  route_stop_id UUID NOT NULL REFERENCES public.route_stops(id) ON DELETE CASCADE,
  estimated_arrival_time TIME,
  estimated_departure_time TIME,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0.65 CHECK (confidence BETWEEN 0 AND 1),
  calculation_method TEXT NOT NULL DEFAULT 'anchor_distance_weighted_v1',
  anchor_start_stop_id UUID REFERENCES public.route_stops(id) ON DELETE SET NULL,
  anchor_end_stop_id UUID REFERENCES public.route_stops(id) ON DELETE SET NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (schedule_id, route_stop_id)
);

-- ============================================================================
-- 11. bus_trips (Concrete daily service instances for live tracking & seats)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bus_trips (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  schedule_id UUID NOT NULL REFERENCES public.schedules(id) ON DELETE CASCADE,
  service_date DATE NOT NULL DEFAULT CURRENT_DATE,
  direction TEXT NOT NULL DEFAULT 'UP' CHECK (direction IN ('UP', 'DOWN', 'CIRCULAR')),
  trip_status TEXT NOT NULL DEFAULT 'scheduled' CHECK (trip_status IN (
    'scheduled', 'in_transit', 'delayed', 'completed', 'cancelled'
  )),
  delay_minutes INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (bus_id, schedule_id, service_date, direction)
);

-- ============================================================================
-- 12. journey_sessions (PRIVATE — Passenger live GPS sharing sessions)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.journey_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trip_id UUID NOT NULL REFERENCES public.bus_trips(id) ON DELETE CASCADE,
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  session_token_hash TEXT NOT NULL,
  consent_granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  device_platform TEXT DEFAULT 'android'
);

-- ============================================================================
-- 13. location_reports (PRIVATE — Raw passenger GPS observations, NEVER public)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.location_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID NOT NULL REFERENCES public.journey_sessions(id) ON DELETE CASCADE,
  trip_id UUID NOT NULL REFERENCES public.bus_trips(id) ON DELETE CASCADE,
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  latitude NUMERIC(9,6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude NUMERIC(9,6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_meters NUMERIC(7,2) NOT NULL CHECK (accuracy_meters >= 0),
  speed_mps NUMERIC(6,2),
  heading_deg NUMERIC(5,2) CHECK (heading_deg IS NULL OR heading_deg BETWEEN 0 AND 360),
  validation_status TEXT NOT NULL DEFAULT 'accepted' CHECK (validation_status IN ('accepted', 'rejected_jump', 'rejected_off_route', 'rejected_stale', 'rejected_duplicate')),
  recorded_at TIMESTAMPTZ NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 14. manual_reports (Structured passenger events: arrived, delayed, full, etc.)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.manual_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES public.bus_trips(id) ON DELETE SET NULL,
  route_stop_id UUID REFERENCES public.route_stops(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  report_type TEXT NOT NULL CHECK (report_type IN (
    'arrived_at_stop', 'departed_from_stop', 'currently_at_location',
    'delayed', 'bus_full', 'seats_available', 'cancelled', 'completed_journey'
  )),
  note TEXT,
  delay_minutes INTEGER CHECK (delay_minutes IS NULL OR delay_minutes BETWEEN 0 AND 600),
  latitude NUMERIC(9,6),
  longitude NUMERIC(9,6),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_offline_queued BOOLEAN NOT NULL DEFAULT FALSE,
  original_timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 15. bus_live_positions (PUBLIC — Aggregated, anonymized bus position only)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bus_live_positions (
  bus_id UUID PRIMARY KEY REFERENCES public.buses(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES public.bus_trips(id) ON DELETE SET NULL,
  tracking_status TEXT NOT NULL DEFAULT 'UNAVAILABLE' CHECK (tracking_status IN (
    'LIVE_GPS', 'MANUAL_REPORT', 'PREDICTED', 'UNAVAILABLE'
  )),
  latitude NUMERIC(9,6),
  longitude NUMERIC(9,6),
  speed_kmh NUMERIC(5,1),
  heading_deg NUMERIC(5,1),
  accuracy_meters NUMERIC(7,1),
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 1),
  contributing_passengers INTEGER NOT NULL DEFAULT 0 CHECK (contributing_passengers >= 0),
  next_stop_id UUID REFERENCES public.route_stops(id) ON DELETE SET NULL,
  next_stop_name TEXT,
  next_stop_eta_minutes INTEGER,
  direction_label TEXT,
  source_label TEXT NOT NULL DEFAULT 'Insufficient data',
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 16. seat_capacity (Admin/Operator configured capacity)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.seat_capacity (
  bus_id UUID PRIMARY KEY REFERENCES public.buses(id) ON DELETE CASCADE,
  total_seats INTEGER CHECK (total_seats IS NULL OR total_seats BETWEEN 8 AND 120),
  seating_capacity INTEGER CHECK (seating_capacity IS NULL OR seating_capacity BETWEEN 8 AND 100),
  standing_capacity INTEGER CHECK (standing_capacity IS NULL OR standing_capacity BETWEEN 0 AND 60),
  verified_by_operator BOOLEAN NOT NULL DEFAULT FALSE,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 17. seat_reports (Boarding / deboarding / occupancy feedback with expiry)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.seat_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES public.bus_trips(id) ON DELETE SET NULL,
  route_stop_id UUID REFERENCES public.route_stops(id) ON DELETE SET NULL,
  user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  session_hash TEXT NOT NULL,
  report_kind TEXT NOT NULL CHECK (report_kind IN ('boarding', 'deboarding', 'occupancy_feedback', 'operator_override')),
  delta_seats INTEGER CHECK (delta_seats IS NULL OR delta_seats BETWEEN -60 AND 60),
  reported_level TEXT CHECK (reported_level IS NULL OR reported_level IN (
    'SEATS_LIKELY_AVAILABLE', 'LIMITED_AVAILABILITY', 'NEARLY_FULL', 'CROWDED', 'OCCUPANCY_UNKNOWN'
  )),
  exact_remaining_override INTEGER CHECK (exact_remaining_override IS NULL OR exact_remaining_override >= 0),
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_offline_queued BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '45 minutes')
);

-- ============================================================================
-- 18. occupancy_estimates (Aggregated honest occupancy projection)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.occupancy_estimates (
  bus_id UUID PRIMARY KEY REFERENCES public.buses(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES public.bus_trips(id) ON DELETE SET NULL,
  occupancy_level TEXT NOT NULL DEFAULT 'OCCUPANCY_UNKNOWN' CHECK (occupancy_level IN (
    'SEATS_LIKELY_AVAILABLE', 'LIMITED_AVAILABILITY', 'NEARLY_FULL', 'CROWDED', 'OCCUPANCY_UNKNOWN'
  )),
  estimated_remaining_min INTEGER,
  estimated_remaining_max INTEGER,
  confidence NUMERIC(3,2) NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 1),
  data_source TEXT NOT NULL DEFAULT 'unavailable' CHECK (data_source IN (
    'operator_verified', 'booking_integrated', 'crowd_reports', 'unavailable'
  )),
  active_report_count INTEGER NOT NULL DEFAULT 0,
  last_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 19. bus_submissions (User-registered new buses awaiting admin review)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bus_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submitted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bus_name TEXT NOT NULL,
  registration_number TEXT NOT NULL,
  operator_name TEXT NOT NULL,
  ownership TEXT NOT NULL DEFAULT 'Private' CHECK (ownership IN ('Government', 'Private')),
  starting_point TEXT NOT NULL,
  destination TEXT NOT NULL,
  category TEXT NOT NULL,
  bus_type TEXT NOT NULL DEFAULT 'Non-AC',
  departure_time TIME NOT NULL,
  arrival_time TIME NOT NULL,
  contact_number TEXT,
  seat_capacity INTEGER,
  operating_days TEXT[] NOT NULL DEFAULT ARRAY['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
  photo_url TEXT,
  additional_info TEXT,
  stops_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN (
    'draft', 'submitted', 'pending_review', 'approved', 'rejected', 'needs_correction'
  )),
  duplicate_warning TEXT,
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_note TEXT,
  published_bus_id UUID REFERENCES public.buses(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 20. bus_edit_suggestions (User-proposed corrections preserving old verified data)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bus_edit_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  submitted_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  field_name TEXT NOT NULL CHECK (field_name IN (
    'departure_time', 'arrival_time', 'stop_name', 'missing_stop',
    'contact_number', 'bus_photo', 'route', 'operating_days'
  )),
  previous_value TEXT NOT NULL,
  proposed_value TEXT NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN (
    'draft', 'submitted', 'pending_review', 'approved', 'rejected', 'needs_correction'
  )),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_decision_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);

-- ============================================================================
-- 21. report_votes (Community confirmation / flagging of reports)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.report_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES public.manual_reports(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  vote SMALLINT NOT NULL CHECK (vote IN (-1, 1)),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (report_id, user_id)
);

-- ============================================================================
-- 22. favourites
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.favourites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, bus_id)
);

-- ============================================================================
-- 23. recent_searches
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.recent_searches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  search_tab TEXT NOT NULL CHECK (search_tab IN ('route', 'stoppage', 'bus')),
  from_city TEXT,
  to_city TEXT,
  query_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 24. notifications
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN (
    'approaching_stop', 'arrival_alert', 'departure_alert', 'schedule_change',
    'cancellation', 'submission_status', 'seat_update', 'tracking_available'
  )),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  bus_id UUID REFERENCES public.buses(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 25. contribution_points (Verified rewards with anti-farming reference uniqueness)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.contribution_points (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action_type TEXT NOT NULL CHECK (action_type IN (
    'verified_new_bus', 'verified_missing_stop', 'corrected_timetable',
    'verified_contact', 'reliable_location', 'confirmed_seat_report', 'admin_adjustment'
  )),
  reference_entity_id UUID,
  points INTEGER NOT NULL,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  awarded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, action_type, reference_entity_id)
);

-- ============================================================================
-- 26. admin_audit_logs (Immutable audit trail for all administrative actions)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_email TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  before_state JSONB,
  after_state JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 27. import_jobs (Excel .xlsx & CSV bulk import history & error tracking)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.import_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  file_format TEXT NOT NULL CHECK (file_format IN ('xlsx', 'csv')),
  status TEXT NOT NULL DEFAULT 'validating' CHECK (status IN ('validating', 'importing', 'completed', 'completed_with_errors', 'failed')),
  total_rows INTEGER NOT NULL DEFAULT 0,
  imported_rows INTEGER NOT NULL DEFAULT 0,
  skipped_duplicate_rows INTEGER NOT NULL DEFAULT 0,
  failed_rows INTEGER NOT NULL DEFAULT 0,
  error_report_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- ============================================================================
-- 28. sync_versions (Monotonic delta-sync revision cursor for offline SQLite)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.sync_versions (
  id BIGSERIAL PRIMARY KEY,
  version_number BIGINT NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  entity_id UUID NOT NULL,
  change_type TEXT NOT NULL CHECK (change_type IN ('upsert', 'delete')),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 29. app_settings (Platform configuration, tracking thresholds & quota guards)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY,
  value_json JSONB NOT NULL,
  description TEXT,
  updated_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.app_settings (key, value_json, description) VALUES
  ('tracking_config', '{"intervalSeconds": 15, "maxAccuracyMeters": 60, "staleMinutes": 10, "rawRetentionDays": 7}'::jsonb, 'Passenger GPS validation and retention settings'),
  ('seat_estimation_config', '{"reportExpiryMinutes": 45, "minConfidenceReports": 2, "duplicateWindowMinutes": 10}'::jsonb, 'Crowd seat estimation parameters'),
  ('timetable_engine_config', '{"defaultSpeedKmh": 34, "defaultDwellMinutes": 2, "roadDetourFactor": 1.22}'::jsonb, 'Missing stop timing estimation defaults'),
  ('sync_config', '{"periodicIntervalMinutes": 15, "maxDeltaBatchSize": 250}'::jsonb, 'Offline SQLite incremental delta sync settings'),
  ('quota_thresholds', '{"warnPct": 50, "elevatedPct": 75, "criticalPct": 90, "autoDegradeAtPct": 90, "primaryAdminEmail": "bhaganh143@gmail.com"}'::jsonb, 'Free-first 3-year target quota safeguard settings')
ON CONFLICT (key) DO NOTHING;

-- ============================================================================
-- PERFORMANCE INDEXES
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_buses_route ON public.buses(route_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_buses_operator ON public.buses(operator_id);
CREATE INDEX IF NOT EXISTS idx_buses_cities ON public.buses(lower(starting_point), lower(destination)) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_buses_updated ON public.buses(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_buses_name_trgm ON public.buses USING gin (bus_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_route_stops_route_order ON public.route_stops(route_id, stop_order);
CREATE INDEX IF NOT EXISTS idx_route_stops_name_trgm ON public.route_stops USING gin (stop_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_route_stops_geo ON public.route_stops(latitude, longitude);
CREATE INDEX IF NOT EXISTS idx_schedule_stop_times_sched ON public.schedule_stop_times(schedule_id, stop_order);
CREATE INDEX IF NOT EXISTS idx_location_reports_trip_time ON public.location_reports(trip_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS idx_manual_reports_bus_time ON public.manual_reports(bus_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_seat_reports_bus_exp ON public.seat_reports(bus_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS idx_bus_submissions_user_status ON public.bus_submissions(submitted_by, status);
CREATE INDEX IF NOT EXISTS idx_sync_versions_changed ON public.sync_versions(changed_at DESC);

-- Triggers for automatic updated_at timestamps
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles', 'operators', 'routes', 'buses', 'route_stops',
    'schedules', 'schedule_stop_times', 'bus_trips', 'bus_submissions'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', tbl, tbl);
  END LOOP;
END $$;
