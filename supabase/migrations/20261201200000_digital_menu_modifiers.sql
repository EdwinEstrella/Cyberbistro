-- ==============================================================================
-- Migration: Digital Menu Modifier Groups (Public & Link RPCs)
-- Part of Feature: menu-modifier-groups (Task T7)
-- Requires: 20261201190000_menu_modifier_groups.sql
-- ==============================================================================

-- 1. Internal helper: build active modifier_groups JSONB for a dish on eligible plans
CREATE OR REPLACE FUNCTION public.digital_menu_plato_modifier_groups(
  p_tenant_id uuid,
  p_plato_id  integer,
  p_plan      text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT CASE
    WHEN lower(trim(COALESCE(p_plan, ''))) NOT IN ('profesional', 'empresarial', 'corporativo')
      THEN '[]'::jsonb
    ELSE COALESCE((
      SELECT jsonb_agg(
        jsonb_build_object(
          'id',          mg.id,
          'nombre',      mg.nombre,
          'obligatorio', mg.obligatorio,
          'min_select',  mg.min_select,
          'max_select',  mg.max_select,
          'sort_order',  pmg.sort_order,
          'options',     COALESCE((
            SELECT jsonb_agg(
              jsonb_build_object(
                'id',           mo.id,
                'nombre',       mo.nombre,
                'precio_extra', mo.precio_extra,
                'max_cantidad', mo.max_cantidad,
                'disponible',   mo.disponible,
                'sort_order',   mo.sort_order
              )
              ORDER BY mo.sort_order, mo.created_at, mo.id
            )
            FROM public.modifier_options mo
            WHERE mo.group_id = mg.id
              AND mo.tenant_id = p_tenant_id
          ), '[]'::jsonb)
        )
        ORDER BY pmg.sort_order, mg.sort_order, mg.id
      )
      FROM public.plato_modifier_groups pmg
      JOIN public.modifier_groups mg
        ON mg.id = pmg.group_id
       AND mg.tenant_id = pmg.tenant_id
      WHERE pmg.tenant_id = p_tenant_id
        AND pmg.plato_id = p_plato_id
        AND mg.activo IS TRUE
    ), '[]'::jsonb)
  END;
$$;

-- 2. Internal helper: validate item modifier selections, compute server extra price, and build snapshot
CREATE OR REPLACE FUNCTION public.digital_menu_resolve_item_options(
  p_tenant_id uuid,
  p_plato_id  integer,
  p_plan      text,
  p_options   jsonb,
  OUT extra_unit_price numeric,
  OUT snapshot         jsonb
)
RETURNS record
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_supports_modifiers boolean;
  v_options            jsonb;
  v_entry              jsonb;
  v_opt_id_text        text;
  v_opt_id             uuid;
  v_opt_qty_num        numeric;
  v_opt_rec            record;
  v_grp_rec            record;
BEGIN
  extra_unit_price := 0;
  snapshot := NULL;

  IF p_options IS NULL OR jsonb_typeof(p_options) = 'null' THEN
    v_options := '[]'::jsonb;
  ELSIF jsonb_typeof(p_options) <> 'array' THEN
    RAISE EXCEPTION 'Formato de opciones inválido';
  ELSE
    v_options := p_options;
  END IF;

  v_supports_modifiers := (
    lower(trim(COALESCE(p_plan, ''))) IN ('profesional', 'empresarial', 'corporativo')
  );

  IF NOT v_supports_modifiers THEN
    IF jsonb_array_length(v_options) > 0 THEN
      RAISE EXCEPTION 'Una de las opciones seleccionadas no es válida para este plato';
    END IF;
    RETURN;
  END IF;

  -- Validate each option entry: object shape, UUID, positive integer quantity, linked active group, availability
  FOR v_entry IN SELECT * FROM jsonb_array_elements(v_options)
  LOOP
    IF jsonb_typeof(v_entry) <> 'object' THEN
      RAISE EXCEPTION 'Formato de opciones inválido';
    END IF;

    v_opt_id_text := NULLIF(trim(COALESCE(v_entry->>'option_id', '')), '');
    IF v_opt_id_text IS NULL
       OR v_opt_id_text !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      RAISE EXCEPTION 'Una de las opciones seleccionadas no es válida para este plato';
    END IF;
    v_opt_id := v_opt_id_text::uuid;

    IF NOT (v_entry ? 'quantity') OR jsonb_typeof(v_entry->'quantity') <> 'number' THEN
      RAISE EXCEPTION 'Cantidad de opción inválida';
    END IF;

    v_opt_qty_num := (v_entry->>'quantity')::numeric;
    IF v_opt_qty_num <> trunc(v_opt_qty_num) OR v_opt_qty_num < 1 OR v_opt_qty_num > 999 THEN
      RAISE EXCEPTION 'Cantidad de opción inválida';
    END IF;

    SELECT
      mo.id,
      mo.nombre,
      mo.disponible
    INTO v_opt_rec
    FROM public.modifier_options mo
    JOIN public.modifier_groups mg
      ON mg.id = mo.group_id
     AND mg.tenant_id = mo.tenant_id
    JOIN public.plato_modifier_groups pmg
      ON pmg.group_id = mg.id
     AND pmg.tenant_id = mg.tenant_id
     AND pmg.plato_id = p_plato_id
    WHERE mo.id = v_opt_id
      AND mo.tenant_id = p_tenant_id
      AND mg.activo IS TRUE
    LIMIT 1;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Una de las opciones seleccionadas no es válida para este plato';
    END IF;

    IF v_opt_rec.disponible IS NOT TRUE THEN
      RAISE EXCEPTION 'La opción "%" está agotada', v_opt_rec.nombre;
    END IF;
  END LOOP;

  -- Enforce per-option max_cantidad after merging duplicate option_id entries
  SELECT
    mo.nombre,
    mo.max_cantidad
  INTO v_opt_rec
  FROM (
    SELECT
      (e->>'option_id')::uuid AS option_id,
      SUM(((e->>'quantity')::numeric)::integer) AS total_qty
    FROM jsonb_array_elements(v_options) e
    GROUP BY (e->>'option_id')::uuid
  ) agg
  JOIN public.modifier_options mo
    ON mo.id = agg.option_id
   AND mo.tenant_id = p_tenant_id
  WHERE agg.total_qty > mo.max_cantidad
  ORDER BY mo.sort_order, mo.id
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'La opción "%" permite máximo % por plato', v_opt_rec.nombre, v_opt_rec.max_cantidad;
  END IF;

  -- Enforce group min/max across all active groups linked to the dish (required => min >= 1)
  FOR v_grp_rec IN
    WITH agg AS (
      SELECT
        (e->>'option_id')::uuid AS option_id,
        SUM(((e->>'quantity')::numeric)::integer) AS total_qty
      FROM jsonb_array_elements(v_options) e
      GROUP BY (e->>'option_id')::uuid
    )
    SELECT
      mg.id,
      mg.nombre,
      CASE
        WHEN mg.obligatorio THEN GREATEST(1, GREATEST(0, mg.min_select))
        ELSE GREATEST(0, mg.min_select)
      END AS eff_min,
      mg.max_select,
      COALESCE(SUM(agg.total_qty), 0)::integer AS selected_qty
    FROM public.plato_modifier_groups pmg
    JOIN public.modifier_groups mg
      ON mg.id = pmg.group_id
     AND mg.tenant_id = pmg.tenant_id
    LEFT JOIN public.modifier_options mo
      ON mo.group_id = mg.id
     AND mo.tenant_id = mg.tenant_id
    LEFT JOIN agg
      ON agg.option_id = mo.id
    WHERE pmg.tenant_id = p_tenant_id
      AND pmg.plato_id = p_plato_id
      AND mg.activo IS TRUE
    GROUP BY mg.id, mg.nombre, mg.obligatorio, mg.min_select, mg.max_select, pmg.sort_order, mg.sort_order
    ORDER BY pmg.sort_order, mg.sort_order, mg.id
  LOOP
    IF v_grp_rec.selected_qty < v_grp_rec.eff_min THEN
      RAISE EXCEPTION 'Debes elegir al menos % opción(es) en "%"', v_grp_rec.eff_min, v_grp_rec.nombre;
    END IF;
    IF v_grp_rec.selected_qty > v_grp_rec.max_select THEN
      RAISE EXCEPTION 'Puedes elegir como máximo % opción(es) en "%"', v_grp_rec.max_select, v_grp_rec.nombre;
    END IF;
  END LOOP;

  -- Build deterministic immutable snapshot and sum extra unit price
  IF jsonb_array_length(v_options) > 0 THEN
    WITH agg AS (
      SELECT
        (e->>'option_id')::uuid AS option_id,
        SUM(((e->>'quantity')::numeric)::integer)::integer AS total_qty
      FROM jsonb_array_elements(v_options) e
      GROUP BY (e->>'option_id')::uuid
    ),
    resolved AS (
      SELECT
        mg.id AS group_id,
        mg.nombre AS group_name,
        mo.id AS option_id,
        mo.nombre AS option_name,
        round(mo.precio_extra, 2) AS extra_price,
        agg.total_qty AS quantity,
        pmg.sort_order AS link_sort,
        mg.sort_order AS group_sort,
        mo.sort_order AS option_sort,
        mo.created_at AS option_created_at
      FROM agg
      JOIN public.modifier_options mo
        ON mo.id = agg.option_id
       AND mo.tenant_id = p_tenant_id
      JOIN public.modifier_groups mg
        ON mg.id = mo.group_id
       AND mg.tenant_id = mo.tenant_id
      JOIN public.plato_modifier_groups pmg
        ON pmg.group_id = mg.id
       AND pmg.tenant_id = mg.tenant_id
       AND pmg.plato_id = p_plato_id
      WHERE mg.activo IS TRUE
    )
    SELECT
      COALESCE(SUM(extra_price * quantity), 0),
      jsonb_agg(
        jsonb_build_object(
          'group_id',    group_id,
          'group_name',  group_name,
          'option_id',   option_id,
          'option_name', option_name,
          'extra_price', extra_price,
          'quantity',    quantity
        )
        ORDER BY link_sort, group_sort, group_id, option_sort, option_created_at, option_id
      )
    INTO extra_unit_price, snapshot
    FROM resolved;
  END IF;
END;
$$;

-- 3. Redefine get_public_digital_menu (adds modifier_groups per item on eligible plans)
CREATE OR REPLACE FUNCTION public.get_public_digital_menu(p_public_slug text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_settings       public.digital_menu_settings%ROWTYPE;
  v_tenant         public.tenants%ROWTYPE;
  v_items          jsonb;
  v_cantidad_mesas integer;
  v_use_calendar   boolean;
  v_today          date;
  v_isodow         smallint;
  v_public_contact jsonb;
BEGIN
  SELECT * INTO v_settings
  FROM public.digital_menu_settings
  WHERE public_slug = lower(trim(p_public_slug))
    AND enabled IS TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('settings', NULL, 'items', '[]'::jsonb, 'cantidad_mesas', 0, 'contact', '{}'::jsonb);
  END IF;

  SELECT * INTO v_tenant
  FROM public.tenants
  WHERE id = v_settings.tenant_id
    AND COALESCE(activa, true) IS TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('settings', NULL, 'items', '[]'::jsonb, 'cantidad_mesas', 0, 'contact', '{}'::jsonb);
  END IF;

  -- Sanitize public contact info: never expose suggestion_email to anon clients
  v_public_contact := COALESCE(v_settings.public_contact, '{}'::jsonb) - 'suggestion_email';

  v_use_calendar := (
    v_settings.menu_id IS NOT NULL
    AND lower(trim(COALESCE(v_tenant.plan, ''))) IN ('profesional', 'empresarial', 'corporativo')
  );

  IF v_use_calendar THEN
    v_today  := public.menu_business_today(v_settings.tenant_id);
    v_isodow := public.menu_business_isodow(v_settings.tenant_id, v_today);

    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id',              mi.id,
        'plato_id',        p.id,
        'name',            COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre),
        'description',     NULLIF(trim(COALESCE(dmi.description, '')), ''),
        'image_url',       NULLIF(trim(COALESCE(dmi.image_url, '')), ''),
        'price',           p.precio,
        'category',        COALESCE(NULLIF(trim(p.categoria), ''), 'General'),
        'sort_order',      COALESCE(mi.sort_order, 0),
        'modifier_groups', public.digital_menu_plato_modifier_groups(v_settings.tenant_id, p.id, v_tenant.plan)
      )
      ORDER BY
        COALESCE(NULLIF(trim(p.categoria), ''), 'General'),
        COALESCE(mi.sort_order, 0),
        COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre)
    ), '[]'::jsonb)
    INTO v_items
    FROM public.menu_items mi
    JOIN public.platos p ON p.id = mi.plato_id AND p.tenant_id = mi.tenant_id
    LEFT JOIN LATERAL (
      SELECT description, image_url
      FROM public.digital_menu_items d
      WHERE d.plato_id = p.id AND d.tenant_id = p.tenant_id
      ORDER BY d.updated_at DESC
      LIMIT 1
    ) dmi ON true
    WHERE mi.menu_id = v_settings.menu_id
      AND v_isodow = ANY(mi.weekdays)
      AND p.id IN (
        SELECT plato_id
        FROM public.get_menu_today_plato_ids(v_settings.menu_id, v_settings.tenant_id, v_settings.sucursal_id)
      );
  ELSE
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id',              COALESCE(dmi.id, gen_random_uuid()),
        'plato_id',        p.id,
        'name',            COALESCE(NULLIF(trim(dmi.display_name), ''), p.nombre),
        'description',     NULLIF(trim(COALESCE(dmi.description, '')), ''),
        'image_url',       NULLIF(trim(COALESCE(dmi.image_url, '')), ''),
        'price',           p.precio,
        'category',        COALESCE(NULLIF(trim(p.categoria), ''), 'General'),
        'sort_order',      COALESCE(dmi.sort_order, 0),
        'modifier_groups', public.digital_menu_plato_modifier_groups(v_settings.tenant_id, p.id, v_tenant.plan)
      )
      ORDER BY
        COALESCE(NULLIF(trim(p.categoria), ''), 'General'),
        COALESCE(dmi.sort_order, 0),
        COALESCE(NULLIF(trim(dmi.display_name), ''), p.nombre)
    ), '[]'::jsonb)
    INTO v_items
    FROM public.platos p
    LEFT JOIN public.digital_menu_items dmi
      ON p.id = dmi.plato_id AND p.tenant_id = dmi.tenant_id
    WHERE p.tenant_id = v_settings.tenant_id
      AND p.disponible IS TRUE
      AND COALESCE(dmi.visible, true) IS TRUE
      AND (v_settings.sucursal_id IS NULL OR p.sucursal_id IS NULL OR p.sucursal_id = v_settings.sucursal_id);
  END IF;

  -- Resolve table count: prefer sucursal-level when the menu is sucursal-scoped
  IF v_settings.sucursal_id IS NOT NULL THEN
    SELECT COALESCE(
      NULLIF((SELECT cantidad_mesas FROM public.sucursales
       WHERE id = v_settings.sucursal_id AND tenant_id = v_settings.tenant_id LIMIT 1), 0),
      COALESCE(v_tenant.cantidad_mesas, 0)
    ) INTO v_cantidad_mesas;
  ELSE
    v_cantidad_mesas := COALESCE(v_tenant.cantidad_mesas, 0);
  END IF;

  RETURN jsonb_build_object(
    'settings', jsonb_build_object(
      'id',            v_settings.id,
      'tenant_id',     v_settings.tenant_id,
      'sucursal_id',   v_settings.sucursal_id,
      'public_slug',   v_settings.public_slug,
      'menu_id',       v_settings.menu_id,
      'title',         COALESCE(NULLIF(trim(v_settings.title), ''), v_tenant.nombre_negocio),
      'description',   NULLIF(trim(COALESCE(v_settings.description, '')), ''),
      'logo_url',      COALESCE(NULLIF(trim(v_settings.logo_url), ''), NULLIF(trim(COALESCE(v_tenant.logo_url, '')), '')),
      'banner_url',    NULLIF(trim(COALESCE(v_settings.banner_url, '')), ''),
      'business_name', v_tenant.nombre_negocio,
      'phone',         v_tenant.telefono,
      'address',       v_tenant.direccion,
      'currency',      COALESCE(v_tenant.moneda, 'DOP')
    ),
    'items',           v_items,
    'cantidad_mesas',  v_cantidad_mesas,
    'contact',         v_public_contact
  );
