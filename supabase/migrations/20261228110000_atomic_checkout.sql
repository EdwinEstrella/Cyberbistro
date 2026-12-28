-- Atomic online checkout: everything a sale writes is committed together or not at all, and a
-- table's items can only be charged once even if several registers charge at the same moment.
--
-- Runs as the caller (SECURITY INVOKER): row level security still decides who may sell.
-- Only two steps need elevated rights, and each one re-checks membership itself.

CREATE SCHEMA IF NOT EXISTS cloudix_private;
GRANT USAGE ON SCHEMA cloudix_private TO authenticated;

-- Inserts the payload keys that exist as columns; column defaults apply to the rest.
CREATE OR REPLACE FUNCTION cloudix_private.insert_payload(p_table text, p_payload jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = 'pg_catalog'
AS $$
DECLARE v_cols text; v_rows integer;
BEGIN
  SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO v_cols
  FROM pg_attribute a
  WHERE a.attrelid = format('public.%I', p_table)::regclass
    AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
    AND p_payload ? a.attname;
  EXECUTE format('INSERT INTO public.%1$I (%2$s) SELECT %2$s FROM jsonb_populate_record(NULL::public.%1$I, $1)', p_table, v_cols)
    USING p_payload;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END;
$$;

-- Kitchen tickets are admin-delete-only under RLS, but charging the table retires them.
CREATE OR REPLACE FUNCTION cloudix_private.retire_paid_comandas(p_tenant_id uuid, p_comanda_ids uuid[], p_invoice_ids uuid[])
RETURNS void
LANGUAGE sql SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM public.comandas c
  WHERE c.tenant_id = p_tenant_id
    AND c.id = ANY (p_comanda_ids)
    AND p_tenant_id = ANY (cloudix_private.member_tenant_ids())
    AND EXISTS (
      SELECT 1 FROM public.consumos k
      WHERE k.comanda_id = c.id AND k.tenant_id = p_tenant_id AND k.factura_id = ANY (p_invoice_ids)
    );
$$;

-- Deducts recipe ingredients. Same maths as src/shared/lib/inventoryDeductions.ts.
CREATE OR REPLACE FUNCTION cloudix_private.deduct_invoice_inventory(p_tenant_id uuid, p_invoice_ids uuid[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE d record; v_before numeric; v_cost numeric;
BEGIN
  IF NOT (p_tenant_id = ANY (cloudix_private.member_tenant_ids())) AND NOT public.cyberbistro_is_super_admin() THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'insufficient_privilege';
  END IF;

  -- Ordered by product so concurrent sales always lock in the same order (no deadlocks).
  FOR d IN
    WITH items AS (
      SELECT f.id AS factura_id, f.numero_factura, f.sucursal_id,
             btrim(COALESCE(i.item ->> 'plato_id', i.item ->> 'id', '')) AS plato_id,
             (COALESCE(i.item ->> 'cantidad', i.item ->> 'quantity', '0'))::numeric AS qty,
             CASE WHEN jsonb_typeof(i.item -> 'opciones') = 'array' THEN i.item -> 'opciones' ELSE '[]'::jsonb END AS opciones
      FROM public.facturas f
      CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(f.items) = 'array' THEN f.items ELSE '[]'::jsonb END) AS i(item)
      WHERE f.tenant_id = p_tenant_id AND f.id = ANY (p_invoice_ids)
    ), needs AS (
      SELECT i.factura_id, i.numero_factura, i.sucursal_id, r.insumo_id, r.cantidad * i.qty AS qty
      FROM items i
      JOIN public.recetas r ON r.tenant_id = p_tenant_id AND r.plato_id::text = i.plato_id
      WHERE i.qty > 0 AND r.cantidad > 0
      UNION ALL
      SELECT i.factura_id, i.numero_factura, i.sucursal_id, mr.insumo_id,
             mr.cantidad * (o.opt ->> 'quantity')::numeric * i.qty
      FROM items i
      CROSS JOIN LATERAL jsonb_array_elements(i.opciones) AS o(opt)
      JOIN public.modifier_option_recetas mr ON mr.tenant_id = p_tenant_id AND mr.option_id::text = btrim(o.opt ->> 'option_id')
      WHERE i.qty > 0 AND mr.cantidad > 0 AND (o.opt ->> 'quantity')::numeric > 0
    )
    SELECT n.insumo_id, n.factura_id, n.numero_factura, n.sucursal_id, sum(n.qty) AS qty
    FROM needs n
    GROUP BY 1, 2, 3, 4
    ORDER BY n.insumo_id, n.factura_id
  LOOP
    UPDATE public.productos_inventario p
    SET stock_actual = p.stock_actual - d.qty, updated_at = now()
    WHERE p.id = d.insumo_id AND p.tenant_id = p_tenant_id
    RETURNING p.stock_actual + d.qty, p.costo_promedio INTO v_before, v_cost;
    CONTINUE WHEN NOT FOUND;

    INSERT INTO public.inventario_movimientos
      (tenant_id, sucursal_id, producto_id, tipo, cantidad, stock_antes, stock_despues, costo_unitario, motivo, referencia, usuario_id)
    VALUES
      (p_tenant_id, d.sucursal_id, d.insumo_id, 'salida', d.qty, v_before, v_before - d.qty, COALESCE(v_cost, 0),
       'Sale', 'Invoice #' || d.numero_factura, public.cyberbistro_auth_user_id());
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.cloudix_commit_checkout(p_tenant_id uuid, p_writes jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = 'pg_catalog', 'public', 'pg_temp'
SET lock_timeout = '8s'
AS $$
DECLARE
  w record;
  v_invoice_ids uuid[];
  v_paid_ids uuid[];
  v_existing integer;
  v_rows integer;
BEGIN
  IF public.cyberbistro_auth_user_id() IS NULL OR p_tenant_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'insufficient_privilege';
  END IF;
  IF jsonb_typeof(p_writes) IS DISTINCT FROM 'array' OR jsonb_array_length(p_writes) > 2000 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'CHECKOUT_INVALID';
  END IF;

  FOR w IN SELECT e ->> 'table' AS tbl, e ->> 'op' AS op, e ->> 'id' AS id, e -> 'payload' AS payload
           FROM jsonb_array_elements(p_writes) AS t(e)
  LOOP
    IF NOT COALESCE(
         (w.tbl IN ('facturas','cuentas_cobrar','cxc_pagos','ecf_documents','fiscal_outbox') AND w.op = 'insert')
         OR (w.tbl = 'consumos' AND w.op IN ('insert','update'))
         OR (w.tbl = 'comandas' AND w.op IN ('insert','delete')), false)
       OR w.id IS NULL
       OR (w.op <> 'delete' AND jsonb_typeof(w.payload) IS DISTINCT FROM 'object')
    THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'CHECKOUT_INVALID', DETAIL = format('%s/%s', w.tbl, w.op);
    END IF;
  END LOOP;

  SELECT array_agg((e ->> 'id')::uuid ORDER BY e ->> 'id') INTO v_invoice_ids
  FROM jsonb_array_elements(p_writes) AS t(e) WHERE e ->> 'table' = 'facturas';
  IF v_invoice_ids IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'CHECKOUT_INVALID', DETAIL = 'no invoice';
  END IF;

  -- Safe retry: the same sale sent twice (lost response, double tap) is answered, not repeated.
  PERFORM pg_advisory_xact_lock(hashtextextended('cloudix_checkout:' || v_invoice_ids[1]::text, 0));
  SELECT count(*) INTO v_existing FROM public.facturas f WHERE f.tenant_id = p_tenant_id AND f.id = ANY (v_invoice_ids);
  IF v_existing = cardinality(v_invoice_ids) THEN
    RETURN jsonb_build_object('status', 'already_committed', 'invoice_ids', to_jsonb(v_invoice_ids));
  ELSIF v_existing > 0 THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CHECKOUT_INVALID', DETAIL = 'partially committed';
  END IF;

  -- Lock the table's items in a fixed order; a second register waits here and then sees them paid.
  SELECT array_agg((e ->> 'id')::uuid) INTO v_paid_ids
  FROM jsonb_array_elements(p_writes) AS t(e) WHERE e ->> 'table' = 'consumos' AND e ->> 'op' = 'update';
  IF v_paid_ids IS NOT NULL THEN
    PERFORM 1 FROM public.consumos c WHERE c.tenant_id = p_tenant_id AND c.id = ANY (v_paid_ids) ORDER BY c.id FOR UPDATE;

    IF EXISTS (SELECT 1 FROM public.consumos c WHERE c.tenant_id = p_tenant_id AND c.id = ANY (v_paid_ids)
               AND (c.estado = 'pagado' OR c.factura_id IS NOT NULL)) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CHECKOUT_ALREADY_PAID';
    END IF;

    -- Removed, or edited by a waiter after this register loaded the account.
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_writes) AS t(e)
      LEFT JOIN public.consumos c ON c.id = (e ->> 'id')::uuid AND c.tenant_id = p_tenant_id
      WHERE e ->> 'table' = 'consumos' AND e ->> 'op' = 'update'
        AND (c.id IS NULL
          OR c.cantidad IS DISTINCT FROM (e -> 'payload' ->> 'cantidad')::numeric
          OR c.subtotal IS DISTINCT FROM (e -> 'payload' ->> 'subtotal')::numeric)
    ) THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CHECKOUT_ITEMS_CHANGED';
    END IF;
  END IF;

  FOR w IN
    SELECT e ->> 'table' AS tbl, e -> 'payload' AS payload, (e ->> 'id')::uuid AS id
    FROM jsonb_array_elements(p_writes) WITH ORDINALITY AS t(e, n)
    WHERE e ->> 'op' = 'insert'
    ORDER BY array_position(ARRAY['facturas','comandas','consumos','cuentas_cobrar','cxc_pagos','ecf_documents','fiscal_outbox'], e ->> 'table'), n
  LOOP
    IF w.tbl = 'facturas' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('cloudix_invoice:' || p_tenant_id::text || ':' || (w.payload ->> 'numero_factura'), 0));
      IF EXISTS (SELECT 1 FROM public.facturas f WHERE f.tenant_id = p_tenant_id AND f.numero_factura = (w.payload ->> 'numero_factura')::integer) THEN
        RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CHECKOUT_NUMBER_TAKEN';
      END IF;
    END IF;
    v_rows := cloudix_private.insert_payload(w.tbl, w.payload || jsonb_build_object('id', w.id, 'tenant_id', p_tenant_id));
    IF v_rows <> 1 THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'CHECKOUT_INVALID', DETAIL = w.tbl;
    END IF;
  END LOOP;

  IF v_paid_ids IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM jsonb_array_elements(p_writes) AS t(e)
      WHERE e ->> 'table' = 'consumos' AND e ->> 'op' = 'update'
        AND ((e -> 'payload' ->> 'factura_id')::uuid = ANY (v_invoice_ids)) IS NOT TRUE
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'CHECKOUT_INVALID', DETAIL = 'item without invoice';
    END IF;
    UPDATE public.consumos c
    SET estado = 'pagado', factura_id = (e -> 'payload' ->> 'factura_id')::uuid, updated_at = now()
    FROM jsonb_array_elements(p_writes) AS t(e)
    WHERE e ->> 'table' = 'consumos' AND e ->> 'op' = 'update'
      AND c.id = (e ->> 'id')::uuid AND c.tenant_id = p_tenant_id;
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    IF v_rows <> cardinality(v_paid_ids) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'insufficient_privilege';
    END IF;
  END IF;

  PERFORM cloudix_private.retire_paid_comandas(p_tenant_id, array_agg((e ->> 'id')::uuid), v_invoice_ids)
  FROM jsonb_array_elements(p_writes) AS t(e)
  WHERE e ->> 'table' = 'comandas' AND e ->> 'op' = 'delete'
  HAVING count(*) > 0;

  PERFORM cloudix_private.deduct_invoice_inventory(p_tenant_id, v_invoice_ids);

  RETURN jsonb_build_object('status', 'committed', 'invoice_ids', to_jsonb(v_invoice_ids));
END;
$$;

REVOKE ALL ON FUNCTION cloudix_private.insert_payload(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION cloudix_private.retire_paid_comandas(uuid, uuid[], uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION cloudix_private.deduct_invoice_inventory(uuid, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cloudix_commit_checkout(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION cloudix_private.insert_payload(text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION cloudix_private.retire_paid_comandas(uuid, uuid[], uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION cloudix_private.deduct_invoice_inventory(uuid, uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cloudix_commit_checkout(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
