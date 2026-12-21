-- ============================================================
-- Per-Category Delivery Surcharge Test Suite
-- Tests for: delivery_surcharges setting, digital_menu_delivery_surcharge,
-- get_public_digital_menu, create_public_digital_order.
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
\i supabase/migrations/20261221120000_delivery_category_surcharge.sql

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

-- Test 1: digital_menu_delivery_surcharge normalization rules
DO $$
BEGIN
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"Platos Fuertes": 25, "Bebidas": 5}'::jsonb, 'Platos Fuertes') = 25,
    'Exact category match returns configured surcharge'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"  Platos Fuertes  ": 25}'::jsonb, ' platos fuertes ') = 25,
    'Category and key matching is trim/case-insensitive'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"Bebidas": "12.5"}'::jsonb, 'BEBIDAS') = 12.5,
    'Numeric string values are accepted'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"General": 10}'::jsonb, NULL) = 10,
    'NULL category maps to General'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"General": 10}'::jsonb, '') = 10,
    'Empty category maps to General'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"General": 10}'::jsonb, '   ') = 10,
    'Whitespace-only category maps to General'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"Platos": 25}'::jsonb, 'Inexistente') = 0,
    'Unknown category returns 0'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"Platos": -5}'::jsonb, 'Platos') = 0,
    'Negative numeric values count as 0'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"Platos": "abc"}'::jsonb, 'Platos') = 0,
    'Non-numeric string values count as 0'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"Platos": "-5"}'::jsonb, 'Platos') = 0,
    'Negative numeric strings count as 0'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('{"Platos": true}'::jsonb, 'Platos') = 0,
    'Non-numeric JSON values count as 0'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge('["Platos"]'::jsonb, 'Platos') = 0,
    'Non-object surcharge maps count as 0'
  );
  PERFORM test_assert(
    public.digital_menu_delivery_surcharge(NULL::jsonb, 'Platos') = 0,
    'NULL surcharge map returns 0'
  );
END $$;

-- Test 2: Setting column default and object CHECK constraint
DO $$
DECLARE
  v_tenant_id uuid := gen_random_uuid();
  v_failed boolean := false;
  v_default jsonb;
BEGIN
  INSERT INTO public.tenants (id, nombre_negocio, plan, activa, cantidad_mesas)
  VALUES (v_tenant_id, 'Constraint Bistro', 'basico', true, 4);

  INSERT INTO public.digital_menu_settings (tenant_id, public_slug)
  VALUES (v_tenant_id, 'surcharge-default-' || substr(v_tenant_id::text, 1, 8));

  SELECT delivery_surcharges INTO v_default
  FROM public.digital_menu_settings
  WHERE tenant_id = v_tenant_id;
  PERFORM test_assert(v_default = '{}'::jsonb, 'delivery_surcharges defaults to an empty JSON object');

  BEGIN
    INSERT INTO public.digital_menu_settings (tenant_id, public_slug, delivery_surcharges)
    VALUES (v_tenant_id, 'surcharge-invalid-' || substr(v_tenant_id::text, 1, 8), '[]'::jsonb);
  EXCEPTION WHEN check_violation THEN
    v_failed := true;
  END;
  PERFORM test_assert(v_failed, 'delivery_surcharges rejects non-object JSON values');
END $$;

-- Test 3: get_public_digital_menu exposes delivery_surcharge (catalog and calendar branches)
DO $$
DECLARE
  v_tenant_id uuid := gen_random_uuid();
  v_sucursal_id uuid := gen_random_uuid();
  v_catalog_slug text := 'surcharge-catalog-' || substr(gen_random_uuid()::text, 1, 8);
  v_calendar_slug text := 'surcharge-calendar-' || substr(gen_random_uuid()::text, 1, 8);
  v_menu_id uuid := gen_random_uuid();
  v_calendar_plato_id integer;
  v_item jsonb;
  v_res jsonb;
