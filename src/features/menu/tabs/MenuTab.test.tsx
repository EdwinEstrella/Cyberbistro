import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { TooltipProvider } from "../../../shared/ui/tooltip";
import type { ModifierCatalog } from "../lib/modifierTypes";
import { MenuTab } from "./MenuTab";

const sampleCatalogWithModifiers: ModifierCatalog = {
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
  ],
  options: [
    {
      id: "opt-1",
      tenant_id: "t1",
      group_id: "grp-1",
      nombre: "Pollo",
      precio_extra: 0,
      max_cantidad: 1,
      disponible: true,
      sort_order: 0,
    },
    {
      id: "opt-2",
      tenant_id: "t1",
      group_id: "grp-1",
      nombre: "Res",
      precio_extra: 75,
      max_cantidad: 1,
      disponible: true,
      sort_order: 1,
    },
  ],
  platoGroups: [
    { id: "lnk-1", tenant_id: "t1", plato_id: 1, group_id: "grp-1", sort_order: 0 },
  ],
  optionRecipes: [],
};

describe("MenuTab plan gate", () => {
  it("hides modifier group badges and price ranges on basico plan even if catalog data exists", () => {
    const plato = {
      id: 1,
      nombre: "Mofongo Clásico",
      precio: 350,
      categoria: "Mofongos",
      disponible: true,
      va_a_cocina: true,
      is_extra: false,
    };

    const html = renderToStaticMarkup(
      <TooltipProvider>
        <MenuTab
          catalog={{
            platos: [plato],
            menuCategories: [
              { id: "c1", tenant_id: "t1", nombre: "Mofongos", color: "#eab308", sort_order: 0 },
            ],
            loading: false,
            saving: false,
            error: "",
            setError: vi.fn(),
            categoryError: "",
            setCategoryError: vi.fn(),
            selectedId: 1,
            selected: plato,
            mode: "edit",
            form: {
              nombre: plato.nombre,
              precio: String(plato.precio),
              categoria: plato.categoria,
              disponible: true,
              va_a_cocina: true,
              is_extra: false,
            },
            setForm: vi.fn(),
            activeFilter: "Todos",
            setActiveFilter: vi.fn(),
            searchQuery: "",
            setSearchQuery: vi.fn(),
            categories: ["Todos", "Mofongos"],
            categoryOptions: ["Mofongos"],
            categorySuggestions: [],
            filteredPlatos: [plato],
            getCatColor: () => "#eab308",
            categoryDraft: "",
            setCategoryDraft: vi.fn(),
            categoryColorDraft: "#ff906d",
            setCategoryColorDraft: vi.fn(),
            editingCategoryId: null,
            openAdd: vi.fn(),
            openEdit: vi.fn(),
            closeEditor: vi.fn(),
            handleSave: vi.fn(async () => plato),
            handleDelete: vi.fn(async () => true),
            startEditCategory: vi.fn(),
            resetCategoryForm: vi.fn(),
            handleSaveCategory: vi.fn(async () => true),
            handleDeleteCategory: vi.fn(async () => true),
            handleUseCategorySuggestion: vi.fn(),
            reload: vi.fn(async () => {}),
          }}
          formatMoney={(n) => `RD$ ${n.toFixed(2)}`}
          currencySymbol="RD$"
          canUseDigitalMenu={false}
          canUseModifiers={false}
          modifierCatalog={sampleCatalogWithModifiers}
          menuItems={[]}
          uploadingImage={false}
          onImageUpload={vi.fn(async () => null)}
          onSaveDigitalCustomFields={vi.fn(async () => {})}
          onToggleDigitalVisibility={vi.fn(async () => {})}
          assignedMenuId={null}
          onOpenHorariosTab={vi.fn()}
          onNavigateToMenuEditor={vi.fn()}
        />
      </TooltipProvider>
    );

    expect(html).toContain("Sin opciones");
    expect(html).not.toContain("1 grupo");
    expect(html).not.toContain("RD$ 425.00");
  });
});
