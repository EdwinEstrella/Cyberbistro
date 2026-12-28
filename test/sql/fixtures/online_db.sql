-- Minimal copy of the production tables, helpers and RLS policies used by the online POS tests.
-- Policies are written exactly as production defines them BEFORE 20261228100000.
SET client_min_messages = warning;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$;

CREATE TABLE tenants (id uuid PRIMARY KEY, nombre_negocio text, activa boolean NOT NULL DEFAULT true);
CREATE TABLE sucursales (id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants, activa boolean DEFAULT true);
CREATE TABLE tenant_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants, auth_user_id uuid,
  email text NOT NULL, rol text NOT NULL, activo boolean NOT NULL DEFAULT true, sales_access_granted boolean NOT NULL DEFAULT false,
  UNIQUE (tenant_id, email));
CREATE UNIQUE INDEX ON tenant_users (auth_user_id) WHERE auth_user_id IS NOT NULL;
CREATE INDEX ON tenant_users (tenant_id);
CREATE TABLE tenant_user_sucursales (tenant_id uuid NOT NULL, tenant_user_id uuid NOT NULL, sucursal_id uuid NOT NULL, PRIMARY KEY (tenant_user_id, sucursal_id));
CREATE TABLE cyberbistro_super_admins (auth_user_id uuid PRIMARY KEY);

CREATE TABLE facturas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), numero_factura integer NOT NULL, mesa_numero integer NOT NULL,
  comanda_ids uuid[] NOT NULL DEFAULT '{}', cliente_nombre varchar, metodo_pago varchar NOT NULL DEFAULT 'efectivo',
  estado varchar NOT NULL DEFAULT 'pendiente', subtotal numeric NOT NULL DEFAULT 0, itbis numeric NOT NULL DEFAULT 0,
  propina numeric NOT NULL DEFAULT 0, total numeric NOT NULL DEFAULT 0, moneda varchar NOT NULL DEFAULT 'DOP',
  items jsonb NOT NULL DEFAULT '[]', notas text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  pagada_at timestamptz, tenant_id uuid NOT NULL REFERENCES tenants, ncf text, ncf_tipo text, sucursal_id uuid,
  customer_id uuid, fiscal_mode text NOT NULL DEFAULT 'ncf_legacy', fiscal_status text, fiscal_document_id uuid);
CREATE INDEX idx_facturas_fecha ON facturas (created_at DESC);
CREATE INDEX idx_facturas_tenant ON facturas (tenant_id);
CREATE INDEX idx_facturas_tenant_id_id ON facturas (tenant_id, id);
CREATE TABLE comandas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), numero_comanda serial, mesa_numero integer, estado varchar DEFAULT 'pendiente',
  items jsonb NOT NULL DEFAULT '[]', notas text, creado_por varchar, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  tenant_id uuid NOT NULL REFERENCES tenants, sucursal_id uuid);
CREATE TABLE consumos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), comanda_id uuid REFERENCES comandas ON DELETE SET NULL, plato_id integer NOT NULL,
  nombre text NOT NULL, cantidad integer NOT NULL DEFAULT 1, precio_unitario numeric NOT NULL, subtotal numeric NOT NULL,
  tipo varchar NOT NULL DEFAULT 'directo', estado varchar NOT NULL DEFAULT 'pedido', factura_id uuid REFERENCES facturas ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), tenant_id uuid NOT NULL REFERENCES tenants,
  mesa_numero integer, created_by_auth_user_id uuid, sucursal_id uuid, opciones jsonb);
CREATE INDEX idx_consumos_tenant ON consumos (tenant_id);
CREATE INDEX idx_consumos_factura_id ON consumos (factura_id);
CREATE INDEX idx_consumos_comanda_id ON consumos (comanda_id);
CREATE TABLE productos_inventario (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL, sucursal_id uuid, nombre text NOT NULL, stock_actual numeric NOT NULL DEFAULT 0,
  costo_promedio numeric NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE inventario_movimientos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, sucursal_id uuid, producto_id uuid NOT NULL REFERENCES productos_inventario,
  tipo varchar NOT NULL, cantidad numeric NOT NULL, stock_antes numeric NOT NULL, stock_despues numeric NOT NULL,
  costo_unitario numeric NOT NULL DEFAULT 0, motivo text, referencia text, fecha timestamptz NOT NULL DEFAULT now(), usuario_id uuid);
