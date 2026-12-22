CREATE TABLE IF NOT EXISTS public.app_device_sessions (
  device_id TEXT PRIMARY KEY,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_user_email TEXT DEFAULT '',
  last_user_role TEXT DEFAULT 'NONE',
  auth_source TEXT DEFAULT '',
  device_type TEXT NOT NULL DEFAULT 'Desktop',
  os_name TEXT NOT NULL DEFAULT '',
  browser_name TEXT NOT NULL DEFAULT '',
  viewport TEXT NOT NULL DEFAULT '',
  timezone TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT '',
  runtime_env TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  visit_count INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS public.app_activity_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  device_id TEXT NOT NULL REFERENCES public.app_device_sessions(device_id) ON DELETE CASCADE,
  user_email TEXT DEFAULT '',
  user_role TEXT DEFAULT 'NONE',
  page_name TEXT NOT NULL DEFAULT '',
  action_type TEXT NOT NULL DEFAULT '',
  target_id TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'SUCCESS',
  details TEXT DEFAULT '',
  runtime_env TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_app_device_sessions_last_seen
  ON public.app_device_sessions (last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_activity_logs_created_at
  ON public.app_activity_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_activity_logs_device_id
  ON public.app_activity_logs (device_id, created_at DESC);

ALTER TABLE public.app_device_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_activity_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.app_device_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.app_activity_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.app_device_sessions TO service_role;
GRANT SELECT, INSERT ON TABLE public.app_activity_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.app_activity_logs_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.bump_device_visit_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  IF NEW.last_seen_at IS DISTINCT FROM OLD.last_seen_at THEN
    NEW.visit_count := COALESCE(OLD.visit_count, 1) + 1;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.bump_device_visit_count() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_bump_device_visit_count ON public.app_device_sessions;
CREATE TRIGGER trg_bump_device_visit_count
  BEFORE UPDATE ON public.app_device_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.bump_device_visit_count();
