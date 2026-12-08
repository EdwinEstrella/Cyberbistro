-- Migration: 20261208120000_tenant_pos_modifier_picker.sql
-- Description: Add pos_modifier_picker_enabled column to public.tenants
--
-- Per-business setting. When true, tapping a dish with modifier groups at the
-- point of sale (cash register and waiter app) opens the modifier picker.
-- When false, the dish is added directly at its normal price and the digital
-- menu keeps showing the options. Default is TRUE so existing businesses are
-- unchanged.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS pos_modifier_picker_enabled boolean NOT NULL DEFAULT true;

COMMENT ON COLUMN public.tenants.pos_modifier_picker_enabled IS
  'Per-business setting: when true, tapping a dish with options at the point of sale opens the modifier picker. When false, the POS and waiter app add the dish directly and the digital menu keeps showing the options.';

NOTIFY pgrst, 'reload schema';
