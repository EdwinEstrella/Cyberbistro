-- ============================================================
-- Digital Menu Modifier Groups Test Suite
-- Tests for: get_public_digital_menu, create_public_digital_order,
-- get_menu_by_link, create_order_by_link with modifier groups.
-- Runs against plain PostgreSQL 16 (psql -v ON_ERROR_STOP=1)
-- ============================================================

-- 1. Roles Stub
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated;
  END IF;
END $$;

-- 2. Schema Stubs
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre_negocio text,
  telefono text,
  direccion text,
  moneda text,
  logo_url text,
  activa boolean DEFAULT true,
  plan varchar,
  cantidad_mesas integer DEFAULT 10
);

CREATE TABLE IF NOT EXISTS public.sucursales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  cantidad_mesas integer DEFAULT 0
);

CREATE TABLE IF NOT EXISTS public.cierres_operativos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  sucursal_id uuid REFERENCES public.sucursales(id) ON DELETE SET NULL,
  business_day date DEFAULT CURRENT_DATE,
  cycle_number int DEFAULT 1,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  efectivo_inicial numeric(12,2) DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.comandas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  sucursal_id uuid REFERENCES public.sucursales(id) ON DELETE SET NULL,
  estado varchar(20) DEFAULT 'pendiente',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  notas text,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.mesas_estado (
  id integer NOT NULL,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  sucursal_id uuid REFERENCES public.sucursales(id) ON DELETE SET NULL,
  codigo_seguridad text,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.platos (
  id serial PRIMARY KEY,
  nombre text NOT NULL,
  precio numeric NOT NULL DEFAULT 0,
  categoria text,
  disponible boolean DEFAULT true,
  is_extra boolean DEFAULT false,
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  sucursal_id uuid REFERENCES public.sucursales(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS public.productos_inventario (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  nombre text NOT NULL
);

CREATE TABLE IF NOT EXISTS public.consumos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  plato_id int,
  nombre text,
  cantidad numeric,
  precio_unitario numeric,
  subtotal numeric
);

CREATE TABLE IF NOT EXISTS public.customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  document_id text,
  deleted_at timestamptz
);

CREATE TABLE IF NOT EXISTS public.digital_menu_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  sucursal_id uuid REFERENCES public.sucursales(id) ON DELETE SET NULL,
  title text,
  description text,
  logo_url text,
  banner_url text,
  theme jsonb,
  public_slug text,
  enabled boolean DEFAULT true
);

CREATE TABLE IF NOT EXISTS public.digital_menu_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  plato_id int REFERENCES public.platos(id) ON DELETE CASCADE,
  display_name text,
  description text,
  image_url text,
  visible boolean DEFAULT true,
  sort_order int DEFAULT 0,
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.digital_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  sucursal_id uuid REFERENCES public.sucursales(id) ON DELETE SET NULL,
  customer_name text,
  customer_phone text,
  status text,
  total numeric CHECK (total >= 0),
  notes text,
  rejection_reason text,
  accepted_at timestamptz,
  rejected_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  order_type text,
  mesa_numero int,
  numero_pedido int,
  client_session_id text
);

