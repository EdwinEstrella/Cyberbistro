-- ============================================================
-- app_release_policy test suite
-- Runs against plain PostgreSQL 16 (psql -v ON_ERROR_STOP=1)
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated;
  END IF;
END $$;

GRANT USAGE ON SCHEMA public TO anon, authenticated;

\i supabase/migrations/20261207120000_app_release_policy.sql

-- Re-running the migration is safe and keeps the single row.
\i supabase/migrations/20261207120000_app_release_policy.sql

DO $$
BEGIN
  IF (SELECT count(*) FROM public.app_release_policy) <> 1 THEN
    RAISE EXCEPTION 'expected exactly one policy row';
  END IF;
  IF (SELECT min_desktop_version FROM public.app_release_policy) <> '0.0.0' THEN
    RAISE EXCEPTION 'default minimum must be 0.0.0 (nobody forced)';
  END IF;
END $$;

-- A second row is impossible (id is a true-only primary key).
DO $$
BEGIN
  BEGIN
    INSERT INTO public.app_release_policy (id) VALUES (false);
    RAISE EXCEPTION 'a second policy row was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- Only x.y.z versions are accepted.
DO $$
BEGIN
  BEGIN
    UPDATE public.app_release_policy SET min_desktop_version = '12.1';
    RAISE EXCEPTION 'an invalid version was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- updated_at moves on update.
UPDATE public.app_release_policy SET updated_at = '2000-01-01', min_desktop_version = '12.1.61';
DO $$
BEGIN
  IF (SELECT updated_at FROM public.app_release_policy) < now() - interval '1 minute' THEN
    RAISE EXCEPTION 'updated_at was not refreshed by the trigger';
  END IF;
END $$;

-- Clients can read the policy...
SET ROLE anon;
DO $$
BEGIN
  IF (SELECT min_desktop_version FROM public.app_release_policy) <> '12.1.61' THEN
    RAISE EXCEPTION 'anon cannot read the policy';
  END IF;
END $$;
RESET ROLE;

-- ...but never change it.
SET ROLE authenticated;
DO $$
BEGIN
  BEGIN
    UPDATE public.app_release_policy SET min_desktop_version = '0.0.0';
    RAISE EXCEPTION 'authenticated was able to update the policy';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

SET ROLE anon;
DO $$
BEGIN
  BEGIN
    DELETE FROM public.app_release_policy;
    RAISE EXCEPTION 'anon was able to delete the policy';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

\echo 'app_release_policy tests passed'
