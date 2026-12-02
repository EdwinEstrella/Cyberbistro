import { describe, expect, it } from "vitest";
import type { InsumoRow } from "../../inventario/lib/recipesRepo";
import {
  computeOptionRecipeCost,
  computeSwapSortOrders,
  formatGroupRuleSentence,
  formatOptionRecipeSummary,
  getAvailableGroupsForDish,
  getGroupUsage,
  getLinkedGroupEntriesForDish,
  nextSortOrder,
  validateGroupDraft,
} from "./modifierLibraryHelpers";
import type { ModifierCatalog } from "./modifierTypes";

function makeSampleCatalog(): ModifierCatalog {
  return {
    groups: [
      {
        id: "g1",
        tenant_id: "t1",
        nombre: "Elige tu carne",
        obligatorio: true,
        min_select: 1,
        max_select: 1,
        sort_order: 0,
        activo: true,
      },
      {
        id: "g2",
        tenant_id: "t1",
        nombre: "Adicionales",
        obligatorio: false,
        min_select: 0,
        max_select: 5,
        sort_order: 3,
        activo: true,
      },
      {
        id: "g3",
        tenant_id: "t1",
        nombre: "Inactivo",
        obligatorio: false,
        min_select: 0,
        max_select: 1,
        sort_order: 4,
        activo: false,
      },
    ],
    options: [
      {
        id: "o1",
        tenant_id: "t1",
        group_id: "g1",
        nombre: "Pollo guisado",
        precio_extra: 0,
        max_cantidad: 1,
        disponible: true,
        sort_order: 0,
      },
      {
        id: "o2",
        tenant_id: "t1",
        group_id: "g1",
        nombre: "Pollo horneado",
        precio_extra: 75,
        max_cantidad: 1,
        disponible: true,
        sort_order: 2,
      },
    ],
    platoGroups: [
      { id: "l1", tenant_id: "t1", plato_id: 1, group_id: "g1", sort_order: 0 },
      { id: "l2", tenant_id: "t1", plato_id: 2, group_id: "g1", sort_order: 0 },
      { id: "l3", tenant_id: "t1", plato_id: 3, group_id: "g1", sort_order: 0 },
      { id: "l4", tenant_id: "t1", plato_id: 4, group_id: "g1", sort_order: 0 },
      { id: "l5", tenant_id: "t1", plato_id: 1, group_id: "g2", sort_order: 5 },
    ],
    optionRecipes: [
      { id: "r1", tenant_id: "t1", option_id: "o2", insumo_id: "ins-1", cantidad: 0.25, unidad: "unid" },
      { id: "r2", tenant_id: "t1", option_id: "o2", insumo_id: "ins-2", cantidad: 20, unidad: "g" },
    ],
  };
}

describe("modifierLibraryHelpers", () => {
  const sampleCatalog = makeSampleCatalog();

  it("validates group min/max/required/name rules", () => {
    expect(
      validateGroupDraft({ nombre: "  ", obligatorio: false, min_select: 0, max_select: 1 })
    ).toMatchObject({
      valid: false,
      errors: { nombre: expect.any(String) },
    });

    expect(
      validateGroupDraft({ nombre: "Carne", obligatorio: true, min_select: 0, max_select: 1 })
    ).toMatchObject({
      valid: false,
      errors: { min_select: expect.any(String) },
    });

    expect(
      validateGroupDraft({ nombre: "Extras", obligatorio: false, min_select: 0, max_select: 0 })
    ).toMatchObject({
      valid: false,
      errors: { max_select: expect.any(String) },
    });

    expect(
      validateGroupDraft({ nombre: "Extras", obligatorio: false, min_select: 3, max_select: 2 })
    ).toMatchObject({
      valid: false,
      errors: { range: expect.any(String) },
    });

    expect(
      validateGroupDraft({ nombre: "Carne", obligatorio: true, min_select: 1, max_select: 2 }).valid
    ).toBe(true);
  });

  it("formats rule sentence and usage counts with truncation after 3 dishes", () => {
    expect(formatGroupRuleSentence({ obligatorio: true, min_select: 1, max_select: 1 })).toContain(
      "exactamente 1 opción"
    );
    expect(formatGroupRuleSentence({ obligatorio: false, min_select: 0, max_select: 5 })).toContain(
      "hasta 5 opciones"
    );

    const platos = [
      { id: 1, nombre: "Arroz blanco" },
      { id: 2, nombre: "Moro de guandules" },
      { id: 3, nombre: "Locrio" },
      { id: 4, nombre: "Asopao" },
    ];
    const usage = getGroupUsage("g1", sampleCatalog, platos);
    expect(usage.dishCount).toBe(4);
    expect(usage.summary).toBe("Usado en: Arroz blanco, Moro de guandules, Locrio y 1 más.");

    expect(getGroupUsage("g-unused", sampleCatalog, platos)).toEqual({
      dishCount: 0,
      dishNames: [],
      summary: "No está asignado a ningún plato todavía.",
    });
  });

  it("computes recipe cost and summary from insumos", () => {
    const insumosMap = new Map<string, InsumoRow>([
      [
        "ins-1",
        {
          id: "ins-1",
          tenant_id: "t1",
          sucursal_id: "s1",
          nombre: "Pollo entero",
          categoria: "Carnes",
          unidad_base: "unid",
          stock_actual: 42,
          stock_minimo: 10,
          costo_promedio: 260,
          activo: true,
          contenido_por_unidad_compra: null,
          costo_unidad_compra: null,
          unidad_compra: null,
          mostrar_en_fracciones: false,
        },
      ],
      [
        "ins-2",
        {
          id: "ins-2",
          tenant_id: "t1",
          sucursal_id: "s1",
          nombre: "Adobo",
          categoria: "Condimentos",
          unidad_base: "g",
          stock_actual: 500,
          stock_minimo: 100,
          costo_promedio: 1,
          activo: true,
          contenido_por_unidad_compra: null,
          costo_unidad_compra: null,
          unidad_compra: null,
          mostrar_en_fracciones: false,
        },
      ],
    ]);

    expect(computeOptionRecipeCost([], insumosMap)).toBeNull();
    expect(computeOptionRecipeCost(sampleCatalog.optionRecipes, insumosMap)).toBe(85);
    expect(formatOptionRecipeSummary(sampleCatalog.optionRecipes, insumosMap)).toBe(
      "Pollo entero 0.25 unid · Adobo 20 g"
    );
  });

  it("computes nextSortOrder, reorder swaps, and dish available/linked groups", () => {
    expect(nextSortOrder([])).toBe(0);
    expect(nextSortOrder(sampleCatalog.groups)).toBe(5);

    expect(computeSwapSortOrders(sampleCatalog.options, "o1", "up")).toBeNull();
    expect(computeSwapSortOrders(sampleCatalog.options, "o1", "down")).toEqual([
      { item: sampleCatalog.options[0], sortOrder: 2 },
      { item: sampleCatalog.options[1], sortOrder: 0 },
    ]);

    // Dish 1 already has g1 and g2; g3 is inactive -> available is []
    expect(getAvailableGroupsForDish(1, sampleCatalog)).toEqual([]);
    // Dish 2 only has g1 -> g2 is available
    expect(getAvailableGroupsForDish(2, sampleCatalog).map((g) => g.id)).toEqual(["g2"]);
    expect(getLinkedGroupEntriesForDish(1, sampleCatalog).map((e) => e.group.id)).toEqual([
      "g1",
      "g2",
    ]);
  });
});
