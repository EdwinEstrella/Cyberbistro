-- Payroll online: the payment writes its expense, weekly pay is accepted, and annulling
-- a payment removes its expense in the same step. The adjustments are kept for the receipt.
BEGIN;

ALTER TABLE public.nomina_empleados DROP CONSTRAINT IF EXISTS nomina_empleados_frecuencia_pago_check;
ALTER TABLE public.nomina_empleados ADD CONSTRAINT nomina_empleados_frecuencia_pago_check
  CHECK (frecuencia_pago IN ('mensual', 'quincenal', 'semanal'));

ALTER TABLE public.gastos DROP CONSTRAINT IF EXISTS gastos_payroll_payment_id_fkey;
ALTER TABLE public.gastos ADD CONSTRAINT gastos_payroll_payment_id_fkey
  FOREIGN KEY (payroll_payment_id) REFERENCES public.nomina_pagos(id) ON DELETE CASCADE;

ALTER TABLE public.nomina_pagos ADD COLUMN IF NOT EXISTS ajustes jsonb NOT NULL DEFAULT '[]';

-- A new argument is a new signature; the old one must go or calls become ambiguous.
DROP FUNCTION IF EXISTS public.register_nomina_pago(uuid, text, bigint, bigint, bigint, uuid);
DROP FUNCTION IF EXISTS public.register_nomina_pago(uuid, text, bigint, bigint, bigint, uuid, timestamptz, jsonb);

