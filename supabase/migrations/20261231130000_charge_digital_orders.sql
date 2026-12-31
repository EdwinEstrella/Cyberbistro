-- Charge accepted takeout / delivery digital orders from the register.
-- The invoice remembers its order, so an order can be invoiced only once, with the
-- dishes and prices it really has, and can no longer be cancelled after being paid.

ALTER TABLE public.facturas
  ADD COLUMN IF NOT EXISTS digital_order_id uuid REFERENCES public.digital_orders(id) ON DELETE SET NULL;

-- A voided sale (credit note) frees the order so it can be charged again.
CREATE UNIQUE INDEX IF NOT EXISTS facturas_one_live_invoice_per_digital_order
  ON public.facturas (digital_order_id)
  WHERE digital_order_id IS NOT NULL AND estado NOT IN ('cancelada', 'nota_credito');

CREATE OR REPLACE FUNCTION cloudix_private.check_digital_order_invoice()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.digital_orders%ROWTYPE;
  v_order_total numeric;
  v_invoice_total numeric;
BEGIN
  -- An upsert that repeats an invoice already saved is not a new charge.
  IF EXISTS (SELECT 1 FROM public.facturas f WHERE f.id = NEW.id) THEN
    RETURN NEW;
  END IF;

  -- Same lock as cancel_digital_order_item: charging and cancelling never overlap.
  SELECT * INTO v_order FROM public.digital_orders o
  WHERE o.id = NEW.digital_order_id AND o.tenant_id = NEW.tenant_id
  FOR UPDATE;

  IF NOT FOUND
     OR v_order.sucursal_id IS DISTINCT FROM NEW.sucursal_id
     OR v_order.order_type IS DISTINCT FROM 'takeout'
     OR v_order.status IS DISTINCT FROM 'accepted'
  THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CHECKOUT_ORDER_NOT_CHARGEABLE';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.facturas f
    WHERE f.digital_order_id = v_order.id AND f.estado NOT IN ('cancelada', 'nota_credito')
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CHECKOUT_ALREADY_PAID';
  END IF;

  SELECT COALESCE(sum(i.subtotal), 0) INTO v_order_total
  FROM public.digital_order_items i
  WHERE i.order_id = v_order.id AND i.status = 'active';

  SELECT COALESCE(sum((l.item ->> 'subtotal')::numeric), 0) INTO v_invoice_total
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.items) = 'array' THEN NEW.items ELSE '[]'::jsonb END) AS l(item);

  IF round(v_order_total, 2) <> round(v_invoice_total, 2) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CHECKOUT_ITEMS_CHANGED';
  END IF;

  -- Tells the open Pedidos screens (realtime listens to digital_orders).
  UPDATE public.digital_orders SET updated_at = now() WHERE id = v_order.id;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION cloudix_private.check_digital_order_invoice() FROM PUBLIC;

DROP TRIGGER IF EXISTS check_digital_order_invoice ON public.facturas;
CREATE TRIGGER check_digital_order_invoice
  BEFORE INSERT ON public.facturas
  FOR EACH ROW WHEN (NEW.digital_order_id IS NOT NULL)
  EXECUTE FUNCTION cloudix_private.check_digital_order_invoice();

-- Same body as 20261101120000_consolidated_invoice.sql plus the register check.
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

REVOKE EXECUTE ON FUNCTION public.cancel_digital_order_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_digital_order_item(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
