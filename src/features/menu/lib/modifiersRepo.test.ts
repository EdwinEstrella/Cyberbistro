import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildDishModifierGroups, deleteModifierGroup, deleteModifierOption, deleteOptionRecipe, linkGroupToPlato, loadModifierCatalog, saveModifierGroup, saveModifierOption, saveOptionRecipe, unlinkGroupFromPlato } from "./modifiersRepo";
import type { ModifierCatalog } from "./modifierTypes";

const mocks = vi.hoisted(() => ({
  enqueueLocalWrite: vi.fn(async () => undefined),
  getDeviceId: vi.fn(async () => "dev-1"),
  supabaseFrom: vi.fn(),
}));

vi.mock("../../../shared/lib/localFirst", () => ({
  enqueueLocalWrite: mocks.enqueueLocalWrite,
  getDeviceId: mocks.getDeviceId,
}));

vi.mock("../../../shared/lib/supabase", () => ({
  supabase: {
    from: mocks.supabaseFrom,
  },
}));

describe("buildDishModifierGroups", () => {
  const baseCatalog: ModifierCatalog = {
    groups: [
      {
        id: "g-active-2",
        tenant_id: "t1",
        nombre: "Extras",
        obligatorio: false,
        min_select: 0,
        max_select: 3,
        sort_order: 10,
        activo: true,
      },
      {
        id: "g-active-1",
        tenant_id: "t1",
        nombre: "Elige tu carne",
        obligatorio: true,
        min_select: 1,
        max_select: 1,
        sort_order: 20,
        activo: true,
      },
      {
        id: "g-inactive",
        tenant_id: "t1",
        nombre: "Oculto",
        obligatorio: false,
        min_select: 0,
        max_select: 1,
        sort_order: 0,
        activo: false,
      },
    ],
    options: [
      { id: "o-b", tenant_id: "t1", group_id: "g-active-1", nombre: "Pollo", precio_extra: 0, max_cantidad: 1, disponible: true, sort_order: 2 },
      { id: "o-a", tenant_id: "t1", group_id: "g-active-1", nombre: "Res", precio_extra: 50, max_cantidad: 1, disponible: false, sort_order: 1 },
      { id: "o-e2", tenant_id: "t1", group_id: "g-active-2", nombre: "Tocineta", precio_extra: 60, max_cantidad: 2, disponible: true, sort_order: 5 },
      { id: "o-e1", tenant_id: "t1", group_id: "g-active-2", nombre: "Queso", precio_extra: 40, max_cantidad: 2, disponible: true, sort_order: 1 },
    ],
    platoGroups: [
      { id: "l-2", tenant_id: "t1", plato_id: 42, group_id: "g-active-2", sort_order: 2 },
      { id: "l-1", tenant_id: "t1", plato_id: 42, group_id: "g-active-1", sort_order: 1 },
      { id: "l-inactive", tenant_id: "t1", plato_id: 42, group_id: "g-inactive", sort_order: 0 },
      { id: "l-other", tenant_id: "t1", plato_id: 99, group_id: "g-active-2", sort_order: 0 },
    ],
    optionRecipes: [],
  };

  it("filters out inactive groups, orders groups by link sort_order, and orders options by sort_order", () => {
    const result = buildDishModifierGroups(42, baseCatalog);
    expect(result.map((g) => g.id)).toEqual(["g-active-1", "g-active-2"]);
    expect(result[0]).toEqual({
      id: "g-active-1",
      name: "Elige tu carne",
      required: true,
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 1,
      options: [
        { id: "o-a", groupId: "g-active-1", name: "Res", extraPrice: 50, maxQuantity: 1, available: false, sortOrder: 1 },
        { id: "o-b", groupId: "g-active-1", name: "Pollo", extraPrice: 0, maxQuantity: 1, available: true, sortOrder: 2 },
      ],
    });
    expect(result[1].options.map((o) => o.id)).toEqual(["o-e1", "o-e2"]);
  });

  it("returns [] when dish has no linked groups", () => {
    expect(buildDishModifierGroups(777, baseCatalog)).toEqual([]);
  });
});