END;
$$;

-- 4. Redefine create_public_digital_order (validates options, computes price_snapshot server-side, stores opciones)
CREATE OR REPLACE FUNCTION public.create_public_digital_order(
  p_public_slug        text,
  p_customer_name      text,
  p_customer_phone     text,
  p_notes              text,
  p_items              jsonb,
  p_order_type         text             DEFAULT 'takeout',   -- 'takeout' | 'in_store'
  p_mesa_numero        integer          DEFAULT NULL,
  p_mesa_codigo        text             DEFAULT NULL,         -- 4-digit code for in_store
  p_client_session_id  text             DEFAULT NULL,         -- browser session token
  p_party_size         integer          DEFAULT NULL,         -- number of diners (1..99)
  p_delivery_mode      text             DEFAULT 'pickup', -- 'pickup' | 'delivery' (delivery only for takeout)
  p_delivery_lat       double precision DEFAULT NULL,
  p_delivery_lng       double precision DEFAULT NULL,
  p_delivery_reference text             DEFAULT NULL      -- free-text reference point / address
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_settings         public.digital_menu_settings%ROWTYPE;
  v_tenant_active    boolean;
  v_tenant_mesas     integer;
  v_tenant_plan      text;
  v_use_calendar     boolean;
  v_order_id         uuid;
  v_total            numeric := 0;
  v_item             jsonb;
  v_plato_id         integer;
  v_quantity         integer;
  v_item_notes       text;
  v_row              record;
  v_extra_unit_price numeric;
  v_options_snapshot jsonb;
  v_unit_price       numeric;
  v_subtotal         numeric;
  v_stored_code      text;
  v_active_orders    integer;
  v_numero_pedido    integer;
  v_today            date;
  v_isodow           smallint;
  v_delivery_mode    text := lower(trim(COALESCE(p_delivery_mode, 'pickup')));
  v_delivery_ref     text := NULLIF(left(trim(COALESCE(p_delivery_reference, '')), 300), '');
BEGIN
  -- ── Basic input validation ──────────────────────────────────────────────────
  IF length(trim(COALESCE(p_customer_name, ''))) < 2
     OR length(trim(COALESCE(p_customer_name, ''))) > 120 THEN
    RAISE EXCEPTION 'El nombre es obligatorio';
  END IF;

  IF length(trim(COALESCE(p_customer_phone, ''))) > 40 THEN
    RAISE EXCEPTION 'El teléfono es demasiado largo';
  END IF;

  IF length(trim(COALESCE(p_notes, ''))) > 500 THEN
    RAISE EXCEPTION 'La nota es demasiado larga';
  END IF;

  IF jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) = 0
     OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'El pedido debe incluir al menos un producto';
  END IF;

  IF COALESCE(p_order_type, 'takeout') NOT IN ('takeout', 'in_store') THEN
    RAISE EXCEPTION 'Tipo de pedido inválido';
  END IF;

  IF p_party_size IS NOT NULL THEN
    IF p_party_size < 1 OR p_party_size > 99 THEN
      RAISE EXCEPTION 'Cantidad de personas inválida';
    END IF;
  END IF;

  -- ── Delivery validation (home delivery exists only for public takeout orders) ──
  IF v_delivery_mode NOT IN ('pickup', 'delivery') THEN
    RAISE EXCEPTION 'Tipo de entrega inválido';
  END IF;

  IF v_delivery_mode = 'delivery' THEN
    IF COALESCE(p_order_type, 'takeout') <> 'takeout' THEN
      RAISE EXCEPTION 'La entrega a domicilio solo aplica a pedidos para llevar';
    END IF;

    IF length(trim(COALESCE(p_customer_phone, ''))) = 0 THEN
      RAISE EXCEPTION 'El teléfono es obligatorio para entregas a domicilio';
    END IF;

    IF length(trim(COALESCE(p_delivery_reference, ''))) > 300 THEN
      RAISE EXCEPTION 'La referencia de entrega es demasiado larga';
    END IF;

    IF (p_delivery_lat IS NULL) <> (p_delivery_lng IS NULL) THEN
      RAISE EXCEPTION 'Ubicación de entrega inválida';
    END IF;

    IF p_delivery_lat IS NOT NULL AND (
         p_delivery_lat NOT BETWEEN -90 AND 90
         OR p_delivery_lng NOT BETWEEN -180 AND 180
       ) THEN
      RAISE EXCEPTION 'Ubicación de entrega inválida';
    END IF;

    IF p_delivery_lat IS NULL AND v_delivery_ref IS NULL THEN
      RAISE EXCEPTION 'Indica tu ubicación o un punto de referencia para la entrega';
    END IF;
  END IF;

  -- ── Resolve menu settings ───────────────────────────────────────────────────
  SELECT * INTO v_settings
  FROM public.digital_menu_settings
  WHERE public_slug = lower(trim(p_public_slug))
    AND enabled IS TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'El menú no está disponible';
  END IF;

  SELECT COALESCE(t.activa, true), COALESCE(t.cantidad_mesas, 0), t.plan
  INTO v_tenant_active, v_tenant_mesas, v_tenant_plan
  FROM public.tenants t
  WHERE t.id = v_settings.tenant_id
  LIMIT 1;

  IF COALESCE(v_tenant_active, false) IS NOT TRUE THEN
    RAISE EXCEPTION 'El menú no está disponible';
  END IF;

  v_use_calendar := (
    v_settings.menu_id IS NOT NULL
    AND lower(trim(COALESCE(v_tenant_plan, ''))) IN ('profesional', 'empresarial', 'corporativo')
  );

  IF v_use_calendar THEN
    v_today  := public.menu_business_today(v_settings.tenant_id);
    v_isodow := public.menu_business_isodow(v_settings.tenant_id, v_today);
  END IF;

  -- ── In-store: validate table number and code ─────────────────────────────
  IF p_order_type = 'in_store' THEN
    IF v_settings.sucursal_id IS NOT NULL THEN
      SELECT COALESCE(
        NULLIF((SELECT cantidad_mesas FROM public.sucursales
         WHERE id = v_settings.sucursal_id AND tenant_id = v_settings.tenant_id LIMIT 1), 0),
        COALESCE(v_tenant_mesas, 0)
      ) INTO v_tenant_mesas;
    END IF;

    IF p_mesa_numero IS NULL OR p_mesa_numero < 1 THEN
      RAISE EXCEPTION 'Debes seleccionar una mesa';
    END IF;

    IF p_mesa_numero > v_tenant_mesas THEN
      RAISE EXCEPTION 'Mesa inválida';
    END IF;

    IF length(trim(COALESCE(p_mesa_codigo, ''))) = 0 THEN
      RAISE EXCEPTION 'El código de mesa es obligatorio';
    END IF;

    SELECT me.codigo_seguridad INTO v_stored_code
    FROM public.mesas_estado me
    WHERE me.tenant_id   = v_settings.tenant_id
      AND me.sucursal_id IS NOT DISTINCT FROM v_settings.sucursal_id
      AND me.id          = p_mesa_numero
    LIMIT 1;

    IF v_stored_code IS NULL THEN
      RAISE EXCEPTION 'El código de mesa no ha sido configurado. Pide asistencia al personal.';
    END IF;

    IF trim(p_mesa_codigo) <> v_stored_code THEN
      RAISE EXCEPTION 'Código de mesa incorrecto';
    END IF;

    IF p_client_session_id IS NOT NULL AND length(trim(p_client_session_id)) > 0 THEN
      SELECT COUNT(*) INTO v_active_orders
      FROM public.digital_orders
      WHERE tenant_id         = v_settings.tenant_id
        AND sucursal_id       IS NOT DISTINCT FROM v_settings.sucursal_id
        AND client_session_id = trim(p_client_session_id)
        AND status = 'pending';

      IF v_active_orders > 0 THEN
        RAISE EXCEPTION 'Ya tenés un pedido activo. Pedí asistencia al personal para más pedidos.';
      END IF;
    END IF;
  END IF;

  -- ── Assign sequential order number (per tenant) ─────────────────────────
  INSERT INTO public.tenant_order_counters (tenant_id, next_numero)
  VALUES (v_settings.tenant_id, 2)
  ON CONFLICT (tenant_id) DO UPDATE
    SET next_numero = tenant_order_counters.next_numero + 1
  RETURNING next_numero - 1 INTO v_numero_pedido;

  -- ── Insert order ─────────────────────────────────────────────────────────
  INSERT INTO public.digital_orders (
    tenant_id, sucursal_id, customer_name, customer_phone, notes,
    status, total, order_type, mesa_numero, client_session_id, numero_pedido,
    party_size, delivery_mode, delivery_lat, delivery_lng, delivery_reference
  )
  VALUES (
    v_settings.tenant_id,
    v_settings.sucursal_id,
    trim(p_customer_name),
    NULLIF(trim(COALESCE(p_customer_phone, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    'pending',
    0,
    COALESCE(p_order_type, 'takeout'),
    CASE WHEN p_order_type = 'in_store' THEN p_mesa_numero ELSE NULL END,
    NULLIF(trim(COALESCE(p_client_session_id, '')), ''),
    v_numero_pedido,
    p_party_size,
    v_delivery_mode,
    CASE WHEN v_delivery_mode = 'delivery' THEN p_delivery_lat ELSE NULL END,
    CASE WHEN v_delivery_mode = 'delivery' THEN p_delivery_lng ELSE NULL END,
    CASE WHEN v_delivery_mode = 'delivery' THEN v_delivery_ref ELSE NULL END
  )
  RETURNING id INTO v_order_id;

  -- ── Insert items ──────────────────────────────────────────────────────────
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    v_plato_id   := NULLIF(v_item->>'plato_id', '')::integer;
    v_quantity   := GREATEST(1, LEAST(99, COALESCE(NULLIF(v_item->>'quantity', '')::integer, 1)));
    v_item_notes := NULLIF(left(trim(COALESCE(v_item->>'notes', '')), 300), '');

    IF v_use_calendar THEN
      IF v_plato_id IS NULL OR NOT EXISTS (
        SELECT 1
        FROM public.get_menu_today_plato_ids(v_settings.menu_id, v_settings.tenant_id, v_settings.sucursal_id)
        WHERE plato_id = v_plato_id
      ) THEN
        RAISE EXCEPTION 'Uno de los productos ya no está disponible';
      END IF;

      SELECT
        p.id,
        COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre) AS item_name,
        p.precio
      INTO v_row
      FROM public.platos p
      LEFT JOIN public.menu_items mi
        ON mi.plato_id = p.id AND mi.menu_id = v_settings.menu_id AND v_isodow = ANY(mi.weekdays)
      WHERE p.tenant_id = v_settings.tenant_id
        AND p.id = v_plato_id
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Uno de los productos ya no está disponible';
      END IF;
    ELSE
      SELECT
        p.id,
        COALESCE(NULLIF(trim(dmi.display_name), ''), p.nombre) AS item_name,
        p.precio
      INTO v_row
      FROM public.platos p
      LEFT JOIN public.digital_menu_items dmi
        ON dmi.plato_id = p.id AND dmi.tenant_id = p.tenant_id
      WHERE p.tenant_id   = v_settings.tenant_id
        AND p.id          = v_plato_id
        AND p.disponible IS TRUE
        AND (dmi.id IS NULL OR dmi.visible IS TRUE)
        AND (v_settings.sucursal_id IS NULL OR p.sucursal_id IS NULL OR p.sucursal_id = v_settings.sucursal_id)
      LIMIT 1;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Uno de los productos ya no está disponible';
      END IF;
    END IF;

    SELECT r.extra_unit_price, r.snapshot
    INTO v_extra_unit_price, v_options_snapshot
    FROM public.digital_menu_resolve_item_options(
      v_settings.tenant_id,
      v_row.id,
      v_tenant_plan,
      v_item->'options'
    ) AS r;

    v_unit_price := v_row.precio + COALESCE(v_extra_unit_price, 0);
    v_subtotal   := v_unit_price * v_quantity;
    v_total      := v_total + v_subtotal;

    INSERT INTO public.digital_order_items (
      tenant_id, order_id, plato_id, name_snapshot, price_snapshot,
      quantity, notes, subtotal, opciones
    )
    VALUES (
      v_settings.tenant_id, v_order_id, v_row.id, v_row.item_name,
      v_unit_price, v_quantity, v_item_notes, v_subtotal, v_options_snapshot
    );
  END LOOP;

  UPDATE public.digital_orders SET total = v_total WHERE id = v_order_id;

  RETURN jsonb_build_object(
    'order_id',      v_order_id,
    'total',         v_total,
    'status',        'pending',
    'numero_pedido', v_numero_pedido
  );
END;
$$;

-- 5. Redefine get_menu_by_link (adds modifier_groups per item on eligible plans)
CREATE OR REPLACE FUNCTION public.get_menu_by_link(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_link         public.menu_links%ROWTYPE;
  v_menu         public.menus%ROWTYPE;
  v_tenant       public.tenants%ROWTYPE;
  v_settings     public.digital_menu_settings%ROWTYPE;
  v_today        date;
  v_isodow       smallint;
  v_available    boolean := true;
  v_reason       text := NULL;
  v_items        jsonb := '[]'::jsonb;
  v_extras       jsonb := '[]'::jsonb;
  v_company_name text := NULL;
  v_credit_limit numeric := NULL;
  v_plan         text := NULL;
  v_restaurant   jsonb;
BEGIN
  SELECT * INTO v_link
  FROM public.menu_links
  WHERE token = trim(p_token)
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'available', false,
      'reason', 'MENU_NOT_AVAILABLE',
      'items', '[]'::jsonb,
      'extras', '[]'::jsonb
    );
  END IF;

  SELECT * INTO v_tenant
  FROM public.tenants
  WHERE id = v_link.tenant_id
    AND COALESCE(activa, true) IS TRUE
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'available', false,
      'reason', 'MENU_NOT_AVAILABLE',
      'items', '[]'::jsonb,
      'extras', '[]'::jsonb
    );
  END IF;

  v_plan := lower(trim(COALESCE(v_tenant.plan, '')));
  v_today := public.menu_business_today(v_link.tenant_id);
  v_isodow := public.menu_business_isodow(v_link.tenant_id, v_today);

  IF NOT v_link.enabled THEN
    v_available := false;
    v_reason := 'LINK_DISABLED';
  ELSIF v_plan NOT IN ('empresarial', 'corporativo') THEN
    v_available := false;
    v_reason := 'PLAN_REQUIRED';
  ELSE
    SELECT * INTO v_menu FROM public.menus WHERE id = v_link.menu_id;
    IF NOT FOUND THEN
      v_available := false;
      v_reason := 'MENU_NOT_AVAILABLE';
    ELSIF v_menu.schedule_mode = 'weekly' AND (v_menu.week_start IS NULL OR v_today < v_menu.week_start OR v_today > (v_menu.week_start + 6)) THEN
      v_available := false;
      v_reason := 'MENU_NOT_AVAILABLE';
    END IF;
  END IF;

  IF v_link.link_type = 'company' AND v_link.customer_id IS NOT NULL THEN
    SELECT name, credit_limit INTO v_company_name, v_credit_limit
    FROM public.customers
    WHERE id = v_link.customer_id;

    -- Credit limit auto-block (corporativo only)
    IF v_available AND v_plan = 'corporativo' AND v_credit_limit IS NOT NULL THEN
      IF public.company_credit_used_internal(v_link.tenant_id, v_link.customer_id) >= v_credit_limit THEN
        v_available := false;
        v_reason := 'CREDIT_LIMIT_REACHED';
      END IF;
    END IF;
  END IF;

  SELECT * INTO v_settings
  FROM public.digital_menu_settings
  WHERE tenant_id = v_link.tenant_id
    AND (sucursal_id IS NULL OR sucursal_id = v_link.sucursal_id)
  ORDER BY (sucursal_id = v_link.sucursal_id) DESC NULLS LAST
  LIMIT 1;

  v_restaurant := jsonb_build_object(
    'title',         COALESCE(NULLIF(trim(v_settings.title), ''), v_tenant.nombre_negocio),
    'description',   NULLIF(trim(COALESCE(v_settings.description, '')), ''),
    'logo_url',      COALESCE(NULLIF(trim(v_settings.logo_url), ''), NULLIF(trim(COALESCE(v_tenant.logo_url, '')), '')),
    'banner_url',    NULLIF(trim(COALESCE(v_settings.banner_url, '')), ''),
    'business_name', v_tenant.nombre_negocio,
    'phone',         v_tenant.telefono,
    'address',       v_tenant.direccion,
    'currency',      COALESCE(v_tenant.moneda, 'DOP'),
    'theme',         v_settings.theme
  );

  IF v_available THEN
    -- Main dishes
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'id',              mi.id,
        'plato_id',        p.id,
        'name',            COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre),
        'description',     NULLIF(trim(COALESCE(dmi.description, '')), ''),
        'image_url',       NULLIF(trim(COALESCE(dmi.image_url, '')), ''),
        'price',           p.precio,
        'category',        COALESCE(NULLIF(trim(p.categoria), ''), 'General'),
        'sort_order',      COALESCE(mi.sort_order, 0),
        'modifier_groups', public.digital_menu_plato_modifier_groups(v_link.tenant_id, p.id, v_plan)
      )
      ORDER BY
        COALESCE(NULLIF(trim(p.categoria), ''), 'General'),
        COALESCE(mi.sort_order, 0),
        COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre)
    ), '[]'::jsonb)
    INTO v_items
    FROM public.menu_items mi
    JOIN public.platos p ON p.id = mi.plato_id AND p.tenant_id = mi.tenant_id
    LEFT JOIN LATERAL (
      SELECT description, image_url
      FROM public.digital_menu_items d
      WHERE d.plato_id = p.id AND d.tenant_id = p.tenant_id
      ORDER BY d.updated_at DESC
      LIMIT 1
    ) dmi ON true
    WHERE mi.menu_id = v_link.menu_id
      AND p.disponible IS TRUE
      AND p.is_extra IS FALSE
      AND v_isodow = ANY(mi.weekdays)
      AND NOT EXISTS (
        SELECT 1 FROM public.plato_sold_out so
        WHERE so.tenant_id = v_link.tenant_id
          AND so.plato_id = p.id
          AND so.sold_out_date = v_today
      )
      AND (p.sucursal_id IS NULL OR p.sucursal_id = v_link.sucursal_id);

    -- Extras if allowed
    IF v_link.allow_extras IS TRUE THEN
      SELECT COALESCE(jsonb_agg(
        jsonb_build_object(
          'id',          mi.id,
          'plato_id',    p.id,
          'name',        COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre),
          'description', NULLIF(trim(COALESCE(dmi.description, '')), ''),
          'image_url',   NULLIF(trim(COALESCE(dmi.image_url, '')), ''),
          'price',       p.precio,
          'category',    COALESCE(NULLIF(trim(p.categoria), ''), 'Extras'),
          'sort_order',  COALESCE(mi.sort_order, 0)
        )
        ORDER BY
          COALESCE(mi.sort_order, 0),
          COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre)
      ), '[]'::jsonb)
      INTO v_extras
      FROM public.menu_items mi
      JOIN public.platos p ON p.id = mi.plato_id AND p.tenant_id = mi.tenant_id
      LEFT JOIN LATERAL (
        SELECT description, image_url
        FROM public.digital_menu_items d
        WHERE d.plato_id = p.id AND d.tenant_id = p.tenant_id
        ORDER BY d.updated_at DESC
        LIMIT 1
      ) dmi ON true
      WHERE mi.menu_id = v_link.menu_id
        AND p.disponible IS TRUE
        AND p.is_extra IS TRUE
        AND v_isodow = ANY(mi.weekdays)
        AND NOT EXISTS (
          SELECT 1 FROM public.plato_sold_out so
          WHERE so.tenant_id = v_link.tenant_id
            AND so.plato_id = p.id
            AND so.sold_out_date = v_today
        )
        AND (p.sucursal_id IS NULL OR p.sucursal_id = v_link.sucursal_id);
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'available',      v_available,
    'reason',         v_reason,
    'label',          v_link.label,
    'link_type',      v_link.link_type,
    'allow_extras',   v_link.allow_extras,
    'require_roster', COALESCE(v_link.require_roster, false),
    'company_name',   v_company_name,
    'restaurant',     v_restaurant,
    'settings',       v_restaurant,
    'items',          v_items,
    'extras',         v_extras
  );