CREATE TABLE recetas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, plato_id integer NOT NULL, insumo_id uuid NOT NULL, cantidad numeric NOT NULL);
CREATE TABLE modifier_option_recetas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, option_id uuid NOT NULL, insumo_id uuid NOT NULL, cantidad numeric NOT NULL);
CREATE TABLE cuentas_cobrar (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, sucursal_id uuid, factura_id uuid REFERENCES facturas, customer_id uuid NOT NULL,
  monto_total numeric NOT NULL, monto_pagado numeric NOT NULL DEFAULT 0, fecha_vencimiento timestamptz NOT NULL, estado varchar NOT NULL DEFAULT 'pendiente');
CREATE TABLE cxc_pagos (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, sucursal_id uuid, cuenta_cobrar_id uuid NOT NULL REFERENCES cuentas_cobrar, monto numeric NOT NULL, metodo_pago varchar NOT NULL);
CREATE TABLE ecf_documents (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, factura_id uuid NOT NULL REFERENCES facturas, ecf_type text, status text NOT NULL DEFAULT 'queued');
CREATE TABLE fiscal_outbox (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, ecf_document_id uuid NOT NULL REFERENCES ecf_documents, factura_id uuid NOT NULL, status text NOT NULL DEFAULT 'queued', idempotency_key text NOT NULL UNIQUE);

CREATE FUNCTION cloudix_auth_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid, NULLIF((current_setting('request.jwt.claims', true)::jsonb ->> 'sub'), '')::uuid) $$;
CREATE FUNCTION cyberbistro_auth_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid, NULLIF((current_setting('request.jwt.claims', true)::jsonb ->> 'sub'), '')::uuid) $$;
CREATE FUNCTION cloudix_auth_email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.email', true), ''), NULLIF((current_setting('request.jwt.claims', true)::jsonb ->> 'email'), '')) $$;
CREATE FUNCTION cyberbistro_auth_email() RETURNS text LANGUAGE sql STABLE AS $$ SELECT COALESCE(NULLIF(current_setting('request.jwt.claim.email', true), ''), NULLIF((current_setting('request.jwt.claims', true)::jsonb ->> 'email'), '')) $$;
CREATE FUNCTION cyberbistro_is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ SELECT EXISTS (SELECT 1 FROM public.cyberbistro_super_admins sa WHERE sa.auth_user_id = public.cyberbistro_auth_user_id()) $$;
CREATE FUNCTION cloudix_is_super_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ SELECT EXISTS (SELECT 1 FROM public.cyberbistro_super_admins sa WHERE sa.auth_user_id = public.cloudix_auth_user_id()) $$;
CREATE FUNCTION cyberbistro_current_admin_tenant_ids() RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT COALESCE(array_agg(DISTINCT tu.tenant_id), ARRAY[]::uuid[]) FROM public.tenant_users tu WHERE tu.activo IS TRUE AND tu.rol = 'admin'
  AND (tu.auth_user_id = public.cyberbistro_auth_user_id() OR lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), ''))) $$;
CREATE FUNCTION cyberbistro_has_tenant_role(p_tenant_id uuid, p_roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.cyberbistro_is_super_admin()
    OR EXISTS (SELECT 1 FROM public.tenant_users tu WHERE tu.tenant_id = p_tenant_id AND tu.activo IS TRUE AND tu.rol = ANY(p_roles)
      AND (tu.auth_user_id = public.cyberbistro_auth_user_id() OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), '')))))
    OR EXISTS (SELECT 1 FROM public.tenant_users tu WHERE tu.tenant_id = p_tenant_id AND tu.activo IS TRUE AND tu.rol = 'contabilidad' AND tu.sales_access_granted IS TRUE
      AND (tu.auth_user_id = public.cyberbistro_auth_user_id() OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), ''))))
      AND p_roles && ARRAY['cajera','cajero','ventas','vender','vendedor']::text[]) $$;
