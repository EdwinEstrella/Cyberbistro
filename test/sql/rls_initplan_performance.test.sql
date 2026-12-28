-- Proves the RLS rewrite changes speed only: same visible/writable rows for every kind of user.
\set ON_ERROR_STOP 1
\ir fixtures/online_db.sql

INSERT INTO tenants (id) SELECT fx('t', n) FROM generate_series(1,3) n;
INSERT INTO sucursales (id, tenant_id) SELECT fx('s', n), fx('t', (n+1)/2) FROM generate_series(1,6) n;
INSERT INTO tenant_users (id, tenant_id, auth_user_id, email, rol, activo, sales_access_granted)
SELECT fx('tu', t*100+r.i), fx('t', t), CASE WHEN r.pending THEN NULL ELSE fx('u', t*100+r.i) END, format('u%s@x.com', t*100+r.i), r.rol, r.activo, r.sales
FROM generate_series(1,3) t CROSS JOIN (VALUES
  (1,'admin',true,false,false),(2,'cajera',true,false,false),(3,'mesero',true,false,false),(4,'cocina',true,false,false),
  (5,'contabilidad',true,false,false),(6,'contabilidad',true,true,false),(7,'cajera',false,false,false),(8,'cajera',true,false,true),
  (9,'rol_raro',true,false,false)) r(i,rol,activo,sales,pending);
-- Granted one of the two branches; user 9 none. Tenant 1's cashier also has a stray grant row for tenant 2's branch.
INSERT INTO tenant_user_sucursales SELECT fx('t',t), fx('tu',t*100+i), fx('s',t*2-1) FROM generate_series(1,3) t, generate_series(2,8) i;
INSERT INTO tenant_user_sucursales VALUES (fx('t',1), fx('tu',102), fx('s',3));
-- Someone invited by email in a second business as well.
INSERT INTO tenant_users (id, tenant_id, email, rol) VALUES (fx('tu',999), fx('t',2), 'u102@x.com', 'mesero');
INSERT INTO cyberbistro_super_admins VALUES (fx('u', 900));

DO $$ DECLARE t text; BEGIN
  INSERT INTO facturas (id, numero_factura, mesa_numero, tenant_id, sucursal_id) SELECT fx('f',n), n, 1, fx('t',n%3+1), CASE WHEN n%7=0 THEN NULL ELSE fx('s', n%6+1) END FROM generate_series(1,210) n;
  INSERT INTO comandas (id, tenant_id, sucursal_id) SELECT id, tenant_id, sucursal_id FROM facturas;
  INSERT INTO consumos (id, plato_id, nombre, precio_unitario, subtotal, estado, tenant_id, sucursal_id, created_by_auth_user_id)
    SELECT id, 1, 'x', 1, 1, CASE WHEN numero_factura%4=0 THEN 'pagado' ELSE 'pedido' END, tenant_id, sucursal_id, fx('u', 102 + (numero_factura%3)*100) FROM facturas;
  INSERT INTO cuentas_cobrar (id, tenant_id, sucursal_id, factura_id, customer_id, monto_total, fecha_vencimiento) SELECT id, tenant_id, sucursal_id, id, id, 1, now() FROM facturas;
  INSERT INTO cxc_pagos (id, tenant_id, sucursal_id, cuenta_cobrar_id, monto, metodo_pago) SELECT id, tenant_id, sucursal_id, id, 1, 'efectivo' FROM facturas;
  INSERT INTO productos_inventario (id, tenant_id, sucursal_id, nombre) SELECT id, tenant_id, sucursal_id, 'p' FROM facturas;
  INSERT INTO inventario_movimientos (id, tenant_id, sucursal_id, producto_id, tipo, cantidad, stock_antes, stock_despues) SELECT id, tenant_id, sucursal_id, id, 'salida', 1, 1, 0 FROM facturas;
  INSERT INTO ecf_documents (id, tenant_id, factura_id) SELECT id, tenant_id, id FROM facturas;
  INSERT INTO fiscal_outbox (id, tenant_id, ecf_document_id, factura_id, idempotency_key) SELECT id, tenant_id, id, id, id::text FROM facturas;
END $$;