BEGIN
  -- Catalog branch (settings without menu_id)
  INSERT INTO public.tenants (id, nombre_negocio, plan, activa, cantidad_mesas)
  VALUES (v_tenant_id, 'Surcharge Menu Bistro', 'profesional', true, 4);
  INSERT INTO public.sucursales (id, tenant_id, cantidad_mesas)
  VALUES (v_sucursal_id, v_tenant_id, 4);
  INSERT INTO public.digital_menu_settings (tenant_id, sucursal_id, public_slug, enabled, delivery_surcharges)
  VALUES (
    v_tenant_id, v_sucursal_id, v_catalog_slug, true,
    '{"Platos Fuertes": 25, "Bebidas": 5, "General": 7, "Negativa": -4, "Texto": "abc"}'::jsonb
  );
  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id) VALUES
    ('Pollo guisado', 300, 'Platos Fuertes', true, v_tenant_id, v_sucursal_id),
    ('Jugo natural', 100, '  bebidas ', true, v_tenant_id, v_sucursal_id),
    ('Agua', 50, NULL, true, v_tenant_id, v_sucursal_id),
    ('Ensalada', 75, 'Desconocida', true, v_tenant_id, v_sucursal_id),
    ('Arroz', 60, 'Negativa', true, v_tenant_id, v_sucursal_id),
    ('Sopa', 40, 'Texto', true, v_tenant_id, v_sucursal_id);

  v_res := public.get_public_digital_menu(v_catalog_slug);

  SELECT it INTO v_item FROM jsonb_array_elements(v_res->'items') it WHERE it->>'name' = 'Pollo guisado';
  PERFORM test_assert((v_item->>'price')::numeric = 300, 'Catalog item price stays base price');
  PERFORM test_assert((v_item->>'delivery_surcharge')::numeric = 25, 'Catalog item exposes configured surcharge');

  SELECT it INTO v_item FROM jsonb_array_elements(v_res->'items') it WHERE it->>'name' = 'Jugo natural';
  PERFORM test_assert((v_item->>'delivery_surcharge')::numeric = 5, 'Catalog item surcharge matches trim/case-insensitive category');

  SELECT it INTO v_item FROM jsonb_array_elements(v_res->'items') it WHERE it->>'name' = 'Agua';
  PERFORM test_assert((v_item->>'delivery_surcharge')::numeric = 7, 'Catalog item without category uses General surcharge');

  SELECT it INTO v_item FROM jsonb_array_elements(v_res->'items') it WHERE it->>'name' = 'Ensalada';
  PERFORM test_assert((v_item->>'delivery_surcharge')::numeric = 0, 'Catalog item without configured surcharge exposes 0');

  SELECT it INTO v_item FROM jsonb_array_elements(v_res->'items') it WHERE it->>'name' = 'Arroz';
  PERFORM test_assert((v_item->>'delivery_surcharge')::numeric = 0, 'Catalog item with negative surcharge exposes 0');

  SELECT it INTO v_item FROM jsonb_array_elements(v_res->'items') it WHERE it->>'name' = 'Sopa';
  PERFORM test_assert((v_item->>'delivery_surcharge')::numeric = 0, 'Catalog item with non-numeric surcharge exposes 0');

  -- Calendar branch (plan profesional + menu_id set)
  INSERT INTO public.menus (id, tenant_id, sucursal_id, name, schedule_mode)
  VALUES (v_menu_id, v_tenant_id, v_sucursal_id, 'Menu del dia', 'recurring');
  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Caldo de pollo', 220, 'Platos Fuertes', true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_calendar_plato_id;
  INSERT INTO public.menu_items (tenant_id, menu_id, plato_id, weekdays, sort_order)
  VALUES (v_tenant_id, v_menu_id, v_calendar_plato_id, '{1,2,3,4,5,6,7}', 0);
  INSERT INTO public.digital_menu_settings (
    tenant_id, sucursal_id, menu_id, public_slug, enabled, delivery_surcharges
  )
  VALUES (
    v_tenant_id, v_sucursal_id, v_menu_id, v_calendar_slug, true,
    '{"Platos Fuertes": 25}'::jsonb
  );

  v_res := public.get_public_digital_menu(v_calendar_slug);
  PERFORM test_assert(jsonb_array_length(v_res->'items') = 1, 'Calendar branch returns today menu item');
  v_item := v_res->'items'->0;
  PERFORM test_assert(v_item->>'name' = 'Caldo de pollo', 'Calendar branch returns the menu item');
  PERFORM test_assert((v_item->>'price')::numeric = 220, 'Calendar item price stays base price');
  PERFORM test_assert((v_item->>'delivery_surcharge')::numeric = 25, 'Calendar item exposes configured surcharge');
END $$;

