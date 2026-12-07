import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DishOptionsPanel } from "./DishOptionsPanel";

const dish = { id: 7, nombre: "Burger", precio: 550 } as never;
const emptyCatalog = { groups: [], options: [], platoGroups: [], optionRecipes: [] } as never;

function render(errorMessage?: string): string {
  return renderToStaticMarkup(
    <DishOptionsPanel
      mode="edit"
      selected={dish}
      canUseModifiers
      modifierCatalog={emptyCatalog}
      errorMessage={errorMessage}
    />
  );
}

describe("DishOptionsPanel", () => {
  // Linking, unlinking and reordering failures used to surface only on the workspace Opciones
  // tab, so on the dish editor a failed click did nothing visible.
  it("shows a failed group action right where the user clicked", () => {
    const html = render("No se pudo vincular el grupo al plato.");
    expect(html).toMatch(/<[^>]*role="alert"[^>]*>[^<]*No se pudo vincular el grupo al plato\./);
  });

  it("shows no alert when there is no error", () => {
    expect(render("")).not.toContain('role="alert"');
    expect(render(undefined)).not.toContain('role="alert"');
  });
});
