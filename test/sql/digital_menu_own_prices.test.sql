-- The digital menu has its own dish list and prices.
-- Reuses the schema and stubs of the previous suite, seeds a business with a surcharge, then migrates.
\i test/sql/menu_sold_out_and_empty_calendar.test.sql

INSERT INTO public.tenants (id, nombre_negocio, plan, activa)
  VALUES ('00000000-0000-0000-0000-0000000000a1', 'Own Prices', 'profesional', true);
INSERT INTO public.sucursales (id, tenant_id)
  VALUES ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1');
INSERT INTO public.cierres_operativos (tenant_id, sucursal_id, opened_at)
  VALUES ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', now());
INSERT INTO public.digital_menu_settings (tenant_id, sucursal_id, public_slug, enabled, delivery_surcharges)
  VALUES ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'own-prices', true, '{"Comidas": 25}');
INSERT INTO public.platos (id, nombre, precio, categoria, disponible, tenant_id, sucursal_id) VALUES
  (900001, 'Costillas', 250, 'Comidas', true, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1'),
  (900002, 'Agua', 50, 'Bebidas', true, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1'),
  (900003, 'Solo en caja', 80, 'Comidas', true, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1');
INSERT INTO public.digital_menu_items (tenant_id, plato_id, visible, updated_at) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 900001, false, now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a1', 900001, true, now()),
  ('00000000-0000-0000-0000-0000000000a1', 900002, true, now());

\i supabase/migrations/20261231140000_digital_menu_own_prices.sql

DO $$
DECLARE
  v_tenant uuid := '00000000-0000-0000-0000-0000000000a1';
  v_menu uuid := gen_random_uuid();
  v_items jsonb;
  v_caught text;
  v_mode text;
BEGIN
  v_items := public.get_public_digital_menu('own-prices')->'items';
  PERFORM test_assert(jsonb_array_length(v_items) = 2, 'Only dishes added to the digital menu are shown, once each');
  PERFORM test_assert((SELECT (e->>'price')::numeric FROM jsonb_array_elements(v_items) e WHERE e->>'plato_id' = '900001') = 275, 'The old surcharge is folded into the dish price');
  PERFORM test_assert((SELECT (e->>'price')::numeric FROM jsonb_array_elements(v_items) e WHERE e->>'plato_id' = '900002') = 50, 'Categories without surcharge keep their price');
  PERFORM test_assert(NOT (v_items->0 ? 'delivery_surcharge'), 'No delivery surcharge is published');

  FOREACH v_mode IN ARRAY ARRAY['pickup', 'delivery'] LOOP
    PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '8095550100', '',
      '[{"plato_id":900001,"quantity":2}]'::jsonb, p_delivery_mode => v_mode, p_delivery_reference => 'Parque')->>'total')::numeric = 550,
      'Same dish price for ' || v_mode);
  END LOOP;

  UPDATE public.digital_menu_items SET precio = 300 WHERE tenant_id = v_tenant AND plato_id = 900001;
  PERFORM test_assert((SELECT precio FROM public.platos WHERE id = 900001) = 250, 'The local price does not change');
  UPDATE public.platos SET precio = 260 WHERE id = 900001;
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '', '',
    '[{"plato_id":900001,"quantity":1}]'::jsonb)->>'total')::numeric = 300, 'A local price change does not reach the digital menu');

  BEGIN
    PERFORM public.create_public_digital_order('own-prices', 'Marta', '', '', '[{"plato_id":900003,"quantity":1}]'::jsonb);
  EXCEPTION WHEN OTHERS THEN v_caught := SQLERRM;
  END;
  PERFORM test_assert(v_caught = 'Uno de los productos ya no está disponible', 'A dish outside the digital menu cannot be ordered');

  -- Calendar menus use the digital price too.
  INSERT INTO public.menus (id, tenant_id, sucursal_id, name, schedule_mode)
    VALUES (v_menu, v_tenant, '00000000-0000-0000-0000-0000000000b1', 'Almuerzo', 'recurring');
  INSERT INTO public.menu_items (tenant_id, menu_id, plato_id, weekdays)
    VALUES (v_tenant, v_menu, 900001, ARRAY[1,2,3,4,5,6,7]::smallint[]);
  UPDATE public.digital_menu_settings SET menu_id = v_menu WHERE tenant_id = v_tenant;
  PERFORM test_assert((public.get_public_digital_menu('own-prices')->'items'->0->>'price')::numeric = 300, 'Calendar shows the digital price');
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '', '',
    '[{"plato_id":900001,"quantity":1}]'::jsonb)->>'total')::numeric = 300, 'Calendar charges the digital price');

  -- Copying twice does not duplicate, and rows from older apps without a price use the local one.
  INSERT INTO public.digital_menu_items (tenant_id, plato_id) VALUES (v_tenant, 900001), (v_tenant, 900003)
    ON CONFLICT (tenant_id, plato_id) DO NOTHING;
  UPDATE public.digital_menu_settings SET menu_id = NULL WHERE tenant_id = v_tenant;
  v_items := public.get_public_digital_menu('own-prices')->'items';
  PERFORM test_assert(jsonb_array_length(v_items) = 3, 'Copy adds only what is missing');
  PERFORM test_assert((SELECT (e->>'price')::numeric FROM jsonb_array_elements(v_items) e WHERE e->>'plato_id' = '900003') = 80, 'Missing digital price falls back to the local price');

  DELETE FROM public.digital_menu_items WHERE tenant_id = v_tenant;
  PERFORM test_assert(jsonb_array_length(public.get_public_digital_menu('own-prices')->'items') = 0, 'A digital menu without dishes is empty');
END $$;