END;
$$;

-- 6. Redefine create_order_by_link (validates options, computes price_snapshot server-side, stores opciones, preserves extras)
CREATE OR REPLACE FUNCTION public.create_order_by_link(
  p_token         text,
  p_employee_name text,
  p_notes         text,
  p_items         jsonb,
  p_session_id    text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_link                    public.menu_links%ROWTYPE;
  v_menu                    public.menus%ROWTYPE;
  v_tenant                  public.tenants%ROWTYPE;
  v_plan                    text;
  v_today                   date;
  v_isodow                  smallint;
  v_order_id                uuid;
  v_parent_item_id          uuid;
  v_numero_pedido           integer;
  v_order_total             numeric := 0;
  v_item                    jsonb;
  v_plato_id                integer;
  v_quantity                integer;
  v_item_notes              text;
  v_main_row                record;
  v_extra_unit_price        numeric;
  v_options_snapshot        jsonb;
  v_unit_price              numeric;
  v_subtotal                numeric;
  v_extra                   jsonb;
  v_extra_plato_id          integer;
  v_extra_quantity          integer;
  v_extra_row               record;
  v_extra_subtotal          numeric;
  v_trimmed_emp             text;
  v_pending_count           integer;
  v_norm_doc                text;
  v_norm_name               text;
  v_matched_employee_name   text := NULL;
  v_credit_limit            numeric := NULL;
BEGIN
  -- 1. Validate link
  SELECT * INTO v_link
  FROM public.menu_links
  WHERE token = trim(p_token)
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'MENU_NOT_AVAILABLE';
  END IF;

  IF NOT v_link.enabled THEN
    RAISE EXCEPTION 'LINK_DISABLED';
  END IF;

  -- 2. Validate tenant & plan
  SELECT * INTO v_tenant
  FROM public.tenants
  WHERE id = v_link.tenant_id
  LIMIT 1;

  IF COALESCE(v_tenant.activa, true) IS NOT TRUE THEN
    RAISE EXCEPTION 'MENU_NOT_AVAILABLE';
  END IF;

  v_plan := lower(trim(COALESCE(v_tenant.plan, '')));
  IF v_plan NOT IN ('empresarial', 'corporativo') THEN
    RAISE EXCEPTION 'PLAN_REQUIRED';
  END IF;

  -- 3. Validate schedule
  v_today := public.menu_business_today(v_link.tenant_id);
  v_isodow := public.menu_business_isodow(v_link.tenant_id, v_today);

  SELECT * INTO v_menu FROM public.menus WHERE id = v_link.menu_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MENU_NOT_AVAILABLE';
  END IF;

  IF v_menu.schedule_mode = 'weekly' AND (v_menu.week_start IS NULL OR v_today < v_menu.week_start OR v_today > (v_menu.week_start + 6)) THEN
    RAISE EXCEPTION 'MENU_NOT_AVAILABLE';
  END IF;

  -- 4. Validate employee / customer name & optional roster check
  IF v_link.require_roster IS TRUE AND v_plan = 'corporativo' THEN
    v_norm_doc := public.menu_link_normalize_cedula(p_employee_name);
    v_norm_name := public.menu_link_normalize_name(p_employee_name);

    IF length(v_norm_doc) = 11 THEN
      -- Match by cédula (11 digits)
      SELECT full_name INTO v_matched_employee_name
      FROM public.menu_link_employees
      WHERE menu_link_id = v_link.id
        AND tenant_id = v_link.tenant_id
        AND document_id = v_norm_doc
        AND active IS TRUE
      LIMIT 1;
    ELSE
      -- Match by normalized full name
      SELECT full_name INTO v_matched_employee_name
      FROM public.menu_link_employees
      WHERE menu_link_id = v_link.id
        AND tenant_id = v_link.tenant_id
        AND public.menu_link_normalize_name(full_name) = v_norm_name
        AND active IS TRUE
      LIMIT 1;
    END IF;

    IF v_matched_employee_name IS NULL THEN
      RAISE EXCEPTION 'EMPLOYEE_NOT_AUTHORIZED';
    END IF;

    -- Store canonical roster full_name
    v_trimmed_emp := v_matched_employee_name;
  ELSE
    -- Default name handling (require_roster ignored if not corporativo or if false)
    v_trimmed_emp := trim(COALESCE(p_employee_name, ''));
    IF v_link.link_type = 'company' THEN
      IF length(v_trimmed_emp) < 2 OR length(v_trimmed_emp) > 80 THEN
        RAISE EXCEPTION 'INVALID_EMPLOYEE_NAME';
      END IF;
    ELSE
      IF length(v_trimmed_emp) > 0 AND (length(v_trimmed_emp) < 2 OR length(v_trimmed_emp) > 80) THEN
        RAISE EXCEPTION 'INVALID_EMPLOYEE_NAME';
      END IF;
      IF length(v_trimmed_emp) = 0 THEN
        v_trimmed_emp := 'Cliente';
      END IF;
    END IF;
  END IF;

  -- 5. Validate notes
  IF length(trim(COALESCE(p_notes, ''))) > 500 THEN
    RAISE EXCEPTION 'NOTES_TOO_LONG';
  END IF;

  -- 6. Validate items array
  IF jsonb_typeof(p_items) <> 'array'
     OR jsonb_array_length(p_items) < 1
     OR jsonb_array_length(p_items) > 50 THEN
    RAISE EXCEPTION 'INVALID_ITEMS';
  END IF;

  -- 6b. Abuse guard for client sessions
  IF NULLIF(trim(p_session_id), '') IS NOT NULL THEN
    SELECT count(*) INTO v_pending_count
    FROM public.digital_orders
    WHERE menu_link_id = v_link.id
      AND client_session_id = trim(p_session_id)
      AND status = 'pending';

    IF v_pending_count >= 5 THEN
      RAISE EXCEPTION 'TOO_MANY_PENDING_ORDERS';
    END IF;
  END IF;

  -- 7. Get sequential order number
  INSERT INTO public.tenant_order_counters (tenant_id, next_numero)
  VALUES (v_link.tenant_id, 2)
  ON CONFLICT (tenant_id) DO UPDATE
    SET next_numero = tenant_order_counters.next_numero + 1
  RETURNING next_numero - 1 INTO v_numero_pedido;

  -- 8. Create digital order (total initially 0)
  INSERT INTO public.digital_orders (
    tenant_id,
    sucursal_id,
    menu_link_id,
    employee_name,
    customer_name,
    order_type,
    status,
    total,
    notes,
    client_session_id,
    numero_pedido
  )
  VALUES (
    v_link.tenant_id,
    v_link.sucursal_id,
    v_link.id,
    v_trimmed_emp,
    v_trimmed_emp,
    CASE WHEN v_link.link_type = 'company' THEN 'company' ELSE 'takeout' END,
    'pending',
    0,
    NULLIF(trim(p_notes), ''),
    NULLIF(trim(p_session_id), ''),
    v_numero_pedido
  )
  RETURNING id INTO v_order_id;

  -- 9. Insert items, options, and extras
  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items)
  LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_ITEMS';
    END IF;

    IF (v_item->>'plato_id') IS NULL OR (v_item->>'plato_id') !~ '^[0-9]+$' THEN
      RAISE EXCEPTION 'INVALID_ITEMS';
    END IF;

    IF (v_item ? 'quantity') AND ((v_item->>'quantity') IS NULL OR (v_item->>'quantity') !~ '^[0-9]+$') THEN
      RAISE EXCEPTION 'INVALID_ITEMS';
    END IF;

    v_plato_id := (v_item->>'plato_id')::integer;
    v_quantity := COALESCE((v_item->>'quantity')::integer, 1);
    v_item_notes := NULLIF(left(trim(COALESCE(v_item->>'notes', '')), 300), '');

    IF v_quantity < 1 OR v_quantity > 50 THEN
      RAISE EXCEPTION 'INVALID_QUANTITY';
    END IF;

    SELECT p.id, COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre) AS item_name, p.precio
    INTO v_main_row
    FROM public.menu_items mi
    JOIN public.platos p ON p.id = mi.plato_id AND p.tenant_id = mi.tenant_id
    WHERE mi.menu_id = v_link.menu_id
      AND p.id = v_plato_id
      AND p.disponible IS TRUE
      AND p.is_extra IS FALSE
      AND v_isodow = ANY(mi.weekdays)
      AND (p.sucursal_id IS NULL OR p.sucursal_id = v_link.sucursal_id);

    IF NOT FOUND THEN
      RAISE EXCEPTION 'ITEM_NOT_AVAILABLE';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.plato_sold_out
      WHERE tenant_id = v_link.tenant_id AND plato_id = v_plato_id AND sold_out_date = v_today
    ) THEN
      RAISE EXCEPTION 'ITEM_SOLD_OUT';
    END IF;

    SELECT r.extra_unit_price, r.snapshot
    INTO v_extra_unit_price, v_options_snapshot
    FROM public.digital_menu_resolve_item_options(
      v_link.tenant_id,
      v_main_row.id,
      v_plan,
      v_item->'options'
    ) AS r;

    v_unit_price := v_main_row.precio + COALESCE(v_extra_unit_price, 0);
    v_subtotal := v_unit_price * v_quantity;
    v_order_total := v_order_total + v_subtotal;

    INSERT INTO public.digital_order_items (
      tenant_id,
      order_id,
      plato_id,
      name_snapshot,
      price_snapshot,
      quantity,
      notes,
      subtotal,
      status,
      parent_item_id,
      opciones
    )
    VALUES (
      v_link.tenant_id,
      v_order_id,
      v_main_row.id,
      v_main_row.item_name,
      v_unit_price,
      v_quantity,
      v_item_notes,
      v_subtotal,
      'active',
      NULL,
      v_options_snapshot
    )
    RETURNING id INTO v_parent_item_id;

    -- Legacy extras path (unchanged for backward compatibility)
    IF v_item ? 'extras' AND jsonb_typeof(v_item->'extras') = 'array' AND jsonb_array_length(v_item->'extras') > 0 THEN
      IF NOT v_link.allow_extras THEN
        RAISE EXCEPTION 'EXTRAS_NOT_ALLOWED';
      END IF;

      FOR v_extra IN SELECT * FROM jsonb_array_elements(v_item->'extras')
      LOOP
        IF jsonb_typeof(v_extra) <> 'object' THEN
          RAISE EXCEPTION 'INVALID_ITEMS';
        END IF;

        IF (v_extra->>'plato_id') IS NULL OR (v_extra->>'plato_id') !~ '^[0-9]+$' THEN
          RAISE EXCEPTION 'INVALID_ITEMS';
        END IF;

        IF (v_extra ? 'quantity') AND ((v_extra->>'quantity') IS NULL OR (v_extra->>'quantity') !~ '^[0-9]+$') THEN
          RAISE EXCEPTION 'INVALID_ITEMS';
        END IF;

        v_extra_plato_id := (v_extra->>'plato_id')::integer;
        v_extra_quantity := COALESCE((v_extra->>'quantity')::integer, 1);

        IF v_extra_quantity < 1 OR v_extra_quantity > 50 THEN
          RAISE EXCEPTION 'INVALID_QUANTITY';
        END IF;

        SELECT p.id, COALESCE(NULLIF(trim(mi.display_name), ''), p.nombre) AS item_name, p.precio
        INTO v_extra_row
        FROM public.menu_items mi
        JOIN public.platos p ON p.id = mi.plato_id AND p.tenant_id = mi.tenant_id
        WHERE mi.menu_id = v_link.menu_id
          AND p.id = v_extra_plato_id
          AND p.disponible IS TRUE
          AND p.is_extra IS TRUE
          AND v_isodow = ANY(mi.weekdays)
          AND (p.sucursal_id IS NULL OR p.sucursal_id = v_link.sucursal_id);

        IF NOT FOUND THEN
          RAISE EXCEPTION 'ITEM_NOT_AVAILABLE';
        END IF;

        IF EXISTS (
          SELECT 1 FROM public.plato_sold_out
          WHERE tenant_id = v_link.tenant_id AND plato_id = v_extra_plato_id AND sold_out_date = v_today
        ) THEN
          RAISE EXCEPTION 'ITEM_SOLD_OUT';
        END IF;

        v_extra_subtotal := v_extra_row.precio * v_extra_quantity;
        v_order_total := v_order_total + v_extra_subtotal;

        INSERT INTO public.digital_order_items (
          tenant_id,
          order_id,
          plato_id,
          name_snapshot,
          price_snapshot,
          quantity,
          notes,
          subtotal,
          status,
          parent_item_id
        )
        VALUES (
          v_link.tenant_id,
          v_order_id,
          v_extra_row.id,
          v_extra_row.item_name,
          v_extra_row.precio,
          v_extra_quantity,
          NULL,
          v_extra_subtotal,
          'active',
          v_parent_item_id
        );
      END LOOP;
    END IF;
  END LOOP;

  -- 10. Credit limit check for company orders on corporativo plan
  IF v_link.link_type = 'company' AND v_plan = 'corporativo' AND v_link.customer_id IS NOT NULL THEN
    SELECT credit_limit INTO v_credit_limit
    FROM public.customers
    WHERE id = v_link.customer_id AND tenant_id = v_link.tenant_id
    FOR UPDATE;

    IF v_credit_limit IS NOT NULL THEN
      -- Digital order total is still 0 at this point in the DB, so company_credit_used counts prior debt + other pending orders
      IF (public.company_credit_used_internal(v_link.tenant_id, v_link.customer_id) + v_order_total) > v_credit_limit THEN
        RAISE EXCEPTION 'CREDIT_LIMIT_EXCEEDED';
      END IF;
    END IF;
  END IF;

  -- 11. Finalize total
  UPDATE public.digital_orders
  SET total = v_order_total
  WHERE id = v_order_id;

  RETURN jsonb_build_object(
    'order_id',      v_order_id,
    'numero_pedido', v_numero_pedido,
    'total',         v_order_total
  );
END;
$$;

-- 7. Grants and Revokes (matching original definitions)
REVOKE EXECUTE ON FUNCTION public.digital_menu_plato_modifier_groups(uuid, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.digital_menu_resolve_item_options(uuid, integer, text, jsonb) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.get_public_digital_menu(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_digital_menu(text) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.create_public_digital_order(
  text, text, text, text, jsonb, text, integer, text, text, integer, text, double precision, double precision, text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_public_digital_order(
  text, text, text, text, jsonb, text, integer, text, text, integer, text, double precision, double precision, text
) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.get_menu_by_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_menu_by_link(text) TO anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.create_order_by_link(text, text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_order_by_link(text, text, text, jsonb, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
