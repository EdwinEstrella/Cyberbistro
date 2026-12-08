-- ============================================================
-- Tenant user sales access test suite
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
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role;
  END IF;
END $$;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE OR REPLACE FUNCTION public.cyberbistro_auth_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('test.auth_uid', true), '')::uuid;
$$;

CREATE OR REPLACE FUNCTION public.cyberbistro_auth_email()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('test.auth_email', true), '');
$$;

CREATE TABLE IF NOT EXISTS public.cyberbistro_super_admins (
  auth_user_id uuid PRIMARY KEY,
  email text
);

CREATE OR REPLACE FUNCTION public.cyberbistro_is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.cyberbistro_super_admins sa
    WHERE sa.auth_user_id = public.cyberbistro_auth_user_id()
  );
$$;

CREATE TABLE IF NOT EXISTS public.tenant_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  email text NOT NULL,
  rol text NOT NULL,
  nombre text,
  activo boolean DEFAULT true,
  auth_user_id uuid
);

-- Stubs needed by cloudix_resolve_tenant_memberships (recreated by the migration).
CREATE OR REPLACE FUNCTION public.cloudix_auth_user_id()
RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT public.cyberbistro_auth_user_id(); $$;

CREATE OR REPLACE FUNCTION public.cloudix_auth_email()
RETURNS text LANGUAGE sql STABLE AS $$ SELECT public.cyberbistro_auth_email(); $$;

CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY,
  plan text,
  activa boolean DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.sucursales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  activa boolean DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.tenant_user_sucursales (
  tenant_user_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  sucursal_id uuid NOT NULL
);

-- Pre-existing definition, so the migration's DROP + CREATE path is exercised.
CREATE OR REPLACE FUNCTION public.cloudix_resolve_tenant_memberships()
RETURNS TABLE(tenant_id uuid, email text, rol text, nombre text, plan text, allowed_branch_ids uuid[], default_branch_id uuid)
LANGUAGE sql STABLE AS $$ SELECT NULL::uuid, NULL::text, NULL::text, NULL::text, NULL::text, NULL::uuid[], NULL::uuid WHERE false; $$;

\i supabase/migrations/20261208150000_tenant_user_sales_access.sql

CREATE OR REPLACE FUNCTION test_assert(p_cond boolean, p_msg text)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF NOT p_cond THEN
    RAISE EXCEPTION 'TEST ASSERTION FAILED: %', p_msg;
  END IF;
END;
$$;

DO $$
DECLARE
  v_tenant uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_contador uuid := gen_random_uuid();
  v_contador_id uuid;
  v_caught boolean := false;
BEGIN
  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'admin-update@test.local', 'admin', true, v_admin);

  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'contador-update@test.local', 'contabilidad', true, v_contador)
  RETURNING id INTO v_contador_id;

  PERFORM set_config('test.auth_uid', v_admin::text, true);

  BEGIN
    UPDATE public.tenant_users
    SET sales_access_granted = true
    WHERE id = v_contador_id;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN
      v_caught := true;
    END IF;
  END;

  PERFORM test_assert(v_caught, 'business admin cannot set sales_access_granted on UPDATE');
  PERFORM test_assert(
    (SELECT sales_access_granted FROM public.tenant_users WHERE id = v_contador_id) IS FALSE,
    'sales_access_granted stays false after blocked UPDATE'
  );

  v_caught := false;
  BEGIN
    INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id, sales_access_granted)
    VALUES (v_tenant, 'contador-insert@test.local', 'contabilidad', true, gen_random_uuid(), true);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN
      v_caught := true;
    END IF;
  END;

  PERFORM test_assert(v_caught, 'business admin cannot set sales_access_granted on INSERT');
END $$;

DO $$
DECLARE
  v_tenant uuid := gen_random_uuid();
  v_super uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_contador uuid := gen_random_uuid();
  v_contador_other uuid := gen_random_uuid();
  v_cajera uuid := gen_random_uuid();
  v_contador_id uuid;
  v_granted boolean;
