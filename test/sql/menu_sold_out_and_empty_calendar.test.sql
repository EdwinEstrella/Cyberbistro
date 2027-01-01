-- Sold out today without a calendar, and calendar menus that have no dishes yet.
-- Reuses the schema, stubs and assertions of the surcharge suite, then applies the new migration.
\i test/sql/delivery_category_surcharge.test.sql

CREATE OR REPLACE FUNCTION public.notify_digital_menu_update()
RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN COALESCE(NEW, OLD); END; $$;

\i supabase/migrations/20261231120000_menu_sold_out_and_empty_calendar.sql

DO $$
DECLARE
  v_tenant uuid := gen_random_uuid();
  v_branch uuid := gen_random_uuid();
  v_menu   uuid := gen_random_uuid();
  v_slug   text := 'sold-out-' || substr(gen_random_uuid()::text, 1, 8);
  v_a int;
  v_b int;
  v_items jsonb;
  v_caught text;
BEGIN
  INSERT INTO public.tenants (id, nombre_negocio, plan, activa) VALUES (v_tenant, 'Sold Out', 'profesional', true);
  INSERT INTO public.sucursales (id, tenant_id) VALUES (v_branch, v_tenant);
  INSERT INTO public.cierres_operativos (tenant_id, sucursal_id, opened_at) VALUES (v_tenant, v_branch, now());
  INSERT INTO public.digital_menu_settings (tenant_id, sucursal_id, public_slug, enabled) VALUES (v_tenant, v_branch, v_slug, true);
  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
    VALUES ('A', 100, 'Comidas', true, v_tenant, v_branch) RETURNING id INTO v_a;
  INSERT INTO public.platos (nombre, precio, categoria, disponible, tenant_id, sucursal_id)
    VALUES ('B', 200, 'Comidas', true, v_tenant, v_branch) RETURNING id INTO v_b;

  -- Sold out yesterday does not count.
  INSERT INTO public.plato_sold_out (tenant_id, plato_id, sold_out_date)
    VALUES (v_tenant, v_b, public.menu_business_today(v_tenant) - 1);
  PERFORM test_assert(jsonb_array_length(public.get_public_digital_menu(v_slug)->'items') = 2, 'Yesterday sold out is back today');

  INSERT INTO public.plato_sold_out (tenant_id, plato_id, sold_out_date)
    VALUES (v_tenant, v_a, public.menu_business_today(v_tenant));
  v_items := public.get_public_digital_menu(v_slug)->'items';
  PERFORM test_assert(jsonb_array_length(v_items) = 1 AND (v_items->0->>'plato_id')::int = v_b, 'Sold out dish is hidden without a calendar');

  BEGIN
    PERFORM public.create_public_digital_order(v_slug, 'Marta', '', '', jsonb_build_array(jsonb_build_object('plato_id', v_a, 'quantity', 1)));
  EXCEPTION WHEN OTHERS THEN v_caught := SQLERRM;
  END;
  PERFORM test_assert(v_caught = 'Uno de los productos ya no está disponible', 'Sold out dish cannot be ordered without a calendar');
  PERFORM test_assert((public.create_public_digital_order(v_slug, 'Marta', '', '', jsonb_build_array(jsonb_build_object('plato_id', v_b, 'quantity', 1)))->>'total')::numeric = 200, 'Other dishes can still be ordered');
  DELETE FROM public.plato_sold_out WHERE tenant_id = v_tenant;

  -- Empty calendar: the full visible list, in the menu and when ordering.
  INSERT INTO public.menus (id, tenant_id, sucursal_id, name, schedule_mode) VALUES (v_menu, v_tenant, v_branch, 'Almuerzo', 'recurring');
  UPDATE public.digital_menu_settings SET menu_id = v_menu WHERE tenant_id = v_tenant;
  PERFORM test_assert(jsonb_array_length(public.get_public_digital_menu(v_slug)->'items') = 2, 'Empty calendar shows the full list');
  PERFORM test_assert((public.create_public_digital_order(v_slug, 'Marta', '', '', jsonb_build_array(jsonb_build_object('plato_id', v_a, 'quantity', 1)))->>'total')::numeric = 100, 'Empty calendar accepts orders');

  -- With one dish the calendar takes over.
  INSERT INTO public.menu_items (tenant_id, menu_id, plato_id, weekdays) VALUES (v_tenant, v_menu, v_a, ARRAY[1,2,3,4,5,6,7]::smallint[]);
  v_items := public.get_public_digital_menu(v_slug)->'items';
  PERFORM test_assert(jsonb_array_length(v_items) = 1 AND (v_items->0->>'plato_id')::int = v_a, 'Calendar with dishes takes over');

  -- A calendar whose week is over stays empty: it has dishes, just not for today.
  UPDATE public.menus SET schedule_mode = 'weekly',
    week_start = (date_trunc('week', public.menu_business_today(v_tenant)::timestamp) - interval '14 days')::date
  WHERE id = v_menu;
  PERFORM test_assert(jsonb_array_length(public.get_public_digital_menu(v_slug)->'items') = 0, 'Past week calendar stays empty');

  PERFORM test_assert(EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_notify_plato_sold_out_digital_menu'), 'Sold out notifies open menus');
  PERFORM test_assert(has_function_privilege('anon', 'public.get_public_digital_menu(text)', 'EXECUTE'), 'Customers can still read the menu');
END $$;
