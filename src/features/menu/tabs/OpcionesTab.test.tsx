import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { InsumoRow } from "../../inventario/lib/recipesRepo";
import type { ModifierLibraryController } from "../hooks/useModifierLibrary";
import type { CatalogPlato } from "../lib/dishCatalogOps";
import type { ModifierCatalog } from "../lib/modifierTypes";
import { OpcionesTab } from "./OpcionesTab";

const fixtureInsumos: InsumoRow[] = [
  {
    id: "ins-pollo",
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
  {
    id: "ins-adobo",
    tenant_id: "t1",
    sucursal_id: "s1",
    nombre: "Adobo de la casa",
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
];

const fixtureCatalog: ModifierCatalog = {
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
    {
      id: "grp-2",
      tenant_id: "t1",
      nombre: "Adicionales",
      obligatorio: false,
      min_select: 0,
      max_select: 5,
      sort_order: 1,
      activo: true,
    },
  ],
  options: [
    {
      id: "opt-1",
      tenant_id: "t1",
      group_id: "grp-1",
      nombre: "Pollo horneado",
      precio_extra: 75,
      max_cantidad: 1,
      disponible: true,
      sort_order: 0,
    },
    {
      id: "opt-2",
      tenant_id: "t1",
      group_id: "grp-1",
      nombre: "Chuleta",
      precio_extra: 60,
      max_cantidad: 1,
      disponible: false,
      sort_order: 1,
    },
  ],
  platoGroups: [
    { id: "lnk-1", tenant_id: "t1", plato_id: 1, group_id: "grp-1", sort_order: 0 },
  ],
  optionRecipes: [
    {
      id: "rec-1",
      tenant_id: "t1",
      option_id: "opt-1",
      insumo_id: "ins-pollo",
      cantidad: 0.25,
      unidad: "unid",
    },
    {
      id: "rec-2",
      tenant_id: "t1",
      option_id: "opt-1",
      insumo_id: "ins-adobo",
      cantidad: 20,
      unidad: "g",
    },
  ],
};

const fixturePlatos: CatalogPlato[] = [
  {
    id: 1,
    nombre: "Arroz blanco",
    precio: 150,
    categoria: "Almuerzos",
    disponible: true,
    va_a_cocina: true,
  },
];

function makeLibraryMock(overrides?: Partial<ModifierLibraryController>): ModifierLibraryController {
  const insumosMap = new Map(fixtureInsumos.map((i) => [i.id, i]));
  const optionRecipesByOptionId = new Map([
    ["opt-1", fixtureCatalog.optionRecipes],
  ]);

  return {
    catalog: fixtureCatalog,
    sortedGroups: fixtureCatalog.groups,
    insumos: fixtureInsumos,
    insumosMap,
    optionRecipesByOptionId,
    loading: false,
    saving: false,
    error: "",
    setError: vi.fn(),
    selectedGroupId: "grp-1",
    setSelectedGroupId: vi.fn(),
    selectedGroup: fixtureCatalog.groups[0],
    selectedGroupOptions: fixtureCatalog.options,
    selectedOptionId: "opt-1",
    setSelectedOptionId: vi.fn(),
    selectedOption: fixtureCatalog.options[0],
    reload: vi.fn(async () => undefined),
    createGroup: vi.fn(async () => "grp-new"),
    updateGroup: vi.fn(async () => true),
    removeGroup: vi.fn(async () => true),
    addOption: vi.fn(async () => "opt-new"),
    updateOption: vi.fn(async () => true),
    reorderOption: vi.fn(async () => true),
    removeOption: vi.fn(async () => true),
    addOptionRecipeLine: vi.fn(async () => true),
    updateOptionRecipeLine: vi.fn(async () => true),
    removeOptionRecipeLine: vi.fn(async () => true),
    linkGroupToDish: vi.fn(async () => true),
    unlinkGroupFromDish: vi.fn(async () => true),
    reorderDishGroup: vi.fn(async () => true),
    ...overrides,
  };
}

describe("OpcionesTab", () => {
  it("renders group library, group editor table, and option recipe panel from fixture catalog", () => {
    const html = renderToStaticMarkup(
      <OpcionesTab
        library={makeLibraryMock()}
        platos={fixturePlatos}
        formatMoney={(n) => `RD$ ${n.toFixed(2)}`}
        currencySymbol="RD$"
      />
    );

    // Subheader & Library
    expect(html).toContain("+ Grupo");
    expect(html).toContain("Elige tu carne");
    expect(html).toContain("Oblig.");
    expect(html).toContain("2 opciones · usado en 1 plato");
    expect(html).toContain("Adicionales");
    expect(html).toContain("Opc.");

    // Center group editor & options table
    expect(html).toContain("Nombre del grupo");
    expect(html).toContain("Obligatorio");
    expect(html).toContain("Opcional");
    expect(html).toContain("Usado en: Arroz blanco.");
    expect(html).toContain("Pollo horneado");
    expect(html).toContain("Pollo entero 0.25 unid · Adobo de la casa 20 g");
    expect(html).toContain("RD$ 85.00");
    expect(html).toContain("Sin receta — no descuenta");
    expect(html).toContain("Agregar opción");

    // Right option recipe panel
    expect(html).toContain("Receta de la opción");
    expect(html).toContain("Se descuenta junto con la receta del plato cada vez que se cobra.");
    expect(html).toContain("Costo de la opción");
    expect(html).toContain("Precio extra");
    expect(html).toContain("RD$ 75.00");
    expect(html).toContain("Stock de Pollo entero");
    expect(html).toContain("42 unid");
  });

  it("renders helpful empty state with examples when library has no groups", () => {
    const html = renderToStaticMarkup(
      <OpcionesTab
        library={makeLibraryMock({
          catalog: { groups: [], options: [], platoGroups: [], optionRecipes: [] },
          sortedGroups: [],
          selectedGroupId: null,
          selectedGroup: null,
          selectedGroupOptions: [],
          selectedOptionId: null,
          selectedOption: null,
        })}
        platos={[]}
      />
    );

    expect(html).toContain("Sin grupos de opciones");
    expect(html).toContain("Elige tu carne");
    expect(html).toContain("Adicionales");
    expect(html).toContain("Crear primer grupo");
  });
});
