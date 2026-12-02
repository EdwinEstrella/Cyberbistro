import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { InsumoRow, RecetaRow } from "../../inventario/lib/recipesRepo";
import { DishEditor } from "./DishEditor";
import { DishOptionsPanel } from "./DishOptionsPanel";
import type { CatalogPlato } from "../lib/dishCatalogOps";
import type { ModifierGroup } from "../lib/modifiers";
import type { ModifierCatalog } from "../lib/modifierTypes";

const sampleDish: CatalogPlato = {
  id: 42,
  nombre: "Mofongo Especial",
  precio: 350,
  categoria: "Especiales",
  disponible: true,
  va_a_cocina: true,
  is_extra: false,
};

const sampleGroups: ModifierGroup[] = [
  {
    id: "grp-meat",
    name: "Carne",
    required: true,
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 0,
    options: [
      { id: "o1", groupId: "grp-meat", name: "Pollo", extraPrice: 0, maxQuantity: 1, available: true, sortOrder: 0 },
      { id: "o2", groupId: "grp-meat", name: "Churrasco", extraPrice: 115, maxQuantity: 1, available: true, sortOrder: 1 },
    ],
  },
];

const sampleModifierCatalog: ModifierCatalog = {
  groups: [
    {
      id: "grp-meat",
      tenant_id: "t1",
      nombre: "Carne",
      obligatorio: true,
      min_select: 1,
      max_select: 1,
      sort_order: 0,
      activo: true,
    },
    {
      id: "grp-extras",
      tenant_id: "t1",
      nombre: "Adicionales",
      obligatorio: false,
      min_select: 0,
      max_select: 3,
      sort_order: 1,
      activo: true,
    },
  ],
  options: [
    { id: "o1", tenant_id: "t1", group_id: "grp-meat", nombre: "Pollo", precio_extra: 0, max_cantidad: 1, disponible: true, sort_order: 0 },
    { id: "o2", tenant_id: "t1", group_id: "grp-meat", nombre: "Churrasco", precio_extra: 115, max_cantidad: 1, disponible: false, sort_order: 1 },
    { id: "o3", tenant_id: "t1", group_id: "grp-extras", nombre: "Aguacate", precio_extra: 40, max_cantidad: 1, disponible: true, sort_order: 0 },
  ],
  platoGroups: [
    { id: "lnk-1", tenant_id: "t1", plato_id: 42, group_id: "grp-meat", sort_order: 0 },
  ],
  optionRecipes: [
    { id: "or-1", tenant_id: "t1", option_id: "o1", insumo_id: "ins-1", cantidad: 0.25, unidad: "unid" },
  ],
};

const sampleInsumos: InsumoRow[] = [
  {
    id: "ins-1",
    tenant_id: "t1",
    sucursal_id: "s1",
    nombre: "Pollo entero",
    categoria: "Carnes",
    unidad_base: "unid",
    stock_actual: 20,
    stock_minimo: 5,
    costo_promedio: 200,
    activo: true,
    contenido_por_unidad_compra: null,
    costo_unidad_compra: null,
    unidad_compra: null,
    mostrar_en_fracciones: false,
  },
];

const sampleDishRecipes: RecetaRow[] = [
  { id: "r1", tenant_id: "t1", plato_id: 42, insumo_id: "ins-1", cantidad: 0.5, unidad: "unid" },
];

function renderEditor(
  canUseDigitalMenu: boolean,
  opts?: {
    dishGroups?: ModifierGroup[];
    disponible?: boolean;
    canUseModifiers?: boolean;
    initialInnerTab?: "detalles" | "opciones" | "receta" | "disponibilidad";
    mode?: "add" | "edit";
    selected?: CatalogPlato | null;
  }
) {
  const disponible = opts?.disponible ?? sampleDish.disponible;
  const mode = opts?.mode ?? "edit";
  const selected = opts?.selected !== undefined ? opts.selected : { ...sampleDish, disponible };
  return renderToStaticMarkup(
    <DishEditor
      mode={mode}
      selected={selected}
      form={{
        nombre: sampleDish.nombre,
        precio: String(sampleDish.precio),
        categoria: sampleDish.categoria,
        disponible,
        va_a_cocina: sampleDish.va_a_cocina,
        is_extra: false,
      }}
      onFormChange={vi.fn()}
      categoryOptions={["Especiales"]}
      currencySymbol="RD$"
      formatMoney={(n) => `RD$ ${n.toFixed(2)}`}
      dishGroups={opts?.dishGroups}
      canUseModifiers={opts?.canUseModifiers}
      modifierCatalog={sampleModifierCatalog}
      dishRecipes={sampleDishRecipes}
      insumos={sampleInsumos}
      insumosMap={new Map(sampleInsumos.map((i) => [i.id, i]))}
      initialInnerTab={opts?.initialInnerTab}
      saving={false}
      error=""
      onSave={vi.fn()}
      onRequestDelete={vi.fn()}
      onClose={vi.fn()}
      canUseDigitalMenu={canUseDigitalMenu}
      onSaveDigitalCustomFields={vi.fn()}
    />
  );
}