-- Test 4: create_public_digital_order applies surcharges only to delivery, once per unit
DO $$
DECLARE
  v_tenant_id uuid := gen_random_uuid();
  v_sucursal_id uuid := gen_random_uuid();
  v_slug text := 'surcharge-order-' || substr(gen_random_uuid()::text, 1, 8);
  v_fuerte_id integer;
  v_bebida_id integer;
  v_agua_id integer;
  v_negativa_id integer;
  v_texto_id integer;
  v_group_id uuid := gen_random_uuid();
  v_opt_id uuid := gen_random_uuid();
  v_delivery jsonb;
  v_pickup jsonb;
  v_in_store jsonb;
  v_order public.digital_orders%ROWTYPE;
  v_item public.digital_order_items%ROWTYPE;
BEGIN
  INSERT INTO public.tenants (id, nombre_negocio, plan, activa, cantidad_mesas)
  VALUES (v_tenant_id, 'Surcharge Order Bistro', 'profesional', true, 5);
  INSERT INTO public.sucursales (id, tenant_id, cantidad_mesas)
  VALUES (v_sucursal_id, v_tenant_id, 5);
  INSERT INTO public.cierres_operativos (tenant_id, sucursal_id, opened_at, closed_at)
  VALUES (v_tenant_id, v_sucursal_id, now(), NULL);
  INSERT INTO public.digital_menu_settings (tenant_id, sucursal_id, public_slug, enabled, delivery_surcharges)
  VALUES (
    v_tenant_id, v_sucursal_id, v_slug, true,
    '{"Platos Fuertes": 25, "Bebidas": 5, "General": 7, "Negativa": -4, "Texto": "abc"}'::jsonb
  );

  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Pollo guisado', 300, 'Platos Fuertes', true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_fuerte_id;
  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Jugo natural', 100, 'Bebidas', true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_bebida_id;
  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Agua', 50, NULL, true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_agua_id;
  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Arroz', 60, 'Negativa', true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_negativa_id;
  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
  VALUES ('Sopa', 40, 'Texto', true, v_tenant_id, v_sucursal_id)
  RETURNING id INTO v_texto_id;

  INSERT INTO public.modifier_groups (id, tenant_id, nombre, obligatorio, min_select, max_select, sort_order, activo)
  VALUES (v_group_id, v_tenant_id, 'Adicionales', false, 0, 2, 0, true);
  INSERT INTO public.modifier_options (id, tenant_id, group_id, nombre, precio_extra, max_cantidad, disponible, sort_order)
  VALUES (v_opt_id, v_tenant_id, v_group_id, 'Extra queso', 30, 2, true, 0);
  INSERT INTO public.plato_modifier_groups (tenant_id, plato_id, group_id, sort_order)
  VALUES (v_tenant_id, v_fuerte_id, v_group_id, 0);

  -- Delivery: unit = base + surcharge once + option extras.
  -- Fuerte: 300 + 25 + (30 * 2) = 385; subtotal = 385 * 2 = 770
  -- Bebida: 100 + 5 = 105; Agua: 50 + 7 = 57; Negativa: 60 + 0 = 60; Texto: 40 + 0 = 40
  -- Total: 770 + 105 + 57 + 60 + 40 = 1032
  v_delivery := public.create_public_digital_order(
    v_slug, 'Ana', '8095551111', '',
    jsonb_build_array(
      jsonb_build_object(
        'plato_id', v_fuerte_id,
        'quantity', 2,
        'options', jsonb_build_array(jsonb_build_object('option_id', v_opt_id, 'quantity', 2))
      ),
      jsonb_build_object('plato_id', v_bebida_id, 'quantity', 1),
      jsonb_build_object('plato_id', v_agua_id, 'quantity', 1),
      jsonb_build_object('plato_id', v_negativa_id, 'quantity', 1),
      jsonb_build_object('plato_id', v_texto_id, 'quantity', 1)
    ),
    'takeout', NULL, NULL, NULL, NULL, 'delivery', 18.4861, -69.9312, 'Casa azul'
  );
  PERFORM test_assert((v_delivery->>'total')::numeric = 1032, 'Delivery total includes surcharge once per unit plus option extras');

  SELECT * INTO v_order FROM public.digital_orders WHERE id = (v_delivery->>'order_id')::uuid;
  PERFORM test_assert(v_order.total = 1032, 'Stored order total includes delivery surcharges');
  PERFORM test_assert(v_order.delivery_mode = 'delivery', 'Stored order keeps delivery mode');

  SELECT * INTO v_item FROM public.digital_order_items
  WHERE order_id = v_order.id AND plato_id = v_fuerte_id;
  PERFORM test_assert(v_item.price_snapshot = 385, 'Main item price_snapshot adds surcharge once per unit, not per option');
  PERFORM test_assert(v_item.subtotal = 770, 'Main item subtotal includes surcharge for each unit');

  SELECT * INTO v_item FROM public.digital_order_items
  WHERE order_id = v_order.id AND plato_id = v_bebida_id;
  PERFORM test_assert(v_item.price_snapshot = 105, 'Delivery surcharge applies to matching category');

  SELECT * INTO v_item FROM public.digital_order_items
  WHERE order_id = v_order.id AND plato_id = v_agua_id;
  PERFORM test_assert(v_item.price_snapshot = 57, 'Dish without category uses General surcharge on delivery');

  SELECT * INTO v_item FROM public.digital_order_items
  WHERE order_id = v_order.id AND plato_id = v_negativa_id;
  PERFORM test_assert(v_item.price_snapshot = 60, 'Negative surcharge counts as 0 on delivery');

  SELECT * INTO v_item FROM public.digital_order_items
  WHERE order_id = v_order.id AND plato_id = v_texto_id;
  PERFORM test_assert(v_item.price_snapshot = 40, 'Non-numeric surcharge counts as 0 on delivery');

  -- Pickup: surcharge never applies.
  -- Fuerte: 300 * 2 = 600; Bebida: 100; Agua: 50; Negativa: 60; Texto: 40 => 850
  v_pickup := public.create_public_digital_order(
    v_slug, 'Luis', '8095552222', '',
    jsonb_build_array(
      jsonb_build_object('plato_id', v_fuerte_id, 'quantity', 2),
      jsonb_build_object('plato_id', v_bebida_id, 'quantity', 1),
      jsonb_build_object('plato_id', v_agua_id, 'quantity', 1),
      jsonb_build_object('plato_id', v_negativa_id, 'quantity', 1),
      jsonb_build_object('plato_id', v_texto_id, 'quantity', 1)
    ),
    'takeout', NULL, NULL, NULL, NULL, 'pickup'
  );
  PERFORM test_assert((v_pickup->>'total')::numeric = 850, 'Pickup total keeps base prices without surcharge');

  SELECT * INTO v_item FROM public.digital_order_items
  WHERE order_id = (v_pickup->>'order_id')::uuid AND plato_id = v_fuerte_id;
  PERFORM test_assert(v_item.price_snapshot = 300, 'Pickup price_snapshot keeps base price');
  SELECT * INTO v_item FROM public.digital_order_items
  WHERE order_id = (v_pickup->>'order_id')::uuid AND plato_id = v_agua_id;
  PERFORM test_assert(v_item.price_snapshot = 50, 'Pickup item without category keeps base price');

  -- In-store: requires configured table; surcharge never applies.
  INSERT INTO public.mesas_estado (id, tenant_id, sucursal_id, codigo_seguridad)
  VALUES (1, v_tenant_id, v_sucursal_id, '4321');

  v_in_store := public.create_public_digital_order(
    v_slug, 'Marta', '8095553333', '',
    jsonb_build_array(
      jsonb_build_object('plato_id', v_fuerte_id, 'quantity', 1),
      jsonb_build_object('plato_id', v_bebida_id, 'quantity', 1)
    ),
    'in_store', 1, '4321'
  );
  PERFORM test_assert((v_in_store->>'total')::numeric = 400, 'In-store total keeps base prices without surcharge');

  SELECT * INTO v_order FROM public.digital_orders WHERE id = (v_in_store->>'order_id')::uuid;
  PERFORM test_assert(v_order.order_type = 'in_store', 'In-store order keeps order type');
  PERFORM test_assert(v_order.total = 400, 'Stored in-store total keeps base prices');

  SELECT * INTO v_item FROM public.digital_order_items
  WHERE order_id = v_order.id AND plato_id = v_fuerte_id;
  PERFORM test_assert(v_item.price_snapshot = 300, 'In-store price_snapshot keeps base price');
END $$;
