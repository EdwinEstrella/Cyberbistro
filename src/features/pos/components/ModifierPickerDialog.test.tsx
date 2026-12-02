import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ModifierGroup, OptionSnapshot } from "../../menu/lib/modifiers";
import { ModifierPickerDialog } from "./ModifierPickerDialog";

const formatMoney = (amount: number) =>
  `RD$ ${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const sampleGroups: ModifierGroup[] = [
  {
    id: "grp-carne",
    name: "Elige tu carne",
    required: true,
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 0,
    options: [
      { id: "opt-pollo-g", groupId: "grp-carne", name: "Pollo guisado", extraPrice: 0, maxQuantity: 1, available: true, sortOrder: 0 },
      { id: "opt-pollo-h", groupId: "grp-carne", name: "Pollo horneado", extraPrice: 75, maxQuantity: 1, available: true, sortOrder: 1 },
    ],
  },
  {
    id: "grp-adic",
    name: "Adicionales",
    required: false,
    minSelect: 0,
    maxSelect: 5,
    sortOrder: 1,
    options: [
      { id: "opt-aguacate", groupId: "grp-adic", name: "Aguacate", extraPrice: 40, maxQuantity: 2, available: true, sortOrder: 0 },
      { id: "opt-maduros", groupId: "grp-adic", name: "Maduros", extraPrice: 50, maxQuantity: 2, available: false, sortOrder: 1 },
    ],
  },
];

describe("ModifierPickerDialog", () => {
  it("returns empty markup when open is false", () => {
    const html = renderToStaticMarkup(
      <ModifierPickerDialog
        open={false}
        platoName="Arroz blanco"
        basePrice={150}
        groups={sampleGroups}
        formatMoney={formatMoney}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(html).toBe("");
  });

  it("renders groups, badges, unavailable Agotado state, and disables Agregar until required groups are satisfied", () => {
    const html = renderToStaticMarkup(
      <ModifierPickerDialog
        open={true}
        platoName="Arroz blanco"
        basePrice={150}
        groups={sampleGroups}
        formatMoney={formatMoney}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(html).toContain("Arroz blanco");
    expect(html).toContain("Precio base RD$ 150.00");
    expect(html).toContain("Elige tu carne");
    expect(html).toContain("Obligatorio · elige 1");
    expect(html).toContain("Adicionales");
    expect(html).toContain("Opcional · hasta 5");
    expect(html).toContain("incluido");
    expect(html).toContain("+75");
    expect(html).toContain("Agotado");
    expect(html).toContain("Nota para cocina");
    expect(html).toContain("Falta elegir: Elige tu carne");
    expect(html).toContain("Agregar a la orden · RD$ 150.00");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Agregar a la orden · RD\$ 150\.00<\/button>/);
  });

  it("shows ✓ Listo badge, live unit/total price, and enables submit when required groups are satisfied in edit mode", () => {
    const initialOptions: OptionSnapshot[] = [
      {
        group_id: "grp-carne",
        group_name: "Elige tu carne",
        option_id: "opt-pollo-h",
        option_name: "Pollo horneado",
        extra_price: 75,
        quantity: 1,
      },
    ];

    const html = renderToStaticMarkup(
      <ModifierPickerDialog
        open={true}
        mode="edit"
        platoName="Arroz blanco"
        basePrice={150}
        groups={sampleGroups}
        initialOptions={initialOptions}
        initialQuantity={2}
        initialNote="sin cebolla"
        formatMoney={formatMoney}
        onClose={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );

    expect(html).toContain("✓ Listo");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("sin cebolla");
    expect(html).not.toContain("Falta elegir:");
    expect(html).toContain("Guardar cambios · RD$ 450.00");
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Guardar cambios/);
  });
});
