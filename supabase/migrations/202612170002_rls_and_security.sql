-- ============================================================================
-- WHERE IS MY BUS? — Migration 0002: Strict Row Level Security (RLS),
-- Admin Bootstrap (bhaganh143@gmail.com), & Incremental Delta Sync RPC
-- ============================================================================

-- Helper: Check if current authenticated user holds admin or moderator role
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = auth.uid()
      AND p.is_suspended = FALSE
      AND r.code = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.roles r ON r.id = p.role_id
    WHERE p.id = auth.uid()
      AND p.is_suspended = FALSE
      AND r.code IN ('admin', 'moderator')
  );
$$;

-- Automatically create profile on Supabase Auth signup.
-- Bootstraps bhaganh143@gmail.com directly as the primary platform administrator.
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  assigned_role_id UUID;
BEGIN
  IF lower(COALESCE(NEW.email, '')) = 'bhaganh143@gmail.com' THEN
    SELECT id INTO assigned_role_id FROM public.roles WHERE code = 'admin' LIMIT 1;
  ELSE
    SELECT id INTO assigned_role_id FROM public.roles WHERE code = 'passenger' LIMIT 1;
  END IF;

  INSERT INTO public.profiles (id, email, full_name, role_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, NEW.id::text || '@unknown.local'),
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(COALESCE(NEW.email, 'Passenger'), '@', 1)),
    assigned_role_id
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- Enable RLS across ALL 29 tables
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'roles', 'profiles', 'operators', 'routes', 'buses', 'bus_photos',
    'route_stops', 'schedules', 'schedule_stop_times', 'timetable_estimates',
    'bus_trips', 'journey_sessions', 'location_reports', 'manual_reports',
    'bus_live_positions', 'seat_capacity', 'seat_reports', 'occupancy_estimates',
    'bus_submissions', 'bus_edit_suggestions', 'report_votes', 'favourites',
    'recent_searches', 'notifications', 'contribution_points', 'admin_audit_logs',
    'import_jobs', 'sync_versions', 'app_settings'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
  END LOOP;
END $$;

-- ============================================================================
-- PUBLIC DIRECTORY READ POLICIES (Guest browsing allowed without login)
-- ============================================================================
CREATE POLICY "roles_read_all" ON public.roles FOR SELECT USING (TRUE);
CREATE POLICY "operators_read_active" ON public.operators FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "routes_read_active" ON public.routes FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "buses_read_active" ON public.buses FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "bus_photos_read_all" ON public.bus_photos FOR SELECT USING (TRUE);
CREATE POLICY "route_stops_read_active" ON public.route_stops FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "schedules_read_active" ON public.schedules FOR SELECT USING (is_active = TRUE OR public.is_admin());
CREATE POLICY "schedule_stop_times_read_all" ON public.schedule_stop_times FOR SELECT USING (TRUE);
CREATE POLICY "timetable_estimates_read_all" ON public.timetable_estimates FOR SELECT USING (TRUE);
CREATE POLICY "bus_trips_read_all" ON public.bus_trips FOR SELECT USING (TRUE);
CREATE POLICY "bus_live_positions_read_all" ON public.bus_live_positions FOR SELECT USING (TRUE);
CREATE POLICY "seat_capacity_read_all" ON public.seat_capacity FOR SELECT USING (TRUE);
CREATE POLICY "occupancy_estimates_read_all" ON public.occupancy_estimates FOR SELECT USING (TRUE);
CREATE POLICY "sync_versions_read_all" ON public.sync_versions FOR SELECT USING (TRUE);

-- Admin write policies for master directory tables
CREATE POLICY "operators_admin_write" ON public.operators FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "routes_admin_write" ON public.routes FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "buses_admin_write" ON public.buses FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "bus_photos_admin_write" ON public.bus_photos FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "route_stops_admin_write" ON public.route_stops FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "schedules_admin_write" ON public.schedules FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "schedule_stop_times_admin_write" ON public.schedule_stop_times FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "timetable_estimates_admin_write" ON public.timetable_estimates FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "bus_trips_admin_write" ON public.bus_trips FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "bus_live_positions_admin_write" ON public.bus_live_positions FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "seat_capacity_admin_write" ON public.seat_capacity FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "occupancy_estimates_admin_write" ON public.occupancy_estimates FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE POLICY "sync_versions_admin_write" ON public.sync_versions FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ============================================================================
-- PROFILES & USER PERSONAL TABLES
-- ============================================================================
CREATE POLICY "profiles_read_own_or_admin" ON public.profiles
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = id OR public.is_admin());

CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = id)
  WITH CHECK (
    (SELECT auth.uid()) = id
    AND role_id = (SELECT role_id FROM public.profiles WHERE id = (SELECT auth.uid()))
    AND is_suspended = (SELECT is_suspended FROM public.profiles WHERE id = (SELECT auth.uid()))
  );

CREATE POLICY "profiles_admin_all" ON public.profiles
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "favourites_own" ON public.favourites
  FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "recent_searches_own" ON public.recent_searches
  FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "notifications_own_read_update" ON public.notifications
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id OR public.is_admin());
CREATE POLICY "notifications_own_mark_read" ON public.notifications
  FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "notifications_admin_insert" ON public.notifications
  FOR INSERT TO authenticated WITH CHECK (public.is_admin());

CREATE POLICY "contribution_points_own_read" ON public.contribution_points
  FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id OR public.is_admin());
CREATE POLICY "contribution_points_admin_write" ON public.contribution_points
  FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ============================================================================
