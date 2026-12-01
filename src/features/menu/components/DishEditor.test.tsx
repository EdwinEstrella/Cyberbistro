import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DishEditor } from "./DishEditor";
import type { CatalogPlato } from "../lib/dishCatalogOps";

const sampleDish: CatalogPlato = {
  id: 42,
  nombre: "Mofongo Especial",
  precio: 350,
  categoria: "Especiales",
  disponible: true,
  va_a_cocina: true,
  is_extra: false,
};

function renderEditor(canUseDigitalMenu: boolean) {
  return renderToStaticMarkup(
    <DishEditor
      mode="edit"
      selected={sampleDish}
      form={{
        nombre: sampleDish.nombre,
        precio: String(sampleDish.precio),
        categoria: sampleDish.categoria,
        disponible: sampleDish.disponible,
        va_a_cocina: sampleDish.va_a_cocina,
        is_extra: false,
      }}
      onFormChange={vi.fn()}
      categoryOptions={["Especiales"]}
      currencySymbol="RD$"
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
});
