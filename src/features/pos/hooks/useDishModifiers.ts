import { useCallback, useEffect, useMemo, useState } from "react";
import { canUseFeature } from "../../../shared/lib/planFeatures";
import type { ModifierGroup } from "../../menu/lib/modifiers";
import { buildDishModifierGroups, loadModifierCatalog } from "../../menu/lib/modifiersRepo";
import type { ModifierCatalog } from "../../menu/lib/modifierTypes";

const EMPTY_CATALOG: ModifierCatalog = {
  groups: [],
  options: [],
  platoGroups: [],
  optionRecipes: [],
};

export interface UseDishModifiersResult {
  enabled: boolean;
  loading: boolean;
  groupsForDish: (platoId: number) => ModifierGroup[];
}

export interface UseDishModifiersOptions {
  /**
   * Tenant switch `pos_modifier_picker_enabled`. When explicitly `false`, the
   * point of sale treats every dish as having no modifier groups. A missing
   * value means enabled (current behavior).
   */
  pickerEnabled?: boolean;
}

/**
 * Pure helper to resolve modifier groups for a dish given feature gating and catalog.
 */
export function resolveDishModifierGroups(
  platoId: number,
  catalog: ModifierCatalog | null,
  enabled: boolean,
  pickerEnabled?: boolean,
): ModifierGroup[] {
  if (!enabled || pickerEnabled === false || !catalog) return [];
  return buildDishModifierGroups(platoId, catalog);
}

/**
 * Loads the tenant's modifier catalog once per tenant when `menu_modifiers` is
 * enabled on the tenant's plan and the POS picker switch is on. When disabled,
 * returns `[]` for every dish.
 */
export function useDishModifiers(
  tenantId: string | null | undefined,
  plan: string | null | undefined,
  options?: UseDishModifiersOptions,
): UseDishModifiersResult {
  const enabled = canUseFeature(plan, "menu_modifiers") && options?.pickerEnabled !== false;
  const [catalog, setCatalog] = useState<ModifierCatalog | null>(null);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!enabled || !tenantId) {
      setCatalog(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const next = await loadModifierCatalog(tenantId);
      setCatalog(next);
    } catch (error) {
      console.warn("[useDishModifiers] Error cargando modificadores:", error);
      setCatalog(EMPTY_CATALOG);
    } finally {
      setLoading(false);
    }
  }, [enabled, tenantId]);

  useEffect(() => {
    if (!enabled || !tenantId) {
      setCatalog(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    loadModifierCatalog(tenantId)
      .then((next) => {
        if (!cancelled) {
          setCatalog(next);
        }
      })
      .catch((error) => {
        console.warn("[useDishModifiers] Error cargando modificadores:", error);
        if (!cancelled) {
          setCatalog(EMPTY_CATALOG);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, tenantId]);

  useEffect(() => {
    if (!enabled || !tenantId || typeof window === "undefined") return;
    return window.electronAPI?.onLocalDataUpdated?.((payload) => {
      if (!payload?.tenantId || payload.tenantId === tenantId) {
        void reload();
      }
    });
  }, [enabled, tenantId, reload]);

  const groupsByPlato = useMemo(() => {
    const cache = new Map<number, ModifierGroup[]>();
    if (!enabled || !catalog) return cache;

    const platoIds = new Set(catalog.platoGroups.map((link) => Number(link.plato_id)));
    for (const platoId of platoIds) {
      if (!Number.isFinite(platoId)) continue;
      cache.set(platoId, buildDishModifierGroups(platoId, catalog));
    }
    return cache;
  }, [enabled, catalog]);

  const groupsForDish = useCallback(
    (platoId: number): ModifierGroup[] => {
      if (!enabled) return [];
      return groupsByPlato.get(platoId) ?? [];
    },
    [enabled, groupsByPlato],
  );

  return {
    enabled,
    loading,
    groupsForDish,
  };
}
