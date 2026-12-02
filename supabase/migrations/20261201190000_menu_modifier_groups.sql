-- ==============================================================================
-- Migration: Menu Modifier Groups, Options, Dish Links, and Option Recipes
-- Part of Feature: menu-modifier-groups (Task T1)
-- ==============================================================================

-- 1. Reusable modifier groups per tenant
CREATE TABLE IF NOT EXISTS public.modifier_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(trim(nombre)) > 0),
  obligatorio boolean NOT NULL DEFAULT false,
  min_select integer NOT NULL DEFAULT 0 CHECK (min_select >= 0),
  max_select integer NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  sort_order integer NOT NULL DEFAULT 0,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (min_select <= max_select)
);

-- 2. Options within a modifier group
CREATE TABLE IF NOT EXISTS public.modifier_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.modifier_groups(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (length(trim(nombre)) > 0),
  precio_extra numeric(12,2) NOT NULL DEFAULT 0 CHECK (precio_extra >= 0),
  max_cantidad integer NOT NULL DEFAULT 1 CHECK (max_cantidad >= 1),
  disponible boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Join table linking dishes (platos) to modifier groups
CREATE TABLE IF NOT EXISTS public.plato_modifier_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  plato_id integer NOT NULL REFERENCES public.platos(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.modifier_groups(id) ON DELETE CASCADE,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plato_id, group_id)
);

-- 4. Inventory recipe lines attached to individual modifier options
CREATE TABLE IF NOT EXISTS public.modifier_option_recetas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  option_id uuid NOT NULL REFERENCES public.modifier_options(id) ON DELETE CASCADE,
  insumo_id uuid NOT NULL REFERENCES public.productos_inventario(id) ON DELETE CASCADE,
  cantidad numeric NOT NULL CHECK (cantidad > 0),
  unidad varchar,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (option_id, insumo_id)
);

-- 5. Indexes (pull keyset pagination + FK lookups)
CREATE INDEX IF NOT EXISTS idx_modifier_groups_tenant_id_id
  ON public.modifier_groups (tenant_id, id);

CREATE INDEX IF NOT EXISTS idx_modifier_options_tenant_id_id
  ON public.modifier_options (tenant_id, id);

CREATE INDEX IF NOT EXISTS idx_plato_modifier_groups_tenant_id_id
  ON public.plato_modifier_groups (tenant_id, id);

CREATE INDEX IF NOT EXISTS idx_modifier_option_recetas_tenant_id_id
  ON public.modifier_option_recetas (tenant_id, id);

CREATE INDEX IF NOT EXISTS idx_modifier_options_group_id
  ON public.modifier_options (group_id);

CREATE INDEX IF NOT EXISTS idx_plato_modifier_groups_plato_id
  ON public.plato_modifier_groups (plato_id);

CREATE INDEX IF NOT EXISTS idx_modifier_option_recetas_option_id
  ON public.modifier_option_recetas (option_id);

-- 6. Immutable option snapshots on sold lines
ALTER TABLE public.consumos
  ADD COLUMN IF NOT EXISTS opciones jsonb;

ALTER TABLE public.digital_order_items
  ADD COLUMN IF NOT EXISTS opciones jsonb;

COMMENT ON COLUMN public.consumos.opciones IS
  'Immutable snapshot array of {group_id, group_name, option_id, option_name, extra_price, quantity}.';

COMMENT ON COLUMN public.digital_order_items.opciones IS
  'Immutable snapshot array of {group_id, group_name, option_id, option_name, extra_price, quantity}.';

-- 7. Row Level Security and grants
ALTER TABLE public.modifier_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modifier_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.plato_modifier_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.modifier_option_recetas ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.modifier_groups FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.modifier_options FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.plato_modifier_groups FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.modifier_option_recetas FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modifier_groups TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modifier_options TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.plato_modifier_groups TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.modifier_option_recetas TO authenticated;

-- modifier_groups policies
DROP POLICY IF EXISTS cb_modifier_groups_tenant_select ON public.modifier_groups;
CREATE POLICY cb_modifier_groups_tenant_select ON public.modifier_groups
  FOR SELECT TO public
  USING (
    public.cyberbistro_has_tenant_role(
      tenant_id,
      ARRAY['admin', 'cajera', 'cajero', 'ventas', 'vender', 'vendedor', 'mesero', 'mesera', 'cocina', 'cocinero', 'contabilidad']
    )
  );