CREATE TABLE access_snapshot (phase text, who text, tbl text, action text, ids text);
-- Records which rows each user can read, update, delete and insert.
CREATE FUNCTION snapshot_access(p_phase text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE u record; t text; v text; r record; n integer; a text; ok text;
BEGIN
  FOR u IN SELECT format('u%s', x) AS who, fx('u', x) AS uid, format('u%s@x.com', x) AS email, 'authenticated' AS db_role
             FROM (SELECT tt*100+i AS x FROM generate_series(1,3) tt, generate_series(1,9) i UNION ALL SELECT 900 UNION ALL SELECT 901) q
           UNION ALL SELECT 'anon', NULL, NULL, 'anon' LOOP
    PERFORM set_config('request.jwt.claims', CASE WHEN u.uid IS NULL THEN '{"role":"anon"}' ELSE json_build_object('sub', u.uid, 'email', u.email)::text END, true);
    FOREACH t IN ARRAY ARRAY['facturas','consumos','comandas','cuentas_cobrar','cxc_pagos','productos_inventario','inventario_movimientos','ecf_documents','fiscal_outbox','tenant_users'] LOOP
      EXECUTE format('SET LOCAL ROLE %I', u.db_role);
      EXECUTE format('SELECT md5(string_agg(id::text, '','' ORDER BY id)) || '':'' || count(*) FROM %I', t) INTO v;
      RESET ROLE;
      INSERT INTO access_snapshot VALUES (p_phase, u.who, t, 'select', v);
      FOREACH a IN ARRAY ARRAY['update','delete'] LOOP
        BEGIN
          EXECUTE format('SET LOCAL ROLE %I', u.db_role);
          EXECUTE CASE a WHEN 'update' THEN format('WITH x AS (UPDATE %I SET tenant_id = tenant_id RETURNING id)', t)
                         ELSE format('WITH x AS (DELETE FROM %I RETURNING id)', t) END
            || ' SELECT md5(string_agg(id::text, '','' ORDER BY id)) || '':'' || count(*) FROM x' INTO v;
          RAISE EXCEPTION USING ERRCODE = 'ZZ001', MESSAGE = COALESCE(v, 'none');
        EXCEPTION WHEN SQLSTATE 'ZZ001' THEN v := SQLERRM; WHEN OTHERS THEN v := 'error ' || SQLSTATE; END;
        RESET ROLE;
        INSERT INTO access_snapshot VALUES (p_phase, u.who, t, a, v);
      END LOOP;
    END LOOP;
    ok := '';
    FOR r IN SELECT tt, s FROM generate_series(1,3) tt, generate_series(0,6) s LOOP
      FOREACH t IN ARRAY ARRAY['facturas','comandas'] LOOP
        BEGIN
          EXECUTE format('SET LOCAL ROLE %I', u.db_role);
          IF t = 'facturas' THEN INSERT INTO facturas (numero_factura, mesa_numero, tenant_id, sucursal_id) VALUES (1, 1, fx('t', r.tt), CASE WHEN r.s > 0 THEN fx('s', r.s) END);
          ELSE INSERT INTO comandas (tenant_id, sucursal_id) VALUES (fx('t', r.tt), CASE WHEN r.s > 0 THEN fx('s', r.s) END); END IF;
          RAISE EXCEPTION USING ERRCODE = 'ZZ001';
        EXCEPTION WHEN SQLSTATE 'ZZ001' THEN ok := ok || format('%s:%s/%s ', t, r.tt, r.s); WHEN insufficient_privilege THEN NULL; END;
        RESET ROLE;
      END LOOP;
    END LOOP;
    INSERT INTO access_snapshot VALUES (p_phase, u.who, 'facturas+comandas', 'insert', ok);
  END LOOP;
END $$;

BEGIN; SELECT snapshot_access('before'); COMMIT;
BEGIN; \ir ../../supabase/migrations/20261228100000_rls_initplan_performance.sql
COMMIT;
BEGIN; SELECT snapshot_access('after'); COMMIT;

DO $$
DECLARE v_diff integer; v_total integer; v_slow integer; v_allowed integer;
BEGIN
  SELECT count(*) INTO v_total FROM access_snapshot WHERE phase = 'before';
  SELECT count(*) INTO v_diff FROM (
    (SELECT who, tbl, action, ids FROM access_snapshot WHERE phase='before' EXCEPT SELECT who, tbl, action, ids FROM access_snapshot WHERE phase='after')
    UNION ALL
    (SELECT who, tbl, action, ids FROM access_snapshot WHERE phase='after' EXCEPT SELECT who, tbl, action, ids FROM access_snapshot WHERE phase='before')) d;
  ASSERT v_diff = 0, format('RLS rewrite changed access in %s cases', v_diff);
  SELECT count(*) INTO v_allowed FROM access_snapshot WHERE phase='before' AND ids ~ ':[1-9]';
  ASSERT v_allowed > 100, 'fixture grants almost nothing, the comparison would be meaningless';
  SELECT count(*) INTO v_slow FROM pg_policies WHERE schemaname='public'
    AND coalesce(qual,'') || coalesce(with_check,'') ~ '(cyberbistro_has_tenant_role|cloudix_branch_grant_required|EXISTS \( SELECT 1\s+FROM tenant_users)';
  ASSERT v_slow = 0, format('%s policies still evaluate permissions per row', v_slow);
  RAISE NOTICE 'access identical in % checks', v_total;
END $$;

-- The rollback restores the exact original expressions.
CREATE TEMP TABLE rewritten AS SELECT tablename, policyname, qual, with_check FROM pg_policies WHERE schemaname='public';
DO $$ DECLARE v integer; BEGIN
  CREATE TEMP TABLE backup AS SELECT * FROM cloudix_private.rls_policy_backup;
  v := cloudix_private.restore_rls_policies();
  ASSERT v > 0;
  ASSERT NOT EXISTS (SELECT 1 FROM backup b JOIN pg_policies p ON p.tablename=b.table_name AND p.policyname=b.policy_name
    WHERE p.qual IS DISTINCT FROM b.using_expr OR p.with_check IS DISTINCT FROM b.check_expr), 'rollback differs from original';
END $$;
SELECT 'rls_initplan_performance: OK' AS result;
