-- Three ways to charge delivery: free, by area, or with a delivery menu that has its own prices.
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
  (900004, 'Oculto', 70, 'Comidas', true, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1'),
  (900005, 'Apagado', 60, 'Comidas', false, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1'),
  (900003, 'Solo en caja', 80, 'Comidas', true, '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1');
INSERT INTO public.digital_menu_items (tenant_id, plato_id, visible, updated_at) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 900001, false, now() - interval '1 day'),
  ('00000000-0000-0000-0000-0000000000a1', 900001, true, now()),
  ('00000000-0000-0000-0000-0000000000a1', 900002, true, now()),
  ('00000000-0000-0000-0000-0000000000a1', 900004, false, now());

\i supabase/migrations/20261231135000_delivery_fee_line.sql
\i supabase/migrations/20261231140000_digital_menu_own_prices.sql


DO $$
DECLARE
  v_tenant uuid := '00000000-0000-0000-0000-0000000000a1';
  v_branch uuid := '00000000-0000-0000-0000-0000000000b1';
  v_menu uuid := gen_random_uuid();
  v_res jsonb;
  v_items jsonb;
  v_order uuid;
  v_caught text;

BEGIN
  -- Migrated business: surcharge folded into the delivery price only.
  PERFORM test_assert((SELECT delivery_pricing FROM public.digital_menu_settings WHERE tenant_id = v_tenant) = 'menu', 'A business with surcharge keeps a delivery menu');
  PERFORM test_assert(NOT EXISTS (SELECT 1 FROM public.digital_menu_settings s JOIN public.tenants t ON t.id = s.tenant_id WHERE t.nombre_negocio = 'Sold Out' AND s.delivery_pricing <> 'free'), 'A business without surcharge starts free');
  PERFORM test_assert((SELECT precio FROM public.digital_menu_items WHERE plato_id = 900001) = 275, 'Surcharge folded in');
  PERFORM test_assert((SELECT precio FROM public.digital_menu_items WHERE plato_id = 900002) = 50, 'Category without surcharge keeps its price');
  PERFORM test_assert((SELECT precio FROM public.digital_menu_items WHERE plato_id = 900003) = 105, 'A dish that was offered without a row stays offered');

  PERFORM test_assert((SELECT precio IS NULL FROM public.digital_menu_items WHERE plato_id = 900004), 'A dish hidden before stays out of the delivery menu');

  UPDATE public.digital_menu_items SET precio = NULL WHERE plato_id IN (900002, 900003);
  -- Marked sold out from a company menu: tables still see it.
  INSERT INTO public.plato_sold_out (tenant_id, plato_id, sold_out_date) VALUES (v_tenant, 900002, public.menu_business_today(v_tenant));
  v_items := public.get_public_digital_menu('own-prices')->'all_items';
  PERFORM test_assert(jsonb_array_length(v_items) = 4 AND NOT v_items @> '[{"plato_id":900005}]', 'Tables get every active dish and only the active switch removes one');
  PERFORM test_assert((SELECT string_agg(e->>'plato_id', ',') FROM jsonb_array_elements(v_items) e WHERE (e->>'online')::boolean) = '900001', 'Dishes outside the delivery menu are not offered online');
  v_res := public.get_public_digital_menu('own-prices');
  PERFORM test_assert(jsonb_array_length(v_res->'items') = 1 AND (v_res->'items'->0->>'plato_id') = '900001'
    AND (v_res->'items'->0->>'delivery_surcharge')::numeric = 25, 'Pages already published keep their list and delivery total');
  PERFORM test_assert((SELECT (e->>'price')::numeric = 250 AND (e->>'delivery_price')::numeric = 275 FROM jsonb_array_elements(v_items) e WHERE e->>'plato_id' = '900001'), 'Both prices are published');

  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '8095550100', '', '[{"plato_id":900001,"quantity":2}]'::jsonb,
    p_delivery_mode => 'delivery', p_delivery_reference => 'Parque')->>'total')::numeric = 550, 'Delivery pays the delivery price');
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '', '', '[{"plato_id":900001,"quantity":2}]'::jsonb)->>'total')::numeric = 500, 'Pickup pays the local price');

  BEGIN
    PERFORM public.create_public_digital_order('own-prices', 'Marta', '', '', '[{"plato_id":900003,"quantity":1}]'::jsonb);
  EXCEPTION WHEN OTHERS THEN v_caught := SQLERRM;
  END;
  PERFORM test_assert(v_caught = 'Uno de los productos ya no está disponible', 'A dish outside the delivery menu cannot be ordered online');

  -- Tables: every active dish, local price.
  UPDATE public.tenants SET cantidad_mesas = 5 WHERE id = v_tenant;
  INSERT INTO public.mesas_estado (id, tenant_id, sucursal_id, codigo_seguridad) VALUES (3, v_tenant, v_branch, '1234');
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '', '', '[{"plato_id":900001,"quantity":1},{"plato_id":900002,"quantity":1},{"plato_id":900003,"quantity":1}]'::jsonb,
    p_order_type => 'in_store', p_mesa_numero => 3, p_mesa_codigo => '1234')->>'total')::numeric = 380, 'Tables pay local prices, also for dishes hidden online');

  -- Free: one menu, digital prices ignored.
  UPDATE public.digital_menu_settings SET delivery_pricing = 'free' WHERE tenant_id = v_tenant;
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '8095550100', '', '[{"plato_id":900001,"quantity":1},{"plato_id":900003,"quantity":1}]'::jsonb,
    p_delivery_mode => 'delivery', p_delivery_reference => 'Parque')->>'total')::numeric = 330, 'Free delivery pays the local price');
  v_res := public.get_public_digital_menu('own-prices');
  PERFORM test_assert(jsonb_array_length(v_res->'items') = 4 AND v_res->'all_items' = 'null'::jsonb, 'One menu is sent once');

  -- Zones.
  UPDATE public.digital_menu_settings SET delivery_pricing = 'zones',
    delivery_zones = '[{"id":"c","name":"Centro","fee":50},{"id":"g","name":"Cerca","fee":0}]' WHERE tenant_id = v_tenant;
  PERFORM test_assert(jsonb_array_length(public.get_public_digital_menu('own-prices')->'settings'->'delivery_zones') = 2, 'Zones are published');
  v_caught := NULL;
  BEGIN
    PERFORM public.create_public_digital_order('own-prices', 'Marta', '8095550100', '', '[{"plato_id":900001,"quantity":1}]'::jsonb,
      p_delivery_mode => 'delivery', p_delivery_reference => 'Parque', p_delivery_zone => 'nope');
  EXCEPTION WHEN OTHERS THEN v_caught := SQLERRM;
  END;
  PERFORM test_assert(v_caught = 'Elige tu zona de envío', 'Delivery needs a known zone');
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '', '', '[{"plato_id":900001,"quantity":1}]'::jsonb, p_delivery_zone => 'c')->>'total')::numeric = 250, 'Pickup never pays a zone');
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '8095550100', '', '[{"plato_id":900001,"quantity":1}]'::jsonb,
    p_delivery_mode => 'delivery', p_delivery_reference => 'Parque', p_delivery_zone => 'g')->>'total')::numeric = 250, 'A free zone adds nothing');
  v_res := public.create_public_digital_order('own-prices', 'Marta', '8095550100', '', '[{"plato_id":900001,"quantity":1}]'::jsonb,
    p_delivery_mode => 'delivery', p_delivery_reference => 'Parque', p_delivery_zone => 'c');
  v_order := (v_res->>'order_id')::uuid;
  PERFORM test_assert((v_res->>'total')::numeric = 300, 'The zone fee is added once');
  PERFORM test_assert((SELECT delivery_zone FROM public.digital_orders WHERE id = v_order) = 'Centro', 'The order remembers the zone');
  PERFORM test_assert((SELECT name_snapshot || subtotal::int FROM public.digital_order_items WHERE order_id = v_order AND kind = 'delivery_fee') = 'Envío: Centro50', 'The fee is a line of the order');

  v_caught := NULL;
  BEGIN
    UPDATE public.digital_menu_settings SET delivery_zones = '[{"id":"c","name":"Centro","fee":-5}]' WHERE tenant_id = v_tenant;
  EXCEPTION WHEN check_violation THEN v_caught := 'check';
  END;
  PERFORM test_assert(v_caught = 'check', 'Negative fees are refused');

  -- Calendar menus use the delivery price only for delivery.
  INSERT INTO public.menus (id, tenant_id, sucursal_id, name, schedule_mode) VALUES (v_menu, v_tenant, v_branch, 'Almuerzo', 'recurring');
  INSERT INTO public.menu_items (tenant_id, menu_id, plato_id, weekdays) VALUES (v_tenant, v_menu, 900001, ARRAY[1,2,3,4,5,6,7]::smallint[]);
  UPDATE public.digital_menu_settings SET menu_id = v_menu, delivery_pricing = 'menu' WHERE tenant_id = v_tenant;
  v_items := public.get_public_digital_menu('own-prices')->'all_items';
  PERFORM test_assert(jsonb_array_length(v_items) = 4, 'A calendar does not hide dishes from the tables');
  PERFORM test_assert((SELECT string_agg((e->>'plato_id') || ':' || (e->>'price')::int || ':' || (e->>'delivery_price')::int, ',') FROM jsonb_array_elements(v_items) e WHERE (e->>'online')::boolean) = '900001:250:275', 'Outside, only the dishes of the day, with both prices');
  DELETE FROM public.digital_orders WHERE tenant_id = v_tenant AND order_type = 'in_store';
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '', '', '[{"plato_id":900004,"quantity":1}]'::jsonb,
    p_order_type => 'in_store', p_mesa_numero => 3, p_mesa_codigo => '1234')->>'total')::numeric = 70, 'With a calendar a table orders any active dish');
  PERFORM test_assert((public.create_public_digital_order('own-prices', 'Marta', '', '', '[{"plato_id":900001,"quantity":1}]'::jsonb)->>'total')::numeric = 250, 'Calendar pickup pays the local price');
END $$;
