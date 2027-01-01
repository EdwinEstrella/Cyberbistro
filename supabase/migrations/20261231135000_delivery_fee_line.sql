-- The delivery fee is one more line of the order, so its total, cancellations and invoice include it.
ALTER TABLE public.digital_order_items
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'dish' CHECK (kind IN ('dish', 'delivery_fee'));

-- Same body as 20261231130000_charge_digital_orders.sql plus the delivery fee rule.
CREATE OR REPLACE FUNCTION public.cancel_digital_order_item(p_item_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_item          public.digital_order_items%ROWTYPE;
  v_order         public.digital_orders%ROWTYPE;
  v_cxc           public.cuentas_cobrar%ROWTYPE;
  v_new_total     numeric;
  v_active_count  integer;
  v_new_estado    varchar(20);
BEGIN
  -- 1. Lock item
  SELECT * INTO v_item
  FROM public.digital_order_items
  WHERE id = p_item_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ITEM_NOT_FOUND';
  END IF;

  -- 2. Tenant check
  IF NOT public.cyberbistro_has_tenant_role(v_item.tenant_id, ARRAY['admin', 'cajera', 'cajero', 'ventas', 'vender', 'vendedor']) THEN
    RAISE EXCEPTION 'UNAUTHORIZED';
  END IF;

  IF v_item.status <> 'active' THEN
    RAISE EXCEPTION 'ITEM_NOT_ACTIVE';
  END IF;

  -- 3. Lock order
  SELECT * INTO v_order
  FROM public.digital_orders
  WHERE id = v_item.order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'ORDER_NOT_FOUND';
  END IF;

  IF v_order.status NOT IN ('pending', 'accepted') THEN
    RAISE EXCEPTION 'ORDER_NOT_EDITABLE';
  END IF;

  -- 4. Check CxC before making changes
  SELECT * INTO v_cxc
  FROM public.cuentas_cobrar
  WHERE digital_order_id = v_order.id
  FOR UPDATE;

  IF FOUND AND v_cxc.factura_id IS NOT NULL THEN
    RAISE EXCEPTION 'ORDER_ALREADY_INVOICED';
  END IF;

  -- Charged at the register: only a credit note can undo it.
  IF EXISTS (
    SELECT 1 FROM public.facturas f
    WHERE f.digital_order_id = v_order.id AND f.estado NOT IN ('cancelada', 'nota_credito')
  ) THEN
    RAISE EXCEPTION 'ORDER_ALREADY_INVOICED';
  END IF;

  -- 5. Mark item cancelled (and child extras if any)
  UPDATE public.digital_order_items
  SET status = 'cancelled'
  WHERE id = p_item_id;

  IF v_item.parent_item_id IS NULL THEN
    UPDATE public.digital_order_items
    SET status = 'cancelled'
    WHERE parent_item_id = p_item_id;
  END IF;

  -- A delivery fee alone is not an order: it goes with the last dish.
  UPDATE public.digital_order_items fee
  SET status = 'cancelled'
  WHERE fee.order_id = v_order.id AND fee.kind = 'delivery_fee' AND fee.status = 'active'
    AND NOT EXISTS (
      SELECT 1 FROM public.digital_order_items dish
      WHERE dish.order_id = v_order.id AND dish.kind = 'dish' AND dish.status = 'active'
    );

  -- 6. Recompute order total from active rows
  SELECT COALESCE(SUM(subtotal), 0), COUNT(*)
  INTO v_new_total, v_active_count
  FROM public.digital_order_items
  WHERE order_id = v_order.id
    AND status = 'active';

  -- 7. If no active rows remain
  IF v_active_count = 0 THEN
    UPDATE public.digital_orders
    SET status = 'rejected',
        rejected_at = now(),
        total = 0,
        updated_at = now()
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    IF v_cxc.id IS NOT NULL THEN
      IF v_cxc.monto_pagado > 0 THEN
        RAISE EXCEPTION 'PAYMENT_EXCEEDS_TOTAL';
      END IF;

      UPDATE public.cuentas_cobrar
      SET estado = 'anulada',
          monto_total = 0,
          updated_at = now()
      WHERE id = v_cxc.id;
    END IF;
  ELSE
    -- Active rows remain
    UPDATE public.digital_orders
    SET total = v_new_total,
        updated_at = now()
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    IF v_cxc.id IS NOT NULL THEN
      IF v_new_total < v_cxc.monto_pagado THEN
        RAISE EXCEPTION 'PAYMENT_EXCEEDS_TOTAL';
      END IF;

      v_new_estado := CASE
        WHEN v_cxc.monto_pagado >= v_new_total AND v_new_total > 0 THEN 'pagada'
        WHEN v_cxc.monto_pagado > 0 THEN 'parcial'
        ELSE 'pendiente'
      END;

      UPDATE public.cuentas_cobrar
      SET monto_total = v_new_total,
          estado = v_new_estado,
          updated_at = now()
      WHERE id = v_cxc.id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'order_id',            v_order.id,
    'item_id',             p_item_id,
    'new_total',           v_new_total,
    'active_items_count',  v_active_count,
    'order_status',        v_order.status
  );
END;
$$;

NOTIFY pgrst, 'reload schema';
