-- The DGII no longer accepts B-series receipts (B01..B17). Issued invoices are not touched.
-- The ncf_bXX columns stay until no installed desktop version reads them.

-- Both functions still handed out B numbers to anyone who called them.
CREATE OR REPLACE FUNCTION public.cloudix_reserve_ncf(p_tenant_id uuid, p_ncf_tipo text DEFAULT NULL::text)
RETURNS TABLE(ncf_fiscal_activo boolean, ncf_tipo_codigo text, seq_reserved integer)
LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'La serie B ya no existe. Use comprobantes electrónicos (e-CF).';
END;
$$;

CREATE OR REPLACE FUNCTION public.cyberbistro_reserve_ncf(p_tenant_id uuid, p_ncf_tipo text DEFAULT NULL::text)
RETURNS TABLE(ncf_fiscal_activo boolean, ncf_tipo_codigo text, seq_reserved integer)
LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'La serie B ya no existe. Use comprobantes electrónicos (e-CF).';
END;
$$;

-- One statement per row, so an e-CF number reserved at the same time is never lost.
UPDATE public.tenants
SET ncf_tipo_default = CASE WHEN ncf_tipo_default ~ '^B' THEN 'E32' ELSE ncf_tipo_default END,
    ncf_secuencias_por_tipo = ncf_secuencias_por_tipo - ARRAY['B01','B02','B14','B15','B16','B17'],
    ncf_tipos_activos = ncf_tipos_activos - ARRAY['B01','B02','B14','B15','B16','B17'],
    updated_at = now()
WHERE ncf_tipo_default ~ '^B'
   OR ncf_secuencias_por_tipo ?| ARRAY['B01','B02','B14','B15','B16','B17']
   OR ncf_tipos_activos ?| ARRAY['B01','B02','B14','B15','B16','B17'];
