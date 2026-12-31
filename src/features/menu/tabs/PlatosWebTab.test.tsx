import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { WebDish } from "../lib/webDishes";
import { PlatosWebTab } from "./PlatosWebTab";

const dish = (id: number, name: string, soldOutToday: boolean): WebDish => ({
  plato: { id, nombre: name, precio: 100, categoria: "Comidas", disponible: true } as WebDish["plato"],
  item: null,
  name,
  imageUrl: "",
  visible: true,
  soldOutToday,
});

const render = (hasCalendar: boolean) =>
  renderToStaticMarkup(
    <PlatosWebTab
      dishes={[dish(1, "Costillas", true), dish(2, "Picaña", false)]}
      formatMoney={(value) => `RD$ ${value}`}
      hasCalendar={hasCalendar}
      uploadingImage={false}
      onImageUpload={vi.fn()}
      onSaveCustomFields={vi.fn()}
      onToggleVisibility={vi.fn()}
      onToggleSoldOutToday={vi.fn()}
      onOpenLocalMenu={vi.fn()}
    />
  );

describe("PlatosWebTab sold out today", () => {
  it.each([false, true])("can be changed on every dish (calendar: %s)", (hasCalendar) => {
    const html = render(hasCalendar);
    expect(html).toContain("Volver a ofrecer Costillas hoy");
    expect(html).toContain("Marcar Picaña como agotado hoy");
  });
});
