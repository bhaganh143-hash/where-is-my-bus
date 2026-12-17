-- ============================================================================
-- WHERE IS MY BUS? — Migration 0003: Data Retention, Quota Protection &
-- Anti-Farming Contribution Points Triggers
-- ============================================================================

-- Purge raw passenger GPS observations older than retention window (default 7 days)
-- Keeps Supabase free-tier database storage compact while protecting user privacy.
CREATE OR REPLACE FUNCTION public.purge_expired_raw_telemetry(retention_days INTEGER DEFAULT 7)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  deleted_locations INTEGER;
  deleted_seat_reports INTEGER;
BEGIN
  DELETE FROM public.location_reports
  WHERE received_at < NOW() - make_interval(days => GREATEST(1, retention_days));
  GET DIAGNOSTICS deleted_locations = ROW_COUNT;

  DELETE FROM public.seat_reports
  WHERE expires_at < NOW() - INTERVAL '24 hours';
  GET DIAGNOSTICS deleted_seat_reports = ROW_COUNT;

  RETURN jsonb_build_object(
    'purgedLocationReports', deleted_locations,
    'purgedSeatReports', deleted_seat_reports,
    'ranAt', NOW()
  );
END;
$$;

-- Recompute user total_points strictly from verified contribution_points
CREATE OR REPLACE FUNCTION public.sync_profile_points()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_user UUID;
BEGIN
  target_user := COALESCE(NEW.user_id, OLD.user_id);
  UPDATE public.profiles
  SET total_points = COALESCE((
    SELECT SUM(points)
    FROM public.contribution_points
    WHERE user_id = target_user AND verified = TRUE
  ), 0)
  WHERE id = target_user;
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_points ON public.contribution_points;
CREATE TRIGGER trg_sync_profile_points
  AFTER INSERT OR UPDATE OR DELETE ON public.contribution_points
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_points();

-- Increment monotonic sync_versions whenever a bus or schedule changes
CREATE OR REPLACE FUNCTION public.bump_sync_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  next_ver BIGINT;
BEGIN
  SELECT COALESCE(MAX(version_number), 0) + 1 INTO next_ver FROM public.sync_versions;
  INSERT INTO public.sync_versions (version_number, entity_type, entity_id, change_type)
  VALUES (
    next_ver,
    TG_TABLE_NAME,
    COALESCE(NEW.id, OLD.id),
    CASE WHEN TG_OP = 'DELETE' THEN 'delete' ELSE 'upsert' END
  );
  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_buses_sync_ver ON public.buses;
CREATE TRIGGER trg_buses_sync_ver
  AFTER INSERT OR UPDATE OR DELETE ON public.buses
  FOR EACH ROW EXECUTE FUNCTION public.bump_sync_version();

DROP TRIGGER IF EXISTS trg_schedules_sync_ver ON public.schedules;
CREATE TRIGGER trg_schedules_sync_ver
  AFTER INSERT OR UPDATE OR DELETE ON public.schedules
  FOR EACH ROW EXECUTE FUNCTION public.bump_sync_version();

-- Safe account deletion RPC (GDPR / India DPDP compliance)
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  DELETE FROM public.journey_sessions WHERE user_id = (SELECT auth.uid());
  DELETE FROM public.favourites WHERE user_id = (SELECT auth.uid());
  DELETE FROM public.recent_searches WHERE user_id = (SELECT auth.uid());
  DELETE FROM public.notifications WHERE user_id = (SELECT auth.uid());
  DELETE FROM public.profiles WHERE id = (SELECT auth.uid());
END;
$$;

-- Restrict privileged maintenance RPC strictly to service_role (never callable by PUBLIC/anon)
REVOKE ALL ON FUNCTION public.purge_expired_raw_telemetry(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.purge_expired_raw_telemetry(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;
