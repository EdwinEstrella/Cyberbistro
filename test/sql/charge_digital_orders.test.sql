-- Charging accepted digital orders. Reuses the schema and helpers of the checkout suite.
\ir atomic_checkout.test.sql

CREATE TABLE digital_orders (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL, sucursal_id uuid, order_type text NOT NULL DEFAULT 'takeout',
  status text NOT NULL DEFAULT 'accepted', total numeric NOT NULL DEFAULT 0, rejected_at timestamptz, updated_at timestamptz NOT NULL DEFAULT '2000-01-01');
CREATE TABLE digital_order_items (
  id uuid PRIMARY KEY, tenant_id uuid NOT NULL, order_id uuid NOT NULL REFERENCES digital_orders, parent_item_id uuid,
  subtotal numeric NOT NULL, status text NOT NULL DEFAULT 'active');
ALTER TABLE cuentas_cobrar ADD COLUMN digital_order_id uuid, ADD COLUMN updated_at timestamptz;

\ir ../../supabase/migrations/20261231130000_charge_digital_orders.sql
\ir ../../supabase/migrations/20261231130000_charge_digital_orders.sql
\ir ../../supabase/migrations/20261231135000_delivery_fee_line.sql

INSERT INTO digital_orders (id, tenant_id, sucursal_id, order_type, status, total) VALUES
  (fx('do',1), fx('t',1), fx('s',1), 'takeout', 'accepted', 575), (fx('do',2), fx('t',1), fx('s',1), 'takeout', 'pending', 575),
  (fx('do',3), fx('t',1), fx('s',1), 'in_store', 'accepted', 575), (fx('do',4), fx('t',2), fx('s',2), 'takeout', 'accepted', 575);
INSERT INTO digital_order_items (id, tenant_id, order_id, subtotal)
  SELECT fx('di', n * 10 + k), CASE n WHEN 4 THEN fx('t',2) ELSE fx('t',1) END, fx('do',n), CASE k WHEN 1 THEN 475 ELSE 100 END
  FROM generate_series(1,4) n, generate_series(1,2) k;

CREATE FUNCTION order_sale(p_invoice integer, p_number integer, p_order integer, p_subtotal numeric) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(jsonb_build_object('table','facturas','op','insert','id',fx('f',p_invoice),'payload',
    jsonb_build_object('numero_factura',p_number,'mesa_numero',0,'total',p_subtotal,'estado','pagada','sucursal_id',fx('s',1),
      'digital_order_id',fx('do',p_order),'items',jsonb_build_array(jsonb_build_object('plato_id',7,'cantidad',1,'subtotal',p_subtotal))))) $$;
CREATE FUNCTION expect_cancel_error(p_item uuid, p_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM cancel_digital_order_item(p_item);
  RAISE EXCEPTION 'expected % but the item was cancelled', p_message;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE '%' || p_message || '%' OR SQLERRM LIKE 'expected %' THEN RAISE; END IF;
END $$;

-- A delivery order: two dishes and its fee.
INSERT INTO digital_orders (id, tenant_id, sucursal_id, total) VALUES (fx('do',5), fx('t',1), fx('s',1), 400);
INSERT INTO digital_order_items (id, tenant_id, order_id, subtotal, kind) VALUES
  (fx('di',51), fx('t',1), fx('do',5), 250, 'dish'), (fx('di',52), fx('t',1), fx('do',5), 100, 'dish'),
  (fx('di',53), fx('t',1), fx('do',5), 50, 'delivery_fee');

BEGIN; SELECT as_user(1); SET LOCAL ROLE authenticated;
-- The fee stays while there are dishes and goes with the last one.
DO $$
DECLARE v jsonb;
BEGIN
  v := cancel_digital_order_item(fx('di',51));
  ASSERT (v ->> 'new_total')::numeric = 150 AND v ->> 'order_status' = 'accepted', 'the fee must stay';
  v := cancel_digital_order_item(fx('di',52));
  ASSERT (v ->> 'new_total')::numeric = 0 AND v ->> 'order_status' = 'rejected', 'a fee alone is not an order';
END $$;
SELECT expect_error(fx('t',1), order_sale(50, 500, 2, 575), 'CHECKOUT_ORDER_NOT_CHARGEABLE');
SELECT expect_error(fx('t',1), order_sale(50, 500, 3, 575), 'CHECKOUT_ORDER_NOT_CHARGEABLE');
SELECT expect_error(fx('t',1), order_sale(50, 500, 4, 575), 'CHECKOUT_ORDER_NOT_CHARGEABLE');
SELECT expect_error(fx('t',1), order_sale(50, 500, 1, 550), 'CHECKOUT_ITEMS_CHANGED');
-- One dish removed on another screen: the old total is refused, the new one is charged.
SELECT cancel_digital_order_item(fx('di',12));
SELECT expect_error(fx('t',1), order_sale(50, 500, 1, 575), 'CHECKOUT_ITEMS_CHANGED');
SELECT cloudix_commit_checkout(fx('t',1), order_sale(50, 500, 1, 475));
DO $$ BEGIN ASSERT cloudix_commit_checkout(fx('t',1), order_sale(50, 500, 1, 475)) ->> 'status' = 'already_committed'; END $$;
SELECT expect_error(fx('t',1), order_sale(51, 501, 1, 475), 'CHECKOUT_ALREADY_PAID');
SELECT expect_cancel_error(fx('di',11), 'ORDER_ALREADY_INVOICED');
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT count(*) FROM facturas WHERE digital_order_id = fx('do',1)) = 1;
  ASSERT (SELECT updated_at > '2020-01-01' FROM digital_orders WHERE id = fx('do',1)), 'open screens are not told';
  -- The index holds even without the trigger.
  ALTER TABLE facturas DISABLE TRIGGER check_digital_order_invoice;
  BEGIN
    INSERT INTO facturas (id, tenant_id, sucursal_id, numero_factura, mesa_numero, estado, digital_order_id)
      VALUES (fx('f',52), fx('t',1), fx('s',1), 502, 0, 'pagada', fx('do',1));
    RAISE EXCEPTION 'second live invoice accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  ALTER TABLE facturas ENABLE TRIGGER check_digital_order_invoice;
  -- A voided sale can be charged again; ordinary sales are not affected.
  UPDATE facturas SET estado = 'cancelada' WHERE id = fx('f',50);
END $$;
SET LOCAL ROLE authenticated;
SELECT cloudix_commit_checkout(fx('t',1), order_sale(53, 503, 1, 475));
SELECT cloudix_commit_checkout(fx('t',1), sale(54, 504, ARRAY[]::integer[]));
COMMIT;
SELECT 'charge_digital_orders: OK' AS result;