CREATE FUNCTION cyberbistro_can_access_branch(p_tenant_id uuid, p_sucursal_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$
  SELECT public.cyberbistro_is_super_admin() OR EXISTS (SELECT 1 FROM public.tenant_users tu WHERE tu.tenant_id = p_tenant_id AND tu.activo IS TRUE
    AND (tu.auth_user_id = public.cyberbistro_auth_user_id() OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(COALESCE(public.cyberbistro_auth_email(), ''))))
    AND (tu.rol = 'admin' OR p_sucursal_id IS NULL OR EXISTS (SELECT 1 FROM public.tenant_user_sucursales tus WHERE tus.tenant_id = tu.tenant_id AND tus.tenant_user_id = tu.id AND tus.sucursal_id = p_sucursal_id))) $$;
CREATE FUNCTION cloudix_branch_grant_required(p_tenant_id uuid, p_sucursal_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'pg_catalog','public','pg_temp' AS $$ SELECT public.cyberbistro_can_access_branch(p_tenant_id, p_sucursal_id) $$;
CREATE FUNCTION facturas_ignore_duplicate_id() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$ BEGIN IF NEW.id IS NOT NULL AND EXISTS (SELECT 1 FROM public.facturas WHERE id = NEW.id) THEN RETURN NULL; END IF; RETURN NEW; END $$;
CREATE TRIGGER trg_facturas_ignore_duplicate_id BEFORE INSERT ON facturas FOR EACH ROW EXECUTE FUNCTION facturas_ignore_duplicate_id();
CREATE FUNCTION resolve_inventario_movimientos_tenant_user_id() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_catalog','pg_temp' AS $$
BEGIN
  IF NEW.usuario_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.tenant_users WHERE id = NEW.usuario_id) THEN RETURN NEW; END IF;
    SELECT id INTO NEW.usuario_id FROM public.tenant_users WHERE auth_user_id = NEW.usuario_id AND tenant_id = NEW.tenant_id LIMIT 1;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_resolve_mov BEFORE INSERT OR UPDATE ON inventario_movimientos FOR EACH ROW EXECUTE FUNCTION resolve_inventario_movimientos_tenant_user_id();

DO $$
DECLARE
  t text;
  member text; admin_member text;
  staff text := $q$ARRAY['admin','cajera','cajero','ventas','vender','vendedor','mesero','mesera','cocina','cocinero']$q$;
  seller text := $q$ARRAY['admin','cajera','cajero','ventas','vender','vendedor']$q$;
  acct text := $q$ARRAY['contabilidad']$q$;
