\set ON_ERROR_STOP 1
\ir fixtures/online_db.sql
\ir ../../supabase/migrations/20261228100000_rls_initplan_performance.sql
\ir ../../supabase/migrations/20261228110000_atomic_checkout.sql

INSERT INTO tenants (id) VALUES (fx('t',1)), (fx('t',2));
INSERT INTO sucursales VALUES (fx('s',1), fx('t',1)), (fx('s',2), fx('t',2));
INSERT INTO tenant_users (id, tenant_id, auth_user_id, email, rol) VALUES
  (fx('tu',1), fx('t',1), fx('u',1), 'cajera@x.com', 'cajera'), (fx('tu',2), fx('t',2), fx('u',2), 'otra@x.com', 'cajera');
INSERT INTO tenant_user_sucursales VALUES (fx('t',1), fx('tu',1), fx('s',1)), (fx('t',2), fx('tu',2), fx('s',2));
INSERT INTO productos_inventario VALUES (fx('p',1), fx('t',1), fx('s',1), 'Pan', 100, 5), (fx('p',2), fx('t',1), fx('s',1), 'Queso', 50, 8);
INSERT INTO recetas (tenant_id, plato_id, insumo_id, cantidad) VALUES (fx('t',1), 7, fx('p',1), 2);
INSERT INTO modifier_option_recetas (tenant_id, option_id, insumo_id, cantidad) VALUES (fx('t',1), fx('o',1), fx('p',2), 1.5);
INSERT INTO comandas (id, tenant_id, sucursal_id, mesa_numero) VALUES (fx('cm',1), fx('t',1), fx('s',1), 4);
INSERT INTO consumos (id, comanda_id, plato_id, nombre, cantidad, precio_unitario, subtotal, tenant_id, sucursal_id, mesa_numero)
  SELECT fx('c',n), fx('cm',1), 7, 'Sandwich', 3, 10, 30, fx('t',1), fx('s',1), 4 FROM generate_series(1,2) n;

CREATE FUNCTION as_user(n integer) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claims', json_build_object('sub', fx('u',n))::text, true) $$;
CREATE FUNCTION sale(p_invoice integer, p_number integer, p_items integer[], p_extra jsonb DEFAULT '[]') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(jsonb_build_object('table','facturas','op','insert','id',fx('f',p_invoice),'payload',
      jsonb_build_object('numero_factura',p_number,'mesa_numero',4,'total',30,'estado','pagada','sucursal_id',fx('s',1),'__local_ncf_reserved',true,
        'items', jsonb_build_array(jsonb_build_object('plato_id',7,'cantidad',3,'opciones',jsonb_build_array(jsonb_build_object('option_id',fx('o',1),'quantity',2)))))))
    || COALESCE((SELECT jsonb_agg(jsonb_build_object('table','consumos','op','update','id',fx('c',i),'payload',
         jsonb_build_object('cantidad',3,'subtotal',30,'categoria','x','factura_id',fx('f',p_invoice)))) FROM unnest(p_items) i), '[]')
    || p_extra $$;
CREATE FUNCTION expect_error(p_tenant uuid, p_writes jsonb, p_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM cloudix_commit_checkout(p_tenant, p_writes);
  RAISE EXCEPTION 'expected % but the checkout succeeded', p_message;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE '%' || p_message || '%' OR SQLERRM LIKE 'expected %' THEN RAISE; END IF;
END $$;

BEGIN; SELECT as_user(1); SET LOCAL ROLE authenticated;
-- A failure in the last step leaves nothing behind.
SELECT expect_error(fx('t',1), sale(1, 101, ARRAY[1], jsonb_build_array(jsonb_build_object('table','cxc_pagos','op','insert','id',fx('x',1),'payload',jsonb_build_object('cuenta_cobrar_id',fx('nope',1),'monto',1,'metodo_pago','efectivo','sucursal_id',fx('s',1))))), 'foreign key');
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM facturas) = 0 AND (SELECT count(*) FROM consumos WHERE estado='pagado') = 0, 'partial checkout persisted';
  ASSERT (SELECT stock_actual FROM productos_inventario WHERE id=fx('p',1)) = 100;
END $$;
SET LOCAL ROLE authenticated;
SELECT cloudix_commit_checkout(fx('t',1), sale(1, 101, ARRAY[1], jsonb_build_array(jsonb_build_object('table','comandas','op','delete','id',fx('cm',1)))));
-- Retrying the same sale is answered without repeating it.
DO $$ BEGIN ASSERT cloudix_commit_checkout(fx('t',1), sale(1, 101, ARRAY[1])) ->> 'status' = 'already_committed'; END $$;
SELECT expect_error(fx('t',1), sale(2, 102, ARRAY[1]), 'CHECKOUT_ALREADY_PAID');
SELECT expect_error(fx('t',1), sale(2, 101, ARRAY[2]), 'CHECKOUT_NUMBER_TAKEN');
SELECT expect_error(fx('t',1), sale(2, 102, ARRAY[99]), 'CHECKOUT_ITEMS_CHANGED');
SELECT expect_error(fx('t',1), '[{"table":"tenants","op":"insert","id":"x","payload":{}}]', 'CHECKOUT_INVALID');
RESET ROLE;
UPDATE consumos SET cantidad = 5, subtotal = 50 WHERE id = fx('c',2);
SET LOCAL ROLE authenticated;
SELECT expect_error(fx('t',1), sale(2, 102, ARRAY[2]), 'CHECKOUT_ITEMS_CHANGED');
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM facturas) = 1;
  ASSERT (SELECT estado = 'pagado' AND factura_id = fx('f',1) FROM consumos WHERE id = fx('c',1));
  ASSERT NOT EXISTS (SELECT 1 FROM comandas), 'cashier could not retire the paid kitchen ticket';
  -- 3 dishes x 2 bread; 3 dishes x 2 cheese options x 1.5. Deducted once despite the retry.
  ASSERT (SELECT stock_actual FROM productos_inventario WHERE id=fx('p',1)) = 94;
  ASSERT (SELECT stock_actual FROM productos_inventario WHERE id=fx('p',2)) = 41;
  ASSERT (SELECT count(*) FROM inventario_movimientos) = 2;
END $$;
-- Another business can neither charge these items nor write into this tenant.
SELECT as_user(2); SET LOCAL ROLE authenticated;
SELECT expect_error(fx('t',1), sale(3, 103, ARRAY[]::integer[]), 'row-level security');
SELECT expect_error(fx('t',2), sale(3, 103, ARRAY[2]), 'CHECKOUT_ITEMS_CHANGED');
RESET ROLE; SET LOCAL ROLE anon;
SELECT expect_error(fx('t',1), sale(3, 103, ARRAY[2]), 'permission denied');
COMMIT;
SELECT 'atomic_checkout: OK' AS result;