DROP POLICY IF EXISTS cb_modifier_groups_admin_insert ON public.modifier_groups;
CREATE POLICY cb_modifier_groups_admin_insert ON public.modifier_groups
  FOR INSERT TO public
  WITH CHECK (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

DROP POLICY IF EXISTS cb_modifier_groups_admin_update ON public.modifier_groups;
CREATE POLICY cb_modifier_groups_admin_update ON public.modifier_groups
  FOR UPDATE TO public
  USING (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']))
  WITH CHECK (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

DROP POLICY IF EXISTS cb_modifier_groups_admin_delete ON public.modifier_groups;
CREATE POLICY cb_modifier_groups_admin_delete ON public.modifier_groups
  FOR DELETE TO public
  USING (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

-- modifier_options policies
DROP POLICY IF EXISTS cb_modifier_options_tenant_select ON public.modifier_options;
CREATE POLICY cb_modifier_options_tenant_select ON public.modifier_options
  FOR SELECT TO public
  USING (
    public.cyberbistro_has_tenant_role(
      tenant_id,
      ARRAY['admin', 'cajera', 'cajero', 'ventas', 'vender', 'vendedor', 'mesero', 'mesera', 'cocina', 'cocinero', 'contabilidad']
    )
  );

DROP POLICY IF EXISTS cb_modifier_options_admin_insert ON public.modifier_options;
CREATE POLICY cb_modifier_options_admin_insert ON public.modifier_options
  FOR INSERT TO public
  WITH CHECK (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

DROP POLICY IF EXISTS cb_modifier_options_admin_update ON public.modifier_options;
CREATE POLICY cb_modifier_options_admin_update ON public.modifier_options
  FOR UPDATE TO public
  USING (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']))
  WITH CHECK (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

DROP POLICY IF EXISTS cb_modifier_options_admin_delete ON public.modifier_options;
CREATE POLICY cb_modifier_options_admin_delete ON public.modifier_options
  FOR DELETE TO public
  USING (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

-- plato_modifier_groups policies
DROP POLICY IF EXISTS cb_plato_modifier_groups_tenant_select ON public.plato_modifier_groups;
CREATE POLICY cb_plato_modifier_groups_tenant_select ON public.plato_modifier_groups
  FOR SELECT TO public
  USING (
    public.cyberbistro_has_tenant_role(
      tenant_id,
      ARRAY['admin', 'cajera', 'cajero', 'ventas', 'vender', 'vendedor', 'mesero', 'mesera', 'cocina', 'cocinero', 'contabilidad']
    )
  );

DROP POLICY IF EXISTS cb_plato_modifier_groups_admin_insert ON public.plato_modifier_groups;
CREATE POLICY cb_plato_modifier_groups_admin_insert ON public.plato_modifier_groups
  FOR INSERT TO public
  WITH CHECK (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

DROP POLICY IF EXISTS cb_plato_modifier_groups_admin_update ON public.plato_modifier_groups;
CREATE POLICY cb_plato_modifier_groups_admin_update ON public.plato_modifier_groups
  FOR UPDATE TO public
  USING (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']))
  WITH CHECK (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

DROP POLICY IF EXISTS cb_plato_modifier_groups_admin_delete ON public.plato_modifier_groups;
CREATE POLICY cb_plato_modifier_groups_admin_delete ON public.plato_modifier_groups
  FOR DELETE TO public
  USING (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin']));

-- Restrictive branch policy for dish-linked table when branch grants are installed
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'cloudix_can_access_plato_branch') THEN
    DROP POLICY IF EXISTS cloudix_branch_grant_required ON public.plato_modifier_groups;
    CREATE POLICY cloudix_branch_grant_required ON public.plato_modifier_groups
      AS RESTRICTIVE FOR ALL TO authenticated
      USING (public.cloudix_can_access_plato_branch(tenant_id, plato_id))
      WITH CHECK (public.cloudix_can_access_plato_branch(tenant_id, plato_id));
  END IF;
END $$;

-- modifier_option_recetas policies (mirrors recetas read/write access)
DROP POLICY IF EXISTS cb_modifier_option_recetas_tenant_select ON public.modifier_option_recetas;
CREATE POLICY cb_modifier_option_recetas_tenant_select ON public.modifier_option_recetas
  FOR SELECT TO public
  USING (
    public.cyberbistro_has_tenant_role(
      tenant_id,
      ARRAY['admin', 'cajera', 'cajero', 'ventas', 'vender', 'vendedor', 'mesero', 'mesera', 'cocina', 'cocinero', 'contabilidad']
    )
  );

DROP POLICY IF EXISTS cb_modifier_option_recetas_admin_insert ON public.modifier_option_recetas;
CREATE POLICY cb_modifier_option_recetas_admin_insert ON public.modifier_option_recetas
  FOR INSERT TO public
  WITH CHECK (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin', 'contabilidad']));

DROP POLICY IF EXISTS cb_modifier_option_recetas_admin_update ON public.modifier_option_recetas;
CREATE POLICY cb_modifier_option_recetas_admin_update ON public.modifier_option_recetas
  FOR UPDATE TO public
  USING (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin', 'contabilidad']))
  WITH CHECK (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin', 'contabilidad']));

DROP POLICY IF EXISTS cb_modifier_option_recetas_admin_delete ON public.modifier_option_recetas;
CREATE POLICY cb_modifier_option_recetas_admin_delete ON public.modifier_option_recetas
  FOR DELETE TO public
  USING (public.cyberbistro_has_tenant_role(tenant_id, ARRAY['admin', 'contabilidad']));

NOTIFY pgrst, 'reload schema';
