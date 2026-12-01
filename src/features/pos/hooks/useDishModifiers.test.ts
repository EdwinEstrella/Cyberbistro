import { describe, expect, it } from "vitest";
import { canUseFeature } from "../../../shared/lib/planFeatures";
import type { ModifierCatalog } from "../../menu/lib/modifierTypes";
import { resolveDishModifierGroups } from "./useDishModifiers";

const sampleCatalog: ModifierCatalog = {
  groups: [
    {
      id: "grp-1",
      tenant_id: "t1",
      nombre: "Elige tu carne",
      obligatorio: true,
      min_select: 1,
      max_select: 1,
      sort_order: 0,
      activo: true,
    },
  ],
  options: [
    {
      id: "opt-1",
      tenant_id: "t1",
      group_id: "grp-1",
      nombre: "Pollo",
      precio_extra: 0,
      max_cantidad: 1,
      disponible: true,
      sort_order: 0,
    },
  ],
  platoGroups: [
    {
      id: "lnk-1",
      tenant_id: "t1",
      plato_id: 42,
      group_id: "grp-1",
      sort_order: 0,
    },
  ],
  optionRecipes: [],
};

describe("useDishModifiers / resolveDishModifierGroups", () => {
  it("gates modifier groups behind menu_modifiers plan feature", () => {
    expect(canUseFeature("basico", "menu_modifiers")).toBe(false);
    expect(canUseFeature("profesional", "menu_modifiers")).toBe(true);
    expect(canUseFeature("empresarial", "menu_modifiers")).toBe(true);
    expect(canUseFeature("corporativo", "menu_modifiers")).toBe(true);
  });

  it("returns [] when feature is disabled even if catalog has groups for the dish", () => {
    const groups = resolveDishModifierGroups(42, sampleCatalog, false);
    expect(groups).toEqual([]);
  });

  it("returns linked groups for the dish when feature is enabled", () => {
    const groups = resolveDishModifierGroups(42, sampleCatalog, true);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      id: "grp-1",
      name: "Elige tu carne",
      required: true,
    });
    expect(resolveDishModifierGroups(999, sampleCatalog, true)).toEqual([]);
  });
});