-- CRITICAL PRIVACY ISOLATION: PASSENGER GPS SESSIONS & RAW LOCATION REPORTS
-- Ordinary users and public callers can NEVER read another passenger's GPS data.
-- ============================================================================
CREATE POLICY "journey_sessions_own_only" ON public.journey_sessions
  FOR ALL TO authenticated USING ((SELECT auth.uid()) = user_id OR public.is_admin())
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "location_reports_insert_own_session" ON public.location_reports
  FOR INSERT TO authenticated WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.journey_sessions js
      WHERE js.id = session_id AND js.user_id = (SELECT auth.uid()) AND js.is_active = TRUE
    )
  );

CREATE POLICY "location_reports_read_own_or_admin_only" ON public.location_reports
  FOR SELECT TO authenticated USING (
    public.is_admin() OR EXISTS (
      SELECT 1 FROM public.journey_sessions js
      WHERE js.id = session_id AND js.user_id = (SELECT auth.uid())
    )
  );

-- ============================================================================
-- COMMUNITY SUBMISSIONS, CORRECTIONS & REPORTS
-- ============================================================================
CREATE POLICY "bus_submissions_read_own_or_staff" ON public.bus_submissions
  FOR SELECT USING (auth.uid() = submitted_by OR public.is_staff());
CREATE POLICY "bus_submissions_insert_authenticated" ON public.bus_submissions
  FOR INSERT WITH CHECK (auth.uid() = submitted_by AND status IN ('draft', 'submitted'));
CREATE POLICY "bus_submissions_update_staff" ON public.bus_submissions
  FOR UPDATE USING (public.is_staff() OR (auth.uid() = submitted_by AND status IN ('draft', 'needs_correction')));

CREATE POLICY "bus_edit_suggestions_read_own_or_staff" ON public.bus_edit_suggestions
  FOR SELECT USING (auth.uid() = submitted_by OR public.is_staff());
CREATE POLICY "bus_edit_suggestions_insert_auth" ON public.bus_edit_suggestions
  FOR INSERT WITH CHECK (auth.uid() = submitted_by AND status = 'pending_review');
CREATE POLICY "bus_edit_suggestions_update_staff" ON public.bus_edit_suggestions
  FOR UPDATE USING (public.is_staff());

CREATE POLICY "manual_reports_read_recent" ON public.manual_reports
  FOR SELECT USING (created_at > NOW() - INTERVAL '24 hours' OR auth.uid() = user_id OR public.is_staff());
CREATE POLICY "manual_reports_insert_auth" ON public.manual_reports
  FOR INSERT WITH CHECK (auth.uid() = user_id AND verified = FALSE);
CREATE POLICY "manual_reports_update_staff" ON public.manual_reports
  FOR UPDATE USING (public.is_staff());

CREATE POLICY "seat_reports_read_active" ON public.seat_reports
  FOR SELECT USING (expires_at > NOW() OR public.is_staff());
CREATE POLICY "seat_reports_insert_auth" ON public.seat_reports
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL AND (user_id IS NULL OR user_id = auth.uid()));

CREATE POLICY "report_votes_read_all" ON public.report_votes FOR SELECT USING (TRUE);
CREATE POLICY "report_votes_write_own" ON public.report_votes
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ============================================================================
-- ADMIN-ONLY GOVERNANCE TABLES
-- ============================================================================
CREATE POLICY "admin_audit_logs_admin_only" ON public.admin_audit_logs
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "import_jobs_admin_only" ON public.import_jobs
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "app_settings_public_read_safe" ON public.app_settings
  FOR SELECT USING (key IN ('tracking_config', 'seat_estimation_config', 'timetable_engine_config', 'sync_config'));
CREATE POLICY "app_settings_admin_all" ON public.app_settings
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- ============================================================================
-- INCREMENTAL DELTA SYNC RPC (Powers 15-min Android WorkManager Sync)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_sync_changes(since_ts TIMESTAMPTZ DEFAULT '1970-01-01T00:00:00Z')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  latest_ver BIGINT;
BEGIN
  SELECT COALESCE(MAX(version_number), 1) INTO latest_ver FROM public.sync_versions;

  RETURN jsonb_build_object(
    'serverTime', NOW(),
    'currentVersion', latest_ver,
    'buses', COALESCE((
      SELECT jsonb_agg(b)
      FROM public.buses b
      WHERE b.updated_at > since_ts AND b.is_active = TRUE
    ), '[]'::jsonb),
    'removedBusIds', COALESCE((
      SELECT jsonb_agg(b.id)
      FROM public.buses b
      WHERE b.updated_at > since_ts AND (b.is_active = FALSE OR b.deleted_at IS NOT NULL)
    ), '[]'::jsonb),
    'routes', COALESCE((
      SELECT jsonb_agg(r)
      FROM public.routes r
      WHERE r.updated_at > since_ts AND r.is_active = TRUE
    ), '[]'::jsonb),
    'stops', COALESCE((
      SELECT jsonb_agg(s)
      FROM public.route_stops s
      WHERE s.updated_at > since_ts AND s.is_active = TRUE
    ), '[]'::jsonb),
    'schedules', COALESCE((
      SELECT jsonb_agg(sc)
      FROM public.schedules sc
      WHERE sc.updated_at > since_ts AND sc.is_active = TRUE
    ), '[]'::jsonb),
    'stopTimes', COALESCE((
      SELECT jsonb_agg(st)
      FROM public.schedule_stop_times st
      WHERE st.updated_at > since_ts
    ), '[]'::jsonb),
    'estimates', COALESCE((
      SELECT jsonb_agg(te)
      FROM public.timetable_estimates te
      WHERE te.computed_at > since_ts
    ), '[]'::jsonb)
  );
END;
$$;
