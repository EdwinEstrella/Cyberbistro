import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DishEditor } from "./DishEditor";
import type { CatalogPlato } from "../lib/dishCatalogOps";
import type { ModifierGroup } from "../lib/modifiers";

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

function renderEditor(
  canUseDigitalMenu: boolean,
  opts?: { dishGroups?: ModifierGroup[]; disponible?: boolean }
) {
  const disponible = opts?.disponible ?? sampleDish.disponible;
  return renderToStaticMarkup(
    <DishEditor
      mode="edit"
      selected={{ ...sampleDish, disponible }}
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
    const html = renderEditor(false, { dishGroups: sampleGroups, disponible: false });

    expect(html).toContain("Inactivo");
    expect(html).toContain("El cliente paga");
    expect(html).toContain("RD$ 350.00 – RD$ 465.00");
  });
});
