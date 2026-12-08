import React from "react";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { canUseFeature } from "../../../shared/lib/planFeatures";
import type { ModifierCatalog } from "../../menu/lib/modifierTypes";
import { resolveDishTapAction } from "../lib/cartLines";
import { loadModifierCatalog } from "../../menu/lib/modifiersRepo";
import { resolveDishModifierGroups, useDishModifiers } from "./useDishModifiers";

vi.mock("../../menu/lib/modifiersRepo", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../menu/lib/modifiersRepo")>();
  return { ...actual, loadModifierCatalog: vi.fn(actual.loadModifierCatalog) };
});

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

  it("exposes enabled=false, empty groupsForDish, and direct POS add (no picker) on basico plan", () => {
    let observed: { enabled: boolean; loading: boolean; count: number; tapType: string } | null = null;
    function Probe({ plan }: { plan: string }) {
      const { enabled, loading, groupsForDish } = useDishModifiers("tenant-1", plan);
      const groups = groupsForDish(42);
      const action = resolveDishTapAction(
        { id: 42, nombre: "Mofongo", precio: 350, categoria: "Platos", va_a_cocina: true },
        groups,
      );
      observed = { enabled, loading, count: groups.length, tapType: action.type };
      return React.createElement("span", { "data-enabled": String(enabled) });
    }

    renderToStaticMarkup(React.createElement(Probe, { plan: "basico" }));
    expect(observed).toEqual({
      enabled: false,
      loading: false,
      count: 0,
      tapType: "add_direct",
    });
  });

  it("returns no groups for the dish when pickerEnabled is false even though the catalog links groups", () => {
    expect(resolveDishModifierGroups(42, sampleCatalog, true, false)).toEqual([]);
  });

  it("keeps today's behavior when pickerEnabled is undefined", () => {
    const groups = resolveDishModifierGroups(42, sampleCatalog, true, undefined);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ id: "grp-1", name: "Elige tu carne", required: true });
  });

  it("disables the hook and skips loading the catalog when pickerEnabled is false", () => {
    const loadSpy = vi.mocked(loadModifierCatalog);
    loadSpy.mockClear();

    let observed: { enabled: boolean; loading: boolean; count: number; tapType: string } | null = null;
    function Probe() {
      const { enabled, loading, groupsForDish } = useDishModifiers("tenant-1", "profesional", { pickerEnabled: false });
      const groups = groupsForDish(42);
      const action = resolveDishTapAction(
        { id: 42, nombre: "Mofongo", precio: 350, categoria: "Platos", va_a_cocina: true },
        groups,
      );
      observed = { enabled, loading, count: groups.length, tapType: action.type };
      return React.createElement("span", { "data-enabled": String(enabled) });
    }

    renderToStaticMarkup(React.createElement(Probe));
    expect(observed).toEqual({
      enabled: false,
      loading: false,
      count: 0,
      tapType: "add_direct",
    });
    expect(loadSpy).not.toHaveBeenCalled();
  });

  it("keeps the hook enabled when pickerEnabled is undefined", () => {
    let observed: { enabled: boolean } | null = null;
    function Probe() {
      const { enabled } = useDishModifiers("tenant-1", "profesional", { pickerEnabled: undefined });
      observed = { enabled };
      return React.createElement("span", { "data-enabled": String(enabled) });
    }

    renderToStaticMarkup(React.createElement(Probe));
    expect(observed).toEqual({ enabled: true });
  });
});