CREATE TABLE IF NOT EXISTS public.digital_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id) ON DELETE CASCADE,
  order_id uuid REFERENCES public.digital_orders(id) ON DELETE CASCADE,
  plato_id int,
  name_snapshot text,
  price_snapshot numeric,
  quantity int CHECK (quantity > 0),
  notes text,
  subtotal numeric,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tenant_order_counters (
  tenant_id uuid PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  next_numero int NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS public.cuentas_cobrar (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  sucursal_id uuid REFERENCES public.sucursales(id) ON DELETE SET NULL,
  factura_id uuid,
  customer_id uuid NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
  monto_total numeric NOT NULL CHECK (monto_total >= 0.00),
  monto_pagado numeric NOT NULL DEFAULT 0.00 CHECK (monto_pagado >= 0.00),
  fecha_emision timestamptz NOT NULL DEFAULT now(),
  fecha_vencimiento timestamptz NOT NULL,
  estado varchar(20) NOT NULL DEFAULT 'pendiente',
  observacion text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.cxc_pagos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  sucursal_id uuid REFERENCES public.sucursales(id) ON DELETE SET NULL,
  cuenta_cobrar_id uuid NOT NULL REFERENCES public.cuentas_cobrar(id) ON DELETE CASCADE,
  monto numeric NOT NULL CHECK (monto > 0.00),
  fecha_pago timestamptz NOT NULL DEFAULT now(),
  metodo_pago varchar(20) NOT NULL,
  notas text,
  cycle_id uuid,
  created_by_auth_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.cyberbistro_has_tenant_role(p_tenant_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE plpgsql
STABLE
AS $$
BEGIN
  RETURN true;
END;
$$;

-- 3. Include required migrations
\i supabase/migrations/20261031120000_corporate_menu_links.sql
\i supabase/migrations/20261031130000_corporate_menu_links_revoke_anon.sql
\i supabase/migrations/20261101090000_add_corporativo_plan.sql
\i supabase/migrations/20261101110000_roster_and_credit_limit.sql
\i supabase/migrations/20261101150000_menus_closed_without_cycle.sql
\i supabase/migrations/20261106140000_public_menu_calendar.sql
\i supabase/migrations/20261110180000_public_menu_service.sql
\i supabase/migrations/20261114210000_menu_delivery_orders.sql
\i supabase/migrations/20261201190000_menu_modifier_groups.sql
\i supabase/migrations/20261201200000_digital_menu_modifiers.sql
\i supabase/migrations/20261231150000_company_orders_negative_dish_ids.sql

-- 4. Test Assertion Helper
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

-- ============================================================
-- 5. Test Suite
-- ============================================================

-- Test 1: get_public_digital_menu returns modifier_groups on profesional+ and omits on basico
DO $$
DECLARE
  v_t_pro uuid := gen_random_uuid();
  v_t_basico uuid := gen_random_uuid();
  v_s_pro uuid := gen_random_uuid();
  v_s_basico uuid := gen_random_uuid();
  v_p_pro int;
  v_p_basico int;
  v_g_active uuid := gen_random_uuid();
  v_g_inactive uuid := gen_random_uuid();
  v_g_basico uuid := gen_random_uuid();
  v_res jsonb;
  v_groups jsonb;
BEGIN
  INSERT INTO public.tenants (id, nombre_negocio, plan, activa, cantidad_mesas) VALUES
    (v_t_pro, 'Bistro Pro', 'profesional', true, 5),
    (v_t_basico, 'Bistro Basico', 'basico', true, 5);

  INSERT INTO public.sucursales (id, tenant_id, cantidad_mesas) VALUES
    (v_s_pro, v_t_pro, 5),
    (v_s_basico, v_t_basico, 5);

  INSERT INTO public.digital_menu_settings (tenant_id, sucursal_id, public_slug, enabled) VALUES
    (v_t_pro, v_s_pro, 'mod-pro', true),
    (v_t_basico, v_s_basico, 'mod-basico', true);

  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Arroz blanco', 150, 'Platos', true, v_t_pro, v_s_pro)
  RETURNING id INTO v_p_pro;

  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Arroz basico', 150, 'Platos', true, v_t_basico, v_s_basico)
  RETURNING id INTO v_p_basico;

  INSERT INTO public.modifier_groups (id, tenant_id, nombre, obligatorio, min_select, max_select, sort_order, activo) VALUES
    (v_g_active, v_t_pro, 'Elige tu carne', true, 1, 1, 0, true),
    (v_g_inactive, v_t_pro, 'Oculto', false, 0, 1, 1, false),
    (v_g_basico, v_t_basico, 'Carne basico', true, 1, 1, 0, true);

  INSERT INTO public.modifier_options (tenant_id, group_id, nombre, precio_extra, max_cantidad, disponible, sort_order) VALUES
    (v_t_pro, v_g_active, 'Pollo horneado', 75, 1, true, 0),
    (v_t_pro, v_g_active, 'Chuleta', 60, 1, false, 1),
    (v_t_basico, v_g_basico, 'Pollo', 50, 1, true, 0);

  INSERT INTO public.plato_modifier_groups (tenant_id, plato_id, group_id, sort_order) VALUES
    (v_t_pro, v_p_pro, v_g_active, 0),
    (v_t_pro, v_p_pro, v_g_inactive, 1),
    (v_t_basico, v_p_basico, v_g_basico, 0);

  v_res := public.get_public_digital_menu('mod-pro');
  v_groups := v_res->'items'->0->'modifier_groups';
  PERFORM test_assert(jsonb_array_length(v_groups) = 1, 'Only active modifier groups are returned');
  PERFORM test_assert(v_groups->0->>'nombre' = 'Elige tu carne', 'Group name matches');
  PERFORM test_assert(jsonb_array_length(v_groups->0->'options') = 2, 'Includes both available and unavailable options');
  PERFORM test_assert((v_groups->0->'options'->1->>'disponible')::boolean IS FALSE, 'Unavailable option has disponible=false');

  v_res := public.get_public_digital_menu('mod-basico');
  PERFORM test_assert(jsonb_array_length(v_res->'items'->0->'modifier_groups') = 0, 'Plan basico returns empty modifier_groups');
END $$;

-- Test 2: create_public_digital_order server-side validation and pricing
DO $$
DECLARE
  v_tenant_id uuid := gen_random_uuid();
  v_sucursal_id uuid := gen_random_uuid();
  v_slug text := 'order-mod-' || substr(gen_random_uuid()::text, 1, 8);
  v_plato_id int;
  v_other_plato_id int;
  v_g_req uuid := gen_random_uuid();
  v_g_opt uuid := gen_random_uuid();
  v_g_other uuid := gen_random_uuid();
  v_o_pollo uuid := gen_random_uuid();
  v_o_agotado uuid := gen_random_uuid();
  v_o_aguacate uuid := gen_random_uuid();
  v_o_unlinked uuid := gen_random_uuid();
  v_res jsonb;
  v_item_row public.digital_order_items%ROWTYPE;
  v_msg text;
BEGIN
  INSERT INTO public.tenants (id, nombre_negocio, plan, activa, cantidad_mesas)
  VALUES (v_tenant_id, 'Order Mod Bistro', 'profesional', true, 5);

  INSERT INTO public.sucursales (id, tenant_id, cantidad_mesas)
  VALUES (v_sucursal_id, v_tenant_id, 5);

  -- Digital orders are only accepted while an operational cycle is open
  INSERT INTO public.cierres_operativos (tenant_id, sucursal_id, opened_at, closed_at)
  VALUES (v_tenant_id, v_sucursal_id, now(), NULL);

  INSERT INTO public.digital_menu_settings (tenant_id, sucursal_id, public_slug, enabled)
  VALUES (v_tenant_id, v_sucursal_id, v_slug, true);

  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Arroz blanco', 150.00, 'Platos', true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_plato_id;

  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Otro plato', 100.00, 'Platos', true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_other_plato_id;

  INSERT INTO public.modifier_groups (id, tenant_id, nombre, obligatorio, min_select, max_select, sort_order, activo) VALUES
    (v_g_req, v_tenant_id, 'Elige tu carne', true, 1, 1, 0, true),
    (v_g_opt, v_tenant_id, 'Adicionales', false, 0, 3, 1, true),
    (v_g_other, v_tenant_id, 'Solo otro', false, 0, 1, 2, true);

  INSERT INTO public.modifier_options (id, tenant_id, group_id, nombre, precio_extra, max_cantidad, disponible, sort_order) VALUES
    (v_o_pollo, v_tenant_id, v_g_req, 'Pollo horneado', 75.00, 1, true, 0),
    (v_o_agotado, v_tenant_id, v_g_req, 'Chivo', 90.00, 1, false, 1),
    (v_o_aguacate, v_tenant_id, v_g_opt, 'Aguacate', 40.00, 2, true, 0),
    (v_o_unlinked, v_tenant_id, v_g_other, 'Salsa especial', 20.00, 1, true, 0);

  INSERT INTO public.plato_modifier_groups (tenant_id, plato_id, group_id, sort_order) VALUES
    (v_tenant_id, v_plato_id, v_g_req, 0),
    (v_tenant_id, v_plato_id, v_g_opt, 1),
    (v_tenant_id, v_other_plato_id, v_g_other, 0);

  -- Missing required group -> rejected
  v_msg := NULL;
  BEGIN
    PERFORM public.create_public_digital_order(
      v_slug, 'Ana', '8095551111', '',
      jsonb_build_array(jsonb_build_object('plato_id', v_plato_id, 'quantity', 1)),
      'takeout'
    );
  EXCEPTION WHEN OTHERS THEN v_msg := SQLERRM; END;
  PERFORM test_assert(v_msg LIKE '%Debes elegir al menos%', 'Missing required modifier group is rejected');

  -- Unavailable option -> rejected
  v_msg := NULL;
  BEGIN
    PERFORM public.create_public_digital_order(
      v_slug, 'Ana', '8095551111', '',
      jsonb_build_array(jsonb_build_object(
        'plato_id', v_plato_id, 'quantity', 1,
        'options', jsonb_build_array(jsonb_build_object('option_id', v_o_agotado, 'quantity', 1))
      )),
      'takeout'
    );
  EXCEPTION WHEN OTHERS THEN v_msg := SQLERRM; END;
  PERFORM test_assert(v_msg LIKE '%está agotada%', 'Unavailable option is rejected');

  -- Option not linked to dish -> rejected
  v_msg := NULL;
  BEGIN
    PERFORM public.create_public_digital_order(
      v_slug, 'Ana', '8095551111', '',
      jsonb_build_array(jsonb_build_object(
        'plato_id', v_plato_id, 'quantity', 1,
        'options', jsonb_build_array(
          jsonb_build_object('option_id', v_o_pollo, 'quantity', 1),
          jsonb_build_object('option_id', v_o_unlinked, 'quantity', 1)
        )
      )),
      'takeout'
    );
  EXCEPTION WHEN OTHERS THEN v_msg := SQLERRM; END;
  PERFORM test_assert(v_msg LIKE '%no es válida para este plato%', 'Unlinked option is rejected');

  -- Exceeding option max_cantidad -> rejected
  v_msg := NULL;
  BEGIN
    PERFORM public.create_public_digital_order(
      v_slug, 'Ana', '8095551111', '',
      jsonb_build_array(jsonb_build_object(
        'plato_id', v_plato_id, 'quantity', 1,
        'options', jsonb_build_array(
          jsonb_build_object('option_id', v_o_pollo, 'quantity', 1),
          jsonb_build_object('option_id', v_o_aguacate, 'quantity', 3)
        )
      )),
      'takeout'
    );
  EXCEPTION WHEN OTHERS THEN v_msg := SQLERRM; END;
  PERFORM test_assert(v_msg LIKE '%permite máximo%', 'Exceeding max_cantidad is rejected');

  -- Valid order with decimal JSON number 2.0 quantity -> computes unit price server-side and stores snapshot
  v_res := public.create_public_digital_order(
    v_slug, 'Ana', '8095551111', '',
    jsonb_build_array(jsonb_build_object(
      'plato_id', v_plato_id, 'quantity', 2,
      'options', jsonb_build_array(
        jsonb_build_object('option_id', v_o_pollo, 'quantity', 1),
        jsonb_build_object('option_id', v_o_aguacate, 'quantity', 2.0)
      )
    )),
    'takeout'
  );

  -- unit = 150 + 75 + (40 * 2) = 305; total = 305 * 2 = 610
  PERFORM test_assert((v_res->>'total')::numeric = 610.00, 'Server computes total from base + options');
  SELECT * INTO v_item_row FROM public.digital_order_items WHERE order_id = (v_res->>'order_id')::uuid;
  PERFORM test_assert(v_item_row.price_snapshot = 305.00, 'price_snapshot equals unit price with options');
  PERFORM test_assert(v_item_row.subtotal = 610.00, 'subtotal equals unit price * quantity');
  PERFORM test_assert(jsonb_array_length(v_item_row.opciones) = 2, 'opciones snapshot stored on digital_order_items');
  PERFORM test_assert(v_item_row.opciones->0->>'option_name' = 'Pollo horneado', 'Snapshot stores option_name');
END $$;

-- Test 3: get_menu_by_link and create_order_by_link support modifier groups while preserving legacy extras
DO $$
DECLARE
  v_tenant_id uuid := gen_random_uuid();
  v_sucursal_id uuid := gen_random_uuid();
  v_menu_id uuid := gen_random_uuid();
  v_link_token text := 'tok-mod-' || substr(gen_random_uuid()::text, 1, 8);
  v_plato_id int;
  v_extra_plato_id int;
  v_group_id uuid := gen_random_uuid();
  v_opt_id uuid := gen_random_uuid();
  v_menu_res jsonb;
  v_order_res jsonb;
  v_main_item public.digital_order_items%ROWTYPE;
  v_extra_item public.digital_order_items%ROWTYPE;
BEGIN
  INSERT INTO public.tenants (id, nombre_negocio, plan, activa, cantidad_mesas)
  VALUES (v_tenant_id, 'Empresarial Mod', 'empresarial', true, 5);

  INSERT INTO public.sucursales (id, tenant_id, cantidad_mesas)
  VALUES (v_sucursal_id, v_tenant_id, 5);

  -- Digital orders are only accepted while an operational cycle is open
  INSERT INTO public.cierres_operativos (tenant_id, sucursal_id, opened_at, closed_at)
  VALUES (v_tenant_id, v_sucursal_id, now(), NULL);

  INSERT INTO public.menus (id, tenant_id, sucursal_id, name, schedule_mode)
  VALUES (v_menu_id, v_tenant_id, v_sucursal_id, 'Menu Diario', 'recurring');

  INSERT INTO public.platos (nombre, precio, categoria, disponible, is_extra, tenant_id, sucursal_id)
  VALUES ('Bowl', 200.00, 'Principales', true, false, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_plato_id;

  INSERT INTO public.platos (nombre, precio, categoria, disponible, is_extra, tenant_id, sucursal_id)
  VALUES ('Papas Extra', 60.00, 'Extras', true, true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_extra_plato_id;

  INSERT INTO public.menu_items (tenant_id, menu_id, plato_id, weekdays, sort_order) VALUES
    (v_tenant_id, v_menu_id, v_plato_id, '{1,2,3,4,5,6,7}', 0),
    (v_tenant_id, v_menu_id, v_extra_plato_id, '{1,2,3,4,5,6,7}', 1);

  INSERT INTO public.menu_links (tenant_id, sucursal_id, menu_id, label, link_type, token, allow_extras, enabled)
  VALUES (v_tenant_id, v_sucursal_id, v_menu_id, 'Publico', 'public', v_link_token, true, true);

  INSERT INTO public.modifier_groups (id, tenant_id, nombre, obligatorio, min_select, max_select, sort_order, activo)
  VALUES (v_group_id, v_tenant_id, 'Proteína', true, 1, 1, 0, true);

  INSERT INTO public.modifier_options (id, tenant_id, group_id, nombre, precio_extra, max_cantidad, disponible, sort_order)
  VALUES (v_opt_id, v_tenant_id, v_group_id, 'Salmón', 120.00, 1, true, 0);

  INSERT INTO public.plato_modifier_groups (tenant_id, plato_id, group_id, sort_order)
  VALUES (v_tenant_id, v_plato_id, v_group_id, 0);

  v_menu_res := public.get_menu_by_link(v_link_token);
  PERFORM test_assert((v_menu_res->>'available')::boolean IS TRUE, 'Link menu is available');
  PERFORM test_assert(jsonb_array_length(v_menu_res->'items'->0->'modifier_groups') = 1, 'get_menu_by_link returns modifier_groups');

  -- Order with both modifier option AND legacy extra
  v_order_res := public.create_order_by_link(
    v_link_token,
    'Carlos',
    NULL,
    jsonb_build_array(jsonb_build_object(
      'plato_id', v_plato_id,
      'quantity', 1,
      'options', jsonb_build_array(jsonb_build_object('option_id', v_opt_id, 'quantity', 1)),
      'extras', jsonb_build_array(jsonb_build_object('plato_id', v_extra_plato_id, 'quantity', 1))
    )),
    'link-sess-1'
  );

  -- Total = (200 + 120) + 60 = 380
  PERFORM test_assert((v_order_res->>'total')::numeric = 380.00, 'create_order_by_link sums modifier options and legacy extras');

  SELECT * INTO v_main_item FROM public.digital_order_items
  WHERE order_id = (v_order_res->>'order_id')::uuid AND parent_item_id IS NULL;
  PERFORM test_assert(v_main_item.price_snapshot = 320.00, 'Main item price_snapshot includes modifier extra');
  PERFORM test_assert(jsonb_array_length(v_main_item.opciones) = 1, 'Main item stores opciones snapshot');

  SELECT * INTO v_extra_item FROM public.digital_order_items
  WHERE order_id = (v_order_res->>'order_id')::uuid AND parent_item_id = v_main_item.id;
  PERFORM test_assert(FOUND AND v_extra_item.price_snapshot = 60.00, 'Legacy child extra row preserved');
END $$;

-- Dishes created on a restaurant computer have a negative id: the link must accept them,
-- as a dish and as an extra, and still refuse negative quantities.
DO $$
DECLARE
  v_t uuid := gen_random_uuid();
  v_s uuid := gen_random_uuid();
  v_m uuid := gen_random_uuid();
  v_res jsonb;
  v_ok boolean := false;
BEGIN
  INSERT INTO public.tenants (id, nombre_negocio, plan, activa) VALUES (v_t, 'Negativos', 'empresarial', true);
  INSERT INTO public.sucursales (id, tenant_id) VALUES (v_s, v_t);
  INSERT INTO public.cierres_operativos (tenant_id, sucursal_id, opened_at, closed_at) VALUES (v_t, v_s, now(), NULL);
  INSERT INTO public.menus (id, tenant_id, sucursal_id, name, schedule_mode) VALUES (v_m, v_t, v_s, 'M', 'recurring');
  INSERT INTO public.platos (id, nombre, precio, categoria, disponible, is_extra, tenant_id, sucursal_id) VALUES
    (-1000000901, 'Local', 200, 'Principales', true, false, v_t, v_s),
    (-1000000902, 'Extra local', 50, 'Extras', true, true, v_t, v_s);
  INSERT INTO public.menu_items (tenant_id, menu_id, plato_id, weekdays, sort_order) VALUES
    (v_t, v_m, -1000000901, '{1,2,3,4,5,6,7}', 0),
    (v_t, v_m, -1000000902, '{1,2,3,4,5,6,7}', 1);
  INSERT INTO public.menu_links (tenant_id, sucursal_id, menu_id, label, link_type, token, allow_extras, enabled)
  VALUES (v_t, v_s, v_m, 'L', 'public', 'tok-negativos', true, true);

  v_res := public.create_order_by_link('tok-negativos', 'Ana', NULL,
    '[{"plato_id":-1000000901,"quantity":2,"extras":[{"plato_id":-1000000902,"quantity":1}]}]'::jsonb, 'neg-1');
  PERFORM test_assert((v_res->>'total')::numeric = 450, 'Link accepts dishes and extras with negative ids');

  BEGIN
    PERFORM public.create_order_by_link('tok-negativos', 'Ana', NULL, '[{"plato_id":-1000000901,"quantity":-2}]'::jsonb, 'neg-2');
  EXCEPTION WHEN OTHERS THEN
    v_ok := SQLERRM = 'INVALID_ITEMS';
  END;
  PERFORM test_assert(v_ok, 'Negative quantities are still refused');
END $$;
