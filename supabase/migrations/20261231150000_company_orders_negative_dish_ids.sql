-- Dishes created on a restaurant computer get a negative id. The company link rejected them
-- with INVALID_ITEMS, so employees could not order those dishes. Quantities stay positive.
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

    IF (v_item->>'plato_id') IS NULL OR (v_item->>'plato_id') !~ '^-?[0-9]+$' THEN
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

        IF (v_extra->>'plato_id') IS NULL OR (v_extra->>'plato_id') !~ '^-?[0-9]+$' THEN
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
