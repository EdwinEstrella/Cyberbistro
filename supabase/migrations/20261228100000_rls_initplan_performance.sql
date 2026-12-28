-- RLS performance: evaluate the caller's permissions once per statement instead of once per row.
--
-- The policies called SECURITY DEFINER helpers with the row's tenant_id/sucursal_id, so reading
-- 1000 invoices ran thousands of permission lookups (613 ms with RLS vs 3.5 ms without).
-- The helpers below take no row data, so wrapping them in (SELECT ...) makes Postgres run them
-- once as an InitPlan. WHO CAN SEE WHAT DOES NOT CHANGE: only the evaluation strategy does.
-- https://supabase.com/docs/guides/database/postgres/row-level-security#rls-performance-recommendations
--
-- Every rewritten policy keeps its name, command and roles. The original text is stored in
-- cloudix_private.rls_policy_backup; SELECT cloudix_private.restore_rls_policies() reverts it.

SET LOCAL lock_timeout = '5s';
SET LOCAL search_path = public, pg_catalog;

-- Not exposed through PostgREST. Policies run as the caller, so callers need USAGE.
CREATE SCHEMA IF NOT EXISTS cloudix_private;
REVOKE ALL ON SCHEMA cloudix_private FROM PUBLIC;
GRANT USAGE ON SCHEMA cloudix_private TO anon, authenticated, service_role;

-- Tenants where the caller is an active member with one of p_roles.
-- Mirrors cyberbistro_has_tenant_role(), including accountants with sales access.
CREATE OR REPLACE FUNCTION cloudix_private.role_tenant_ids(p_roles text[])
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(DISTINCT tu.tenant_id), '{}'::uuid[])
  FROM public.tenant_users tu
  WHERE tu.activo IS TRUE
    AND (tu.auth_user_id = public.cyberbistro_auth_user_id()
      OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), ''))))
    AND (tu.rol = ANY (p_roles)
      OR (tu.rol = 'contabilidad' AND tu.sales_access_granted IS TRUE
        AND p_roles && ARRAY['cajera','cajero','ventas','vender','vendedor']::text[]));
$$;

-- Tenants where the caller is an active member, whatever the role.
CREATE OR REPLACE FUNCTION cloudix_private.member_tenant_ids()
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(array_agg(DISTINCT tu.tenant_id), '{}'::uuid[])
  FROM public.tenant_users tu
  WHERE tu.activo IS TRUE
    AND (tu.auth_user_id = public.cyberbistro_auth_user_id()
      OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), ''))));
$$;

-- Branches explicitly granted to the caller. Mirrors cyberbistro_can_access_branch().
CREATE OR REPLACE FUNCTION cloudix_private.granted_branches()
RETURNS TABLE (tenant_id uuid, sucursal_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT tus.tenant_id, tus.sucursal_id
  FROM public.tenant_users tu
  JOIN public.tenant_user_sucursales tus
    ON tus.tenant_user_id = tu.id AND tus.tenant_id = tu.tenant_id
  WHERE tu.activo IS TRUE
    AND (tu.auth_user_id = public.cyberbistro_auth_user_id()
      OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), ''))));
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA cloudix_private FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cloudix_private.role_tenant_ids(text[]) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION cloudix_private.member_tenant_ids() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION cloudix_private.granted_branches() TO anon, authenticated, service_role;

CREATE TABLE IF NOT EXISTS cloudix_private.rls_policy_backup (
  table_name name NOT NULL,
  policy_name name NOT NULL,
  using_expr text,
  check_expr text,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (table_name, policy_name)
);
REVOKE ALL ON cloudix_private.rls_policy_backup FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION cloudix_private.rewrite_rls_expression(p_expr text, p_table name)
RETURNS text
LANGUAGE plpgsql IMMUTABLE
SET search_path = 'pg_catalog'
AS $$
DECLARE
  v text := p_expr;
  v_member text := '(tenant_id = ANY ((SELECT cloudix_private.member_tenant_ids())::uuid[]))';
  v_admin text := '(tenant_id = ANY ((SELECT cloudix_private.role_tenant_ids(ARRAY[''admin''::text]))::uuid[]))';
  v_tail text := '\(\(tu\.auth_user_id = cloudix_auth_user_id\(\)\) OR \(\(tu\.auth_user_id IS NULL\) AND \(lower\(tu\.email\) = lower\(cloudix_auth_email\(\){8}';
  v_head text;
