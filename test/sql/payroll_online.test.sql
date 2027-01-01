-- Payroll payments made online: expense, weekly pay, annulment and permissions.
\set ON_ERROR_STOP 1
\ir fixtures/online_db.sql

CREATE TABLE gastos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants, sucursal_id uuid REFERENCES sucursales,
  descripcion text NOT NULL, monto numeric NOT NULL CHECK (monto > 0), metodo_pago text, fecha_gasto timestamptz NOT NULL DEFAULT now(), created_by_auth_user_id uuid);
\ir ../../supabase/migrations/20260829160000_add-payroll-schema.sql
CREATE FUNCTION register_nomina_pago(uuid, text, bigint, bigint DEFAULT 0, bigint DEFAULT 0, uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS '';
\ir ../../supabase/migrations/20261231160000_payroll_online_expense_and_weekly.sql
\ir ../../supabase/migrations/20261231160000_payroll_online_expense_and_weekly.sql

INSERT INTO tenants (id) VALUES (fx('t',1)), (fx('t',2));
INSERT INTO sucursales VALUES (fx('s',1), fx('t',1)), (fx('s',2), fx('t',2));
INSERT INTO tenant_users (id, tenant_id, auth_user_id, email, rol) VALUES
  (fx('tu',1), fx('t',1), fx('u',1), 'duena@x.com', 'admin'), (fx('tu',2), fx('t',2), fx('u',2), 'otra@x.com', 'admin'),
  (fx('tu',3), fx('t',1), fx('u',3), 'cajera@x.com', 'cajera');
INSERT INTO nomina_empleados (id, tenant_id, sucursal_id, nombre_completo, identificacion, cargo, salario_base_mensual, frecuencia_pago) VALUES
  (fx('e',1), fx('t',1), fx('s',1), 'Sofia', '1', 'Cocinera', 2400000, 'quincenal'),
  (fx('e',2), fx('t',1), fx('s',1), 'Pedro', '2', 'Ayudante', 2400000, 'semanal');
CREATE FUNCTION as_user(n integer) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claims', json_build_object('sub', fx('u',n))::text, true) $$;
CREATE FUNCTION expect_pay_error(p_employee uuid, p_amount bigint, p_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM register_nomina_pago(p_employee, 'x', p_amount);
  RAISE EXCEPTION 'expected % but it was paid', p_message;
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE '%' || p_message || '%' OR SQLERRM LIKE 'expected %' THEN RAISE; END IF;
END $$;

BEGIN; SELECT as_user(1); SET LOCAL ROLE authenticated;
DO $$
DECLARE r record;
BEGIN
  -- 12,000 + 1,500 - 2,000 = 11,500, paid in two parts.
  SELECT * INTO r FROM register_nomina_pago(fx('e',1), '2026-12-2', 1000000, 150000, 200000, NULL, '2026-12-30T12:00:00Z', '[{"type":"Adelanto"}]');
  ASSERT r.due_cents = 1150000 AND r.pending_cents = 150000, 'wrong balance';
  -- Computers with the previous version do not send the date.
  SELECT * INTO r FROM register_nomina_pago(p_empleado_id := fx('e',1), p_periodo := '2026-12-2', p_monto_pagado := 150000, p_total_bonos := 0, p_total_descuentos := 0);
  ASSERT r.pending_cents = 0 AND r.paid_total_cents = 1150000;
  SELECT * INTO r FROM register_nomina_pago(fx('e',2), '2026-W53', 600000);
  ASSERT r.period_salary_cents = 600000 AND r.pending_cents = 0, 'weekly pay is a quarter of the salary';
END $$;
SELECT expect_pay_error(fx('e',2), 600001, 'Overpayment');
SELECT as_user(2); SELECT expect_pay_error(fx('e',1), 100, 'Not authorized');
SELECT as_user(3); SELECT expect_pay_error(fx('e',1), 100, 'Not authorized');
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT array_agg(monto ORDER BY monto) FROM gastos) = ARRAY[1500, 6000, 10000]::numeric[], 'expenses in pesos';
  ASSERT (SELECT count(*) FROM nomina_pagos p JOIN gastos g ON g.id = p.gasto_id AND g.payroll_payment_id = p.id AND g.fecha_gasto = p.created_at
    AND g.tenant_id = fx('t',1) AND g.sucursal_id = fx('s',1)) = 3, 'payment and expense are linked';
  ASSERT (SELECT fecha_gasto = '2026-12-30T12:00:00Z' FROM gastos WHERE monto = 10000);
  ASSERT (SELECT array_agg(jsonb_array_length(ajustes) ORDER BY monto_pagado) FROM nomina_pagos) = ARRAY[0, 0, 1], 'adjustments for the receipt';
  DELETE FROM nomina_pagos WHERE monto_pagado = 600000;
  ASSERT (SELECT count(*) FROM gastos) = 2, 'annulling must remove the expense';
  ASSERT NOT has_function_privilege('anon', 'register_nomina_pago(uuid, text, bigint, bigint, bigint, uuid, timestamptz, jsonb)', 'EXECUTE');
END $$;
ROLLBACK;