BEGIN
  INSERT INTO public.cyberbistro_super_admins (auth_user_id, email)
  VALUES (v_super, 'super-grant@test.local');

  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'admin-grant@test.local', 'admin', true, v_admin);

  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'contador-grant@test.local', 'contabilidad', true, v_contador)
  RETURNING id INTO v_contador_id;

  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'contador-other@test.local', 'contabilidad', true, v_contador_other);

  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'cajera-grant@test.local', 'cajera', true, v_cajera);

  PERFORM set_config('test.auth_uid', v_super::text, true);
  SELECT r.sales_access_granted INTO v_granted
  FROM public.cloudix_super_admin_set_sales_access(v_contador_id, true) r;

  PERFORM test_assert(v_granted IS TRUE, 'super admin RPC grants sales access');
  PERFORM test_assert(
    (SELECT sales_access_granted FROM public.tenant_users WHERE id = v_contador_id) IS TRUE,
    'super admin RPC persists the grant'
  );

  PERFORM set_config('test.auth_uid', v_contador::text, true);
  PERFORM test_assert(
    public.cyberbistro_has_tenant_role(v_tenant, ARRAY['admin', 'cajera']),
    'granted contador passes admin+cajera role check'
  );
  PERFORM test_assert(
    public.cyberbistro_has_tenant_role(v_tenant, ARRAY['cajera']),
    'granted contador passes cajera role check'
  );
  PERFORM test_assert(
    NOT public.cyberbistro_has_tenant_role(v_tenant, ARRAY['admin']),
    'granted contador does not pass a non-sales role check'
  );

  INSERT INTO public.tenants (id, plan, activa) VALUES (v_tenant, 'basico', true);
  PERFORM test_assert(
    (SELECT m.sales_access_granted FROM public.cloudix_resolve_tenant_memberships() m) IS TRUE,
    'membership RPC exposes the grant to the granted contador session'
  );

  PERFORM set_config('test.auth_uid', v_contador_other::text, true);
  PERFORM test_assert(
    (SELECT m.sales_access_granted FROM public.cloudix_resolve_tenant_memberships() m) IS FALSE,
    'membership RPC reports no grant for another contador'
  );
  PERFORM test_assert(
    NOT public.cyberbistro_has_tenant_role(v_tenant, ARRAY['admin', 'cajera']),
    'non-granted contador is denied sales role checks'
  );

  PERFORM set_config('test.auth_uid', v_cajera::text, true);
  PERFORM test_assert(
    public.cyberbistro_has_tenant_role(v_tenant, ARRAY['cajera']),
    'cajera role check is unchanged'
  );

  PERFORM set_config('test.auth_uid', v_admin::text, true);
  UPDATE public.tenant_users
  SET rol = 'mesero'
  WHERE id = v_contador_id;

  PERFORM test_assert(
    (SELECT sales_access_granted FROM public.tenant_users WHERE id = v_contador_id) IS FALSE,
    'changing rol away from contabilidad clears the grant'
  );
END $$;

DO $$
DECLARE
  v_tenant uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_contador uuid := gen_random_uuid();
  v_contador_id uuid;
  v_caught boolean := false;
BEGIN
  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'admin-rpc@test.local', 'admin', true, v_admin);

  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'contador-rpc@test.local', 'contabilidad', true, v_contador)
  RETURNING id INTO v_contador_id;

  PERFORM set_config('test.auth_uid', v_admin::text, true);

  BEGIN
    PERFORM public.cloudix_super_admin_set_sales_access(v_contador_id, true);
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = '42501' THEN
      v_caught := true;
    END IF;
  END;

  PERFORM test_assert(v_caught, 'RPC refuses a non-super-admin caller with 42501');
END $$;

DO $$
DECLARE
  v_tenant uuid := gen_random_uuid();
  v_super uuid := gen_random_uuid();
  v_cajera uuid := gen_random_uuid();
  v_cajera_id uuid;
  v_caught boolean := false;
BEGIN
  INSERT INTO public.cyberbistro_super_admins (auth_user_id, email)
  VALUES (v_super, 'super-target@test.local');

  INSERT INTO public.tenant_users (tenant_id, email, rol, activo, auth_user_id)
  VALUES (v_tenant, 'cajera-target@test.local', 'cajera', true, v_cajera)
  RETURNING id INTO v_cajera_id;

  PERFORM set_config('test.auth_uid', v_super::text, true);

  BEGIN
    PERFORM public.cloudix_super_admin_set_sales_access(v_cajera_id, true);
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;

  PERFORM test_assert(v_caught, 'RPC refuses a non-contabilidad target');
END $$;

DO $$
DECLARE
  v_tenant uuid := gen_random_uuid();
  v_super uuid := gen_random_uuid();
  v_missing_id uuid := gen_random_uuid();
  v_caught boolean := false;
BEGIN
  INSERT INTO public.cyberbistro_super_admins (auth_user_id, email)
  VALUES (v_super, 'super-missing@test.local');

  PERFORM set_config('test.auth_uid', v_super::text, true);

  BEGIN
    PERFORM public.cloudix_super_admin_set_sales_access(v_missing_id, true);
  EXCEPTION WHEN OTHERS THEN
    v_caught := true;
  END;

  PERFORM test_assert(v_caught, 'RPC refuses a missing tenant user');
END $$;

SELECT 'tenant_user_sales_access tests passed' AS result;
