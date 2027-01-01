import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { WebDish } from "../lib/webDishes";
import { PlatosWebTab } from "./PlatosWebTab";

const dish = (id: number, name: string): WebDish => ({
  plato: { id, nombre: name, precio: 100, categoria: "Comidas", disponible: true } as WebDish["plato"],
  item: { id: `i-${id}`, tenant_id: "t", plato_id: id, visible: true, precio: 125 },
  name,
  price: 125,
  imageUrl: "",
});

const local = { id: 9, nombre: "Sancocho", precio: 300, categoria: "Comidas", disponible: true } as WebDish["plato"];

const render = (
  hasCalendar: boolean,
  dishes = [dish(1, "Costillas"), dish(2, "Picaña")],
  missingDishes = [local],
  ownMenu = true
) =>
  renderToStaticMarkup(
    <PlatosWebTab
      ownMenu={ownMenu}
      onOpenDelivery={vi.fn()}
      dishes={dishes}
      missingDishes={missingDishes}
      copying={false}
      onCopyDishes={vi.fn()}
      onRemoveDish={vi.fn()}
      onSavePrice={vi.fn()}
      formatMoney={(value) => `RD$ ${value}`}
      hasCalendar={hasCalendar}
      uploadingImage={false}
      onImageUpload={vi.fn()}
      onSaveCustomFields={vi.fn()}
      onOpenLocalMenu={vi.fn()}
    />
  );

describe("PlatosWebTab own menu", () => {
  it("offers to copy the local menu when the digital menu is empty", () => {
    const html = render(false, []);
    expect(html).toContain("Tu menú de envío está vacío");
    expect(html).toContain("Copiar el menú local (1)");
  });

  it("shows an editable digital price next to the local one", () => {
    const html = render(false);
    expect(html).toContain('aria-label="Precio de Costillas con envío"');
    expect(html).toContain('value="125"');
    expect(html).toContain("Local RD$ 100");
    expect(html).toContain("Agregar platos (1)");
  });

  it("has no prices to edit when there is only one menu", () => {
    const html = render(false, undefined, undefined, false);
    expect(html).not.toContain("con envío\"");
    expect(html).not.toContain("Agregar platos");
    expect(html).toContain("RD$ 100");
    // The active switch of the local menu is the only one.
    expect(html).not.toContain('role="switch"');
    expect(html).not.toContain("Agotar");
  });
});
