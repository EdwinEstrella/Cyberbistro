import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ModifierGroupEditor } from "./ModifierGroupEditor";

function renderEditor(): string {
  const group = {
    id: "g1",
    tenant_id: "t1",
    nombre: "Elige tu carne",
    obligatorio: true,
    min_select: 1,
    max_select: 1,
    sort_order: 0,
    activo: true,
  };
  const options = [
    { id: "o1", tenant_id: "t1", group_id: "g1", nombre: "Pollo", precio_extra: 0, max_cantidad: 1, disponible: true, sort_order: 0 },
  ];
  return renderToStaticMarkup(
    <ModifierGroupEditor
      group={group}
      options={options}
      catalog={{ groups: [], options: [], platoGroups: [] } as never}
      platos={[]}
      optionRecipesByOptionId={new Map() as never}
      insumosMap={new Map() as never}
      selectedOptionId="o1"
      currencySymbol="RD$"
      formatMoney={(n: number) => `RD$ ${n.toFixed(2)}`}
      onSelectOption={vi.fn()}
      onSaveGroup={vi.fn(async () => true) as never}
      onRequestDeleteGroup={vi.fn()}
      onAddOption={vi.fn()}
      onUpdateOption={vi.fn(async () => true) as never}
      onReorderOption={vi.fn()}
      onRequestDeleteOption={vi.fn()}
    />
  );
}

function inputTag(html: string, ariaLabel: string): string {
  const match = html.match(new RegExp(`<input[^>]*aria-label="${ariaLabel}"[^>]*>`));
  expect(match, `input "${ariaLabel}" not rendered`).not.toBeNull();
  return match![0];
}

describe("ModifierGroupEditor option row", () => {
  // The editor sits between the group list and the recipe panel, so at common laptop widths
  // (1280px) the options table is squeezed. A `w-full` input then contributes nothing to the
  // table's minimum width and collapsed to 0px, hiding the extra price entirely (seen on CI).
  it("keeps the extra price input from collapsing when the table is squeezed", () => {
    expect(inputTag(renderEditor(), "Precio extra de Pollo")).toMatch(/\bmin-w-\[\d+px\]/);
  });

  it("keeps the option name input from collapsing when the table is squeezed", () => {
    expect(inputTag(renderEditor(), "Nombre de opción Pollo")).toMatch(/\bmin-w-\[\d+px\]/);
  });
});
