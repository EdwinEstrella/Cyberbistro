ALTER TABLE public.tenant_users
  ADD COLUMN IF NOT EXISTS sales_access_granted boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.tenant_users.sales_access_granted IS
  'Super-admin-only grant that lets an accounting (contabilidad) user perform sales operations. Forced false for every other role.';

CREATE OR REPLACE FUNCTION public.cyberbistro_guard_tenant_user_sales_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_value_changed boolean;
BEGIN
  IF NEW.rol IS DISTINCT FROM 'contabilidad' THEN
    NEW.sales_access_granted := false;
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    v_value_changed := NEW.sales_access_granted IS TRUE;
  ELSE
    v_value_changed := NEW.sales_access_granted IS DISTINCT FROM OLD.sales_access_granted;
  END IF;

  IF v_value_changed
    AND (
      public.cyberbistro_auth_user_id() IS NOT NULL
      OR COALESCE(public.cyberbistro_auth_email(), '') <> ''
    )
    AND NOT public.cyberbistro_is_super_admin() THEN
    RAISE EXCEPTION 'Only the platform super admin can change sales access for an accounting user'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_tenant_user_sales_access ON public.tenant_users;
CREATE TRIGGER trg_guard_tenant_user_sales_access
  BEFORE INSERT OR UPDATE ON public.tenant_users
  FOR EACH ROW
  EXECUTE FUNCTION public.cyberbistro_guard_tenant_user_sales_access();

CREATE OR REPLACE FUNCTION public.cyberbistro_has_tenant_role(p_tenant_id uuid, p_roles text[])
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT public.cyberbistro_is_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = p_tenant_id
        AND tu.activo IS TRUE
        AND tu.rol = ANY(p_roles)
        AND (
          tu.auth_user_id = public.cyberbistro_auth_user_id()
          OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), '')))
        )
    )
    OR EXISTS (
      SELECT 1 FROM public.tenant_users tu
      WHERE tu.tenant_id = p_tenant_id
        AND tu.activo IS TRUE
        AND tu.rol = 'contabilidad'
        AND tu.sales_access_granted IS TRUE
        AND (
          tu.auth_user_id = public.cyberbistro_auth_user_id()
          OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), '')))
        )
        AND p_roles && ARRAY['cajera','cajero','ventas','vender','vendedor']::text[]
    );
$function$;

CREATE OR REPLACE FUNCTION public.cloudix_super_admin_set_sales_access(
  p_tenant_user_id uuid,
  p_granted boolean
)
RETURNS public.tenant_users
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_row public.tenant_users%ROWTYPE;
BEGIN
  IF NOT public.cyberbistro_is_super_admin() THEN
    RAISE EXCEPTION 'Only the platform super admin can change sales access'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row
  FROM public.tenant_users
  WHERE id = p_tenant_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tenant user not found';
  END IF;

  IF v_row.rol IS DISTINCT FROM 'contabilidad' THEN
    RAISE EXCEPTION 'Sales access can only be granted to accounting (contabilidad) users';
  END IF;

  UPDATE public.tenant_users
  SET sales_access_granted = COALESCE(p_granted, false)
  WHERE id = p_tenant_user_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- The client resolves its session through this RPC, so it must expose the grant.
-- Adding an output column changes the return type, which CREATE OR REPLACE cannot do.
-- Body is the live production definition plus the trailing sales_access_granted column.
DROP FUNCTION IF EXISTS public.cloudix_resolve_tenant_memberships();

CREATE FUNCTION public.cloudix_resolve_tenant_memberships()
 RETURNS TABLE(tenant_id uuid, email text, rol text, nombre text, plan text, allowed_branch_ids uuid[], default_branch_id uuid, sales_access_granted boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT tu.tenant_id, tu.email, tu.rol, tu.nombre, COALESCE(t.plan, 'basico'),
    CASE WHEN tu.rol = 'admin' THEN ARRAY(
      SELECT s.id FROM public.sucursales s WHERE s.tenant_id = tu.tenant_id AND s.activa IS TRUE ORDER BY s.id
    ) ELSE ARRAY(
      SELECT tus.sucursal_id FROM public.tenant_user_sucursales tus
      JOIN public.sucursales s ON s.id = tus.sucursal_id AND s.tenant_id = tus.tenant_id
      WHERE tus.tenant_user_id = tu.id AND tus.tenant_id = tu.tenant_id AND s.activa IS TRUE ORDER BY tus.sucursal_id
    ) END,
    CASE WHEN tu.rol = 'admin' THEN (
      SELECT s.id FROM public.sucursales s WHERE s.tenant_id = tu.tenant_id AND s.activa IS TRUE ORDER BY s.id LIMIT 1
    ) ELSE (
      SELECT tus.sucursal_id FROM public.tenant_user_sucursales tus
      JOIN public.sucursales s ON s.id = tus.sucursal_id AND s.tenant_id = tus.tenant_id
      WHERE tus.tenant_user_id = tu.id AND tus.tenant_id = tu.tenant_id AND s.activa IS TRUE ORDER BY tus.sucursal_id LIMIT 1
    ) END,
    tu.sales_access_granted
  FROM public.tenant_users tu
  JOIN public.tenants t ON t.id = tu.tenant_id
  WHERE tu.activo IS TRUE AND t.activa IS TRUE
    AND (tu.auth_user_id = public.cloudix_auth_user_id()
      OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cloudix_auth_email(), ''))));
$function$;

REVOKE ALL ON FUNCTION public.cloudix_resolve_tenant_memberships() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cloudix_resolve_tenant_memberships() FROM anon;
GRANT EXECUTE ON FUNCTION public.cloudix_resolve_tenant_memberships() TO authenticated;
GRANT EXECUTE ON FUNCTION public.cloudix_resolve_tenant_memberships() TO service_role;

REVOKE ALL ON FUNCTION public.cloudix_super_admin_set_sales_access(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cloudix_super_admin_set_sales_access(uuid, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.cloudix_super_admin_set_sales_access(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';