describe("DishEditor", () => {
  it("renders DishDigitalFields on Detalles tab for selected dish when plan has digital_menu", () => {
    const html = renderEditor(true);

    expect(html).toContain("Mofongo Especial");
    expect(html).toContain("Precio base RD$ 350.00 · Especiales");
    expect(html).toContain("Activo");
    expect(html).toContain("El cliente paga");
    expect(html).toContain("RD$ 350.00");
    expect(html).toContain("Guardar");
    expect(html).toContain("Personalización en menú digital");
    expect(html).toContain("Nombre Público");
    expect(html).toContain("Descripción del Plato");
    expect(html).toContain("Foto del Plato");
  });

  it("hides DishDigitalFields on Detalles tab when plan lacks digital_menu (basico)", () => {
    const html = renderEditor(false);

    expect(html).toContain("Mofongo Especial");
    expect(html).not.toContain("Personalización en menú digital");
    expect(html).not.toContain("Foto del Plato");
  });

  it("shows price range in footer when modifier groups are linked and Inactivo pill when unavailable", () => {
    const html = renderEditor(false, {
      canUseModifiers: true,
      dishGroups: sampleGroups,
      disponible: false,
    });

    expect(html).toContain("Inactivo");
    expect(html).toContain("El cliente paga");
    expect(html).toContain("RD$ 350.00 – RD$ 465.00");
  });

  it("shows locked panel on Dish Opciones tab when plan lacks menu_modifiers (basico)", () => {
    const html = renderEditor(false, {
      canUseModifiers: false,
      initialInnerTab: "opciones",
    });

    expect(html).toContain("Plan Superior Requerido");
    expect(html).toContain("Subir de Plan por WhatsApp");
    expect(html).not.toContain("Usar grupo existente");
  });

  it("renders linked group cards with option chips (struck-through unavailable) on Dish Opciones tab", () => {
    const html = renderEditor(true, {
      canUseModifiers: true,
      dishGroups: sampleGroups,
      initialInnerTab: "opciones",
    });

    expect(html).toContain("Carne");
    expect(html).toContain("Obligatorio · 1");
    expect(html).toContain("Pollo");
    expect(html).toContain("Churrasco");
    expect(html).toContain("line-through");
    expect(html).toContain("Usar grupo existente");
    expect(html).toContain("Crear grupo nuevo");
    expect(html).toContain("Los grupos se editan en");
  });

  it("excludes already-linked groups from the existing group picker", () => {
    const html = renderToStaticMarkup(
      <DishOptionsPanel
        mode="edit"
        selected={sampleDish}
        canUseModifiers={true}
        modifierCatalog={sampleModifierCatalog}
        initialPickerOpen={true}
        onLinkGroup={vi.fn()}
      />
    );

    expect(html).toContain("Grupos disponibles");
    expect(html).toContain("Adicionales");
    // "Carne" appears in the linked card above, so verify the picker section specifically excludes it
    const pickerSection = html.split("Grupos disponibles")[1] ?? "";
    expect(pickerSection).toContain("Adicionales");
    expect(pickerSection).not.toContain("Carne");
  });

  it("tells user to save unsaved dish first on Opciones and Receta tabs", () => {
    const opcionesAddHtml = renderEditor(true, {
      canUseModifiers: true,
      mode: "add",
      selected: null,
      initialInnerTab: "opciones",
    });
    expect(opcionesAddHtml).toContain("Guarda el plato primero");

    const recetaAddHtml = renderEditor(true, {
      canUseModifiers: true,
      mode: "add",
      selected: null,
      initialInnerTab: "receta",
    });
    expect(recetaAddHtml).toContain("Guarda el plato primero");
  });

  it("renders dish recipe lines, cost, and option-recipe deduction notice on Receta tab", () => {
    const html = renderEditor(true, {
      canUseModifiers: true,
      dishGroups: sampleGroups,
      initialInnerTab: "receta",
    });

    expect(html).toContain("Pollo entero");
    expect(html).toContain("Costo receta base");
    expect(html).toContain("RD$ 100.00");
    expect(html).toContain("Además, al vender se descuentan las recetas de las opciones elegidas.");
    expect(html).toContain("Pollo:");
    expect(html).toContain("Pollo entero 0.25 unid");
  });

  it("ignores modifier price range and option-recipe notice on basico (canUseModifiers=false)", () => {
    const html = renderEditor(false, {
      canUseModifiers: false,
      dishGroups: sampleGroups,
      initialInnerTab: "receta",
    });

    expect(html).toContain("RD$ 350.00");
    expect(html).not.toContain("RD$ 465.00");
    expect(html).not.toContain("Además, al vender se descuentan las recetas de las opciones elegidas.");
  });
});
