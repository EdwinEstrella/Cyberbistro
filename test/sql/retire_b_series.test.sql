\set ON_ERROR_STOP 1
CREATE TABLE public.tenants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), nombre text, ncf_tipo_default text,
  ncf_secuencias_por_tipo jsonb DEFAULT '{}', ncf_tipos_activos jsonb NOT NULL DEFAULT '{}', updated_at timestamptz DEFAULT '2026-01-01');
INSERT INTO public.tenants (nombre, ncf_tipo_default, ncf_secuencias_por_tipo, ncf_tipos_activos) VALUES
  ('b', 'B02', '{"B01": 297, "B02": 5946, "E31": 41, "E32": 63}', '{"B14": false, "E44": false}'),
  ('e', 'E31', '{"E31": 7}', '{}'),
  ('nulo', NULL, NULL, '{}');
\ir ../../supabase/migrations/20261228150000_retire_b_series.sql
DO $$
BEGIN
  ASSERT (SELECT (ncf_tipo_default, ncf_secuencias_por_tipo, ncf_tipos_activos) = ('E32', '{"E31": 41, "E32": 63}'::jsonb, '{"E44": false}'::jsonb) FROM public.tenants WHERE nombre = 'b'), 'B keys must go and e-CF counters must stay';
  ASSERT (SELECT count(*) = 2 FROM public.tenants WHERE nombre <> 'b' AND updated_at = '2026-01-01'), 'other tenants must not change';
  BEGIN
    PERFORM * FROM public.cloudix_reserve_ncf(gen_random_uuid(), 'B02');
    ASSERT false, 'cloudix_reserve_ncf must refuse';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
  BEGIN
    PERFORM * FROM public.cyberbistro_reserve_ncf(gen_random_uuid(), 'B02');
    ASSERT false, 'cyberbistro_reserve_ncf must refuse';
  EXCEPTION WHEN raise_exception THEN NULL;
  END;
END $$;
\echo 'retire_b_series: ok'