BEGIN
  IF v IS NULL THEN RETURN NULL; END IF;

  -- EXISTS (SELECT 1 FROM tenant_users ...) membership checks, any role and admin only.
  v_head := '\(EXISTS \( SELECT 1\s+FROM tenant_users tu\s+WHERE \(\(tu\.tenant_id = ' || p_table || '\.tenant_id\) AND \(tu\.activo IS TRUE\) AND ';
  v := regexp_replace(v, v_head || v_tail, v_member, 'g');
  v := regexp_replace(v, v_head || '\(tu\.rol = ''admin''::text\) AND ' || v_tail, v_admin, 'g');

  v := regexp_replace(v, 'cyberbistro_has_tenant_role\(tenant_id, (ARRAY\[[^]]*\])\)',
    '((SELECT public.cyberbistro_is_super_admin()) OR (tenant_id = ANY ((SELECT cloudix_private.role_tenant_ids(\1))::uuid[])))', 'g');

  v := regexp_replace(v, 'cloudix_branch_grant_required\(tenant_id, sucursal_id\)',
    '((SELECT public.cyberbistro_is_super_admin()) OR ' || v_admin
    || ' OR ((sucursal_id IS NULL) AND ' || v_member || ')'
    || ' OR ((tenant_id, sucursal_id) IN (SELECT g.tenant_id, g.sucursal_id FROM cloudix_private.granted_branches() g)))', 'g');

  v := regexp_replace(v, 'ANY \(cyberbistro_current_admin_tenant_ids\(\)\)',
    'ANY ((SELECT public.cyberbistro_current_admin_tenant_ids())::uuid[])', 'g');
  v := regexp_replace(v, '(?<!SELECT )(?<!SELECT public\.)\mcloudix_is_super_admin\(\)', '(SELECT public.cloudix_is_super_admin())', 'g');
  RETURN v;
END;
$$;

DO $$
DECLARE
  p record;
  v_using text;
  v_check text;
  v_count integer := 0;
BEGIN
  FOR p IN SELECT tablename, policyname, qual, with_check FROM pg_policies WHERE schemaname = 'public' ORDER BY 1, 2 LOOP
    v_using := cloudix_private.rewrite_rls_expression(p.qual, p.tablename);
    v_check := cloudix_private.rewrite_rls_expression(p.with_check, p.tablename);
    CONTINUE WHEN v_using IS NOT DISTINCT FROM p.qual AND v_check IS NOT DISTINCT FROM p.with_check;

    INSERT INTO cloudix_private.rls_policy_backup (table_name, policy_name, using_expr, check_expr)
    VALUES (p.tablename, p.policyname, p.qual, p.with_check)
    ON CONFLICT (table_name, policy_name) DO NOTHING;

    EXECUTE format('ALTER POLICY %I ON public.%I', p.policyname, p.tablename)
      || CASE WHEN v_using IS NULL THEN '' ELSE ' USING (' || v_using || ')' END
      || CASE WHEN v_check IS NULL THEN '' ELSE ' WITH CHECK (' || v_check || ')' END;
    v_count := v_count + 1;
  END LOOP;
  RAISE NOTICE 'RLS policies rewritten: %', v_count;
  SELECT count(*) INTO v_count FROM pg_policies WHERE schemaname = 'public'
    AND COALESCE(qual, '') || COALESCE(with_check, '') ~ '(cyberbistro_has_tenant_role\(tenant_id|cloudix_branch_grant_required\(tenant_id|FROM tenant_users tu)';
  IF v_count > 0 THEN RAISE WARNING '% policies kept their per-row checks (unrecognised shape)', v_count; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION cloudix_private.restore_rls_policies()
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE p record; v_count integer := 0;
BEGIN
  FOR p IN SELECT * FROM cloudix_private.rls_policy_backup LOOP
    EXECUTE format('ALTER POLICY %I ON public.%I', p.policy_name, p.table_name)
      || CASE WHEN p.using_expr IS NULL THEN '' ELSE ' USING (' || p.using_expr || ')' END
      || CASE WHEN p.check_expr IS NULL THEN '' ELSE ' WITH CHECK (' || p.check_expr || ')' END;
    v_count := v_count + 1;
  END LOOP;
  DELETE FROM cloudix_private.rls_policy_backup;
  RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION cloudix_private.restore_rls_policies() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION cloudix_private.rewrite_rls_expression(text, name) FROM PUBLIC, anon, authenticated;

-- Indexes for the screens' real access paths.
CREATE INDEX IF NOT EXISTS facturas_tenant_created_idx ON public.facturas (tenant_id, created_at DESC);
-- Also makes max(numero_factura) in cloudix_reserve_invoice_numbers_v2 a single index probe.
CREATE INDEX IF NOT EXISTS facturas_tenant_numero_idx ON public.facturas (tenant_id, numero_factura DESC);
CREATE INDEX IF NOT EXISTS consumos_open_table_idx ON public.consumos (tenant_id, mesa_numero) WHERE estado <> 'pagado';
CREATE INDEX IF NOT EXISTS comandas_tenant_created_idx ON public.comandas (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS tenant_users_pending_email_idx ON public.tenant_users (lower(email)) WHERE auth_user_id IS NULL;

NOTIFY pgrst, 'reload schema';