describe("modifiersRepo desktop and web paths", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads from SQLite listCatalog and writes via executeCatalogCommand on desktop", async () => {
    const executeCatalogCommand = vi.fn(async () => ({
      ok: true,
      data: { commitId: "c-1", localStatus: "committed", syncStatus: "pending" },
    }));
    const listCatalog = vi.fn(async () => ({
      ok: true,
      data: {
        platos: [],
        menuCategories: [],
        modifierGroups: [{ id: "g1", tenant_id: "t1", nombre: "Carne", obligatorio: 1, min_select: 1, max_select: 1, sort_order: 0, activo: 1 }],
        modifierOptions: [{ id: "o1", tenant_id: "t1", group_id: "g1", nombre: "Res", precio_extra: 50, max_cantidad: 1, disponible: 1, sort_order: 0 }],
        platoModifierGroups: [{ id: "l1", tenant_id: "t1", plato_id: "42", group_id: "g1", sort_order: 0 }],
        modifierOptionRecipes: [{ id: "r1", tenant_id: "t1", option_id: "o1", insumo_id: "i1", cantidad: 1.5, unidad: "oz" }],
      },
    }));
    vi.stubGlobal("window", { electronAPI: { executeCatalogCommand, listCatalog } });

    const loaded = await loadModifierCatalog("t1");
    expect(loaded.groups[0].obligatorio).toBe(true);
    expect(loaded.groups[0].activo).toBe(true);
    expect(loaded.options[0].disponible).toBe(true);
    expect(loaded.platoGroups[0].plato_id).toBe(42);
    expect(loaded.optionRecipes[0].cantidad).toBe(1.5);

    await saveModifierGroup({ id: "g1", tenantId: "t1", nombre: "Carne", obligatorio: true, min_select: 1, max_select: 1 });
    await deleteModifierGroup("t1", "g1");
    await saveModifierOption({ id: "o1", tenantId: "t1", group_id: "g1", nombre: "Res", precio_extra: 50 });
    await deleteModifierOption("t1", "o1");
    await linkGroupToPlato({ id: "l1", tenantId: "t1", plato_id: 42, group_id: "g1", sort_order: 1 });
    await unlinkGroupFromPlato("t1", "l1");
    await saveOptionRecipe({ id: "r1", tenantId: "t1", option_id: "o1", insumo_id: "i1", cantidad: 2, unidad: "oz" });
    await deleteOptionRecipe("t1", "r1");

    expect(executeCatalogCommand).toHaveBeenCalledTimes(8);
    expect(mocks.enqueueLocalWrite).not.toHaveBeenCalled();
  });

  it("reads from Supabase and writes via enqueueLocalWrite on web", async () => {
    vi.stubGlobal("window", {});
    const tableResponses: Record<string, Array<Record<string, unknown>>> = {
      modifier_groups: [{ id: "g1", tenant_id: "t1", nombre: "Salsas", obligatorio: false, min_select: 0, max_select: 2, sort_order: 0, activo: true }],
      modifier_options: [{ id: "o1", tenant_id: "t1", group_id: "g1", nombre: "BBQ", precio_extra: 0, max_cantidad: 1, disponible: true, sort_order: 0 }],
      plato_modifier_groups: [{ id: "l1", tenant_id: "t1", plato_id: 10, group_id: "g1", sort_order: 0 }],
      modifier_option_recetas: [{ id: "r1", tenant_id: "t1", option_id: "o1", insumo_id: "i1", cantidad: 1, unidad: null }],
    };

    mocks.supabaseFrom.mockImplementation((table: string) => ({
      select: () => ({
        eq: () => {
          const rows = tableResponses[table] ?? [];
          return {
            order: async () => ({ data: rows, error: null }),
            then: (resolve: (val: { data: unknown[]; error: null }) => unknown) => resolve({ data: rows, error: null }),
          };
        },
      }),
    }));

    const loaded = await loadModifierCatalog("t1");
    expect(loaded.groups).toHaveLength(1);
    expect(loaded.options).toHaveLength(1);
    expect(loaded.platoGroups[0].plato_id).toBe(10);
    expect(loaded.optionRecipes).toHaveLength(1);

    await saveModifierGroup({ id: "g1", tenantId: "t1", nombre: "Salsas", obligatorio: false, min_select: 0, max_select: 2 }, true);
    await deleteModifierOption("t1", "o1");

    expect(mocks.enqueueLocalWrite).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", tableName: "modifier_groups", rowId: "g1", op: "insert" }),
    );
    expect(mocks.enqueueLocalWrite).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: "t1", tableName: "modifier_options", rowId: "o1", op: "delete" }),
    );
  });
});