BEGIN
  FOREACH t IN ARRAY ARRAY['facturas','consumos','comandas'] LOOP
    member := format('EXISTS (SELECT 1 FROM tenant_users tu WHERE tu.tenant_id = %1$I.tenant_id AND tu.activo IS TRUE AND (tu.auth_user_id = cloudix_auth_user_id() OR (tu.auth_user_id IS NULL AND lower(tu.email) = lower(cloudix_auth_email()))))', t);
    admin_member := replace(member, 'tu.activo IS TRUE AND', $q$tu.activo IS TRUE AND tu.rol = 'admin' AND$q$);
    EXECUTE format('CREATE POLICY cb_%1$s_select ON %1$I FOR SELECT USING (%2$s)', t, member);
    EXECUTE format('CREATE POLICY cb_%1$s_insert ON %1$I FOR INSERT WITH CHECK (%2$s)', t, member);
    EXECUTE format('CREATE POLICY cb_%1$s_update ON %1$I FOR UPDATE USING (%2$s) WITH CHECK (%2$s)', t, member);
    IF t <> 'consumos' THEN EXECUTE format('CREATE POLICY cb_%1$s_delete ON %1$I FOR DELETE USING (%2$s)', t, admin_member); END IF;
  END LOOP;
  FOREACH t IN ARRAY ARRAY['facturas','consumos'] LOOP
    EXECUTE format('CREATE POLICY cb_%1$s_accounting_select ON %1$I FOR SELECT USING (cyberbistro_has_tenant_role(tenant_id, %2$s))', t, acct);
    EXECUTE format('CREATE POLICY cb_%1$s_tenant_select ON %1$I FOR SELECT USING (cyberbistro_has_tenant_role(tenant_id, %2$s))', t, staff);
  END LOOP;
  EXECUTE format('CREATE POLICY cb_facturas_tenant_insert ON facturas FOR INSERT WITH CHECK (cyberbistro_has_tenant_role(tenant_id, %s))', seller);
  EXECUTE format('CREATE POLICY cb_facturas_tenant_update ON facturas FOR UPDATE USING (cyberbistro_has_tenant_role(tenant_id, %1$s)) WITH CHECK (cyberbistro_has_tenant_role(tenant_id, %1$s))', seller);
  EXECUTE format('CREATE POLICY cb_consumos_tenant_insert ON consumos FOR INSERT WITH CHECK (cyberbistro_has_tenant_role(tenant_id, %s))', staff);
  EXECUTE $q$CREATE POLICY cb_facturas_admin_delete ON facturas FOR DELETE TO authenticated USING (cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']))$q$;
  EXECUTE $q$CREATE POLICY cb_consumos_staff_delete_open ON consumos FOR DELETE TO authenticated USING (cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']) OR (cyberbistro_has_tenant_role(tenant_id, ARRAY['cajera','cajero','ventas','vender','vendedor','mesero','mesera']) AND created_by_auth_user_id = cyberbistro_auth_user_id() AND factura_id IS NULL AND estado <> 'pagado'))$q$;
  -- Money tables: sellers and accountants only (waiters must stay out).
  FOREACH t IN ARRAY ARRAY['cuentas_cobrar','cxc_pagos','ecf_documents','fiscal_outbox'] LOOP
    EXECUTE format('CREATE POLICY cb_%1$s_tenant_select ON %1$I FOR SELECT USING (cyberbistro_has_tenant_role(tenant_id, %2$s))', t, seller);
    EXECUTE format('CREATE POLICY cb_%1$s_accounting_select ON %1$I FOR SELECT USING (cyberbistro_has_tenant_role(tenant_id, %2$s))', t, acct);
    EXECUTE format('CREATE POLICY cb_%1$s_tenant_insert ON %1$I FOR INSERT WITH CHECK (cyberbistro_has_tenant_role(tenant_id, %2$s))', t, seller);
  END LOOP;
  EXECUTE format('CREATE POLICY cb_productos_inventario_tenant_select ON productos_inventario FOR SELECT USING (cyberbistro_has_tenant_role(tenant_id, %s))', staff);
  EXECUTE format('CREATE POLICY cb_inventario_movimientos_tenant_select ON inventario_movimientos FOR SELECT USING (cyberbistro_has_tenant_role(tenant_id, %s))', seller);
  FOREACH t IN ARRAY ARRAY['facturas','consumos','comandas','cuentas_cobrar','cxc_pagos','productos_inventario','inventario_movimientos'] LOOP
    EXECUTE format('CREATE POLICY cloudix_branch_grant_required ON %I AS RESTRICTIVE FOR ALL TO authenticated USING (cloudix_branch_grant_required(tenant_id, sucursal_id)) WITH CHECK (cloudix_branch_grant_required(tenant_id, sucursal_id))', t);
  END LOOP;
  CREATE POLICY cb_tenant_users_admin_team_select ON tenant_users FOR SELECT USING (tenant_id = ANY (cyberbistro_current_admin_tenant_ids()));
  CREATE POLICY cb_tenant_users_self_select ON tenant_users FOR SELECT USING (auth_user_id = cloudix_auth_user_id() OR (auth_user_id IS NULL AND lower(email) = lower(COALESCE(cloudix_auth_email(), ''))));
  CREATE POLICY cb_tenant_users_super_admin_all ON tenant_users FOR ALL USING (cloudix_is_super_admin()) WITH CHECK (cloudix_is_super_admin());
  FOREACH t IN ARRAY ARRAY['facturas','consumos','comandas','cuentas_cobrar','cxc_pagos','ecf_documents','fiscal_outbox','productos_inventario','inventario_movimientos','tenant_users','recetas','modifier_option_recetas'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated;
REVOKE ALL ON tenant_user_sucursales, cyberbistro_super_admins FROM anon, authenticated;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Deterministic ids: tenant 1 => ...0001, etc.
CREATE FUNCTION fx(kind text, n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$ SELECT md5(kind || ':' || n)::uuid $$;
GRANT EXECUTE ON FUNCTION fx(text, integer) TO PUBLIC;