CREATE FUNCTION public.register_nomina_pago(
  p_empleado_id uuid,
  p_periodo text,
  p_monto_pagado bigint,
  p_total_bonos bigint DEFAULT 0,
  p_total_descuentos bigint DEFAULT 0,
  p_pago_id uuid DEFAULT NULL,
  p_fecha timestamptz DEFAULT NULL,
  p_ajustes jsonb DEFAULT '[]'
)
RETURNS TABLE (
  payment_id uuid,
  period_salary_cents bigint,
  due_cents bigint,
  amount_paid_cents bigint,
  pending_cents bigint,
  paid_total_cents bigint
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_employee public.nomina_empleados%ROWTYPE;
  v_existing public.nomina_pagos%ROWTYPE;
  v_period_salary_cents bigint;
  v_prior_bonus_cents bigint;
  v_prior_discount_cents bigint;
  v_prior_paid_cents bigint;
  v_due_cents bigint;
  v_pending_cents bigint;
  v_paid_total_cents bigint;
  v_payment_id uuid;
  v_expense_id uuid := gen_random_uuid();
  v_paid_at timestamptz := COALESCE(p_fecha, now());
BEGIN
  IF p_periodo IS NULL OR btrim(p_periodo) = '' THEN
    RAISE EXCEPTION 'Payroll period is required' USING ERRCODE = '22023';
  END IF;

  IF p_monto_pagado IS NULL OR p_monto_pagado <= 0
    OR p_total_bonos IS NULL OR p_total_bonos < 0
    OR p_total_descuentos IS NULL OR p_total_descuentos < 0 THEN
    RAISE EXCEPTION 'Payroll amounts must be non-negative and the payment must be positive' USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_employee
    FROM public.nomina_empleados
   WHERE id = p_empleado_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payroll employee not found' USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.cyberbistro_has_tenant_role(v_employee.tenant_id, ARRAY['admin', 'contabilidad'])
    OR NOT public.cyberbistro_can_access_branch(v_employee.tenant_id, v_employee.sucursal_id) THEN
    RAISE EXCEPTION 'Not authorized to register payroll payments' USING ERRCODE = '42501';
  END IF;

  IF v_employee.activo IS NOT TRUE THEN
    RAISE EXCEPTION 'Payroll employee is inactive' USING ERRCODE = 'P0001';
  END IF;

  IF p_pago_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.nomina_pagos WHERE id = p_pago_id;
    IF FOUND THEN
      IF v_existing.empleado_id <> v_employee.id
        OR v_existing.periodo <> p_periodo
        OR v_existing.monto_pagado <> p_monto_pagado
        OR v_existing.total_bonos <> p_total_bonos
        OR v_existing.total_descuentos <> p_total_descuentos THEN
        RAISE EXCEPTION 'Payroll payment id conflicts with an existing payment' USING ERRCODE = 'P0001';
      END IF;

      SELECT COALESCE(SUM(monto_pagado), 0)
        INTO v_paid_total_cents
        FROM public.nomina_pagos
       WHERE empleado_id = v_employee.id AND periodo = p_periodo;

      RETURN QUERY SELECT
        v_existing.id,
        v_existing.monto_base,
        v_existing.monto_neto,
        v_existing.monto_pagado,
        v_existing.monto_pendiente,
        v_paid_total_cents;
      RETURN;
    END IF;
  END IF;

  SELECT COALESCE(first_payment.monto_base, CASE v_employee.frecuencia_pago
      WHEN 'quincenal' THEN round(v_employee.salario_base_mensual::numeric / 2)::bigint
      WHEN 'semanal' THEN round(v_employee.salario_base_mensual::numeric / 4)::bigint
      ELSE v_employee.salario_base_mensual
    END),
    COALESCE(SUM(pago.total_bonos), 0),
    COALESCE(SUM(pago.total_descuentos), 0),
    COALESCE(SUM(pago.monto_pagado), 0)
    INTO v_period_salary_cents, v_prior_bonus_cents, v_prior_discount_cents, v_prior_paid_cents
    FROM public.nomina_pagos AS pago
    LEFT JOIN LATERAL (
      SELECT monto_base
      FROM public.nomina_pagos
      WHERE empleado_id = v_employee.id AND periodo = p_periodo
      ORDER BY created_at ASC, id ASC
      LIMIT 1
    ) AS first_payment ON true
    WHERE pago.empleado_id = v_employee.id
      AND pago.periodo = p_periodo
    GROUP BY first_payment.monto_base;

  v_period_salary_cents := COALESCE(
    v_period_salary_cents,
    CASE v_employee.frecuencia_pago
      WHEN 'quincenal' THEN round(v_employee.salario_base_mensual::numeric / 2)::bigint
      WHEN 'semanal' THEN round(v_employee.salario_base_mensual::numeric / 4)::bigint
      ELSE v_employee.salario_base_mensual
    END
  );
  v_prior_bonus_cents := COALESCE(v_prior_bonus_cents, 0);
  v_prior_discount_cents := COALESCE(v_prior_discount_cents, 0);
  v_prior_paid_cents := COALESCE(v_prior_paid_cents, 0);
  v_due_cents := GREATEST(v_period_salary_cents + v_prior_bonus_cents - v_prior_discount_cents + p_total_bonos - p_total_descuentos, 0);
  v_pending_cents := GREATEST(v_due_cents - v_prior_paid_cents, 0);

  IF p_monto_pagado > v_pending_cents THEN
    RAISE EXCEPTION 'Overpayment not allowed' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.nomina_pagos (
    id, empleado_id, periodo, monto_base, total_bonos, total_descuentos,
    monto_neto, monto_pagado, monto_pendiente, gasto_id, created_at, ajustes
  ) VALUES (
    COALESCE(p_pago_id, gen_random_uuid()),
    v_employee.id, p_periodo, v_period_salary_cents, p_total_bonos, p_total_descuentos,
    v_due_cents, p_monto_pagado, v_pending_cents - p_monto_pagado, v_expense_id, v_paid_at,
    CASE WHEN jsonb_typeof(p_ajustes) = 'array' THEN p_ajustes ELSE '[]'::jsonb END
  )
  RETURNING id INTO v_payment_id;

  -- The payment is also an expense of the business: both are saved or neither is.
  INSERT INTO public.gastos (
    id, tenant_id, sucursal_id, descripcion, monto, metodo_pago, fecha_gasto,
    created_by_auth_user_id, payroll_payment_id, payroll_sync_status
  ) VALUES (
    v_expense_id, v_employee.tenant_id,
    (SELECT id FROM public.sucursales WHERE id = v_employee.sucursal_id),
    'Nómina de ' || v_employee.nombre_completo || ' (' || p_periodo || ')',
    p_monto_pagado / 100.0, 'efectivo', v_paid_at,
    public.cloudix_auth_user_id(), v_payment_id, 'committed'
  );

  RETURN QUERY SELECT
    v_payment_id,
    v_period_salary_cents,
    v_due_cents,
    p_monto_pagado,
    v_pending_cents - p_monto_pagado,
    v_prior_paid_cents + p_monto_pagado;
END;
$$;

REVOKE ALL ON FUNCTION public.register_nomina_pago(uuid, text, bigint, bigint, bigint, uuid, timestamptz, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_nomina_pago(uuid, text, bigint, bigint, bigint, uuid, timestamptz, jsonb) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
