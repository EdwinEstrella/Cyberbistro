-- Cloud-controlled minimum desktop version.
-- Desktop installs below min_desktop_version must update: they keep working while the update
-- downloads, then a non-dismissable popup requires installing it. Raised only for critical
-- releases. Single row; readable by every client (the check runs before login too);
-- changed only through SQL / the dashboard (no client write policy).

CREATE TABLE IF NOT EXISTS public.app_release_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  min_desktop_version text NOT NULL DEFAULT '0.0.0'
    CHECK (min_desktop_version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.app_release_policy IS
  'Single-row release policy. Desktop installs below min_desktop_version are forced to update.';

INSERT INTO public.app_release_policy (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.app_release_policy_touch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS app_release_policy_touch ON public.app_release_policy;
CREATE TRIGGER app_release_policy_touch
  BEFORE UPDATE ON public.app_release_policy
  FOR EACH ROW EXECUTE FUNCTION public.app_release_policy_touch();

ALTER TABLE public.app_release_policy ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS app_release_policy_read ON public.app_release_policy;
CREATE POLICY app_release_policy_read ON public.app_release_policy
  FOR SELECT TO anon, authenticated
  USING (true);

REVOKE ALL ON public.app_release_policy FROM anon, authenticated;
GRANT SELECT ON public.app_release_policy TO anon, authenticated;
