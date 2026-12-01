import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { DigitalMenuItem } from "../../digital-menu/hooks/usePublicMenuDishes";
import type { CatalogPlato } from "../lib/dishCatalogOps";
import { buildDishModifierGroups } from "../lib/modifiersRepo";
import type { ModifierCatalog } from "../lib/modifierTypes";
import { filterCatalogDishes } from "../tabs/MenuTab";
import { DishList, formatDishGroupsSubtitle } from "./DishList";

const sampleCatalog: ModifierCatalog = {
  groups: [
    {
      id: "grp-1",
      tenant_id: "t1",
      nombre: "Carne",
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
      max_select: 3,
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
      group_id: "grp-2",
      nombre: "Aguacate",
      precio_extra: 40,
      max_cantidad: 1,
      disponible: true,
      sort_order: 0,
    },
  ],
  platoGroups: [
    { id: "link-1", tenant_id: "t1", plato_id: 1, group_id: "grp-1", sort_order: 0 },
    { id: "link-2", tenant_id: "t1", plato_id: 1, group_id: "grp-2", sort_order: 1 },
  ],
  optionRecipes: [],
};

const samplePlatos: CatalogPlato[] = [
  {
    id: 1,
    nombre: "Arroz blanco",
    precio: 150,
    categoria: "Almuerzos",
    disponible: true,
    va_a_cocina: true,
  },
  {
    id: 2,
    nombre: "Sancocho",
    precio: 250,
    categoria: "Almuerzos",
    disponible: true,
    va_a_cocina: true,
  },
  {
    id: 3,
    nombre: "Jugo natural",
    precio: 90,
    categoria: "Bebidas",
    disponible: false,
    va_a_cocina: false,
  },
];

describe("DishList & dish filtering", () => {
  it("formats group count and required group count subtitle", () => {
    const groupsForDish1 = buildDishModifierGroups(1, sampleCatalog);
    expect(formatDishGroupsSubtitle(groupsForDish1)).toBe("2 grupos · 1 obligatorio");
    expect(
      formatDishGroupsSubtitle([
        groupsForDish1[0],
        { ...groupsForDish1[1], required: true },
      ])
    ).toBe("2 grupos · 2 obligatorios");
    expect(formatDishGroupsSubtitle([groupsForDish1[1]])).toBe("1 grupo");
    expect(formatDishGroupsSubtitle([])).toBe("Sin opciones");
  });

  it("filters dishes with modifier groups when 'Con opciones' is active and matches option names in search", () => {
    const dishGroupsMap = new Map(
      samplePlatos.map((p) => [p.id, buildDishModifierGroups(p.id, sampleCatalog)])
    );
    const soldOutTodayIds = new Set<number>([2]);

    const withOptions = filterCatalogDishes({
      platos: samplePlatos,
      activeCategory: "Todos",
      searchQuery: "",
      statusFilter: "with_options",
      dishGroupsMap,
      soldOutTodayIds,
    });
    expect(withOptions.map((p) => p.id)).toEqual([1]);

    const soldOut = filterCatalogDishes({
      platos: samplePlatos,
      activeCategory: "Todos",
      searchQuery: "",
      statusFilter: "sold_out",
      dishGroupsMap,
      soldOutTodayIds,
    });
    expect(soldOut.map((p) => p.id)).toEqual([2, 3]);

    const byOptionSearch = filterCatalogDishes({
      platos: samplePlatos,
      activeCategory: "Todos",
      searchQuery: "Pollo horneado",
      statusFilter: "all",
      dishGroupsMap,
      soldOutTodayIds,
    });
    expect(byOptionSearch.map((p) => p.id)).toEqual([1]);
  });

  it("renders dish cards with thumbnail/placeholder, group count subtitle, price, and availability status", () => {
    const dishGroupsMap = new Map(
      samplePlatos.map((p) => [p.id, buildDishModifierGroups(p.id, sampleCatalog)])
    );
    const menuItemByPlatoId = new Map<number, DigitalMenuItem>([
      [
        1,
        {
          id: "mi-1",
          tenant_id: "t1",
          plato_id: 1,
          visible: true,
          image_url: "https://cdn.example.com/arroz.jpg",
        },
      ],
    ]);
    const soldOutTodayIds = new Set<number>([2]);

    const html = renderToStaticMarkup(
      <DishList
        activeFilter="Almuerzos"
        searchQuery=""
        statusFilter="with_options"
        onStatusFilterChange={vi.fn()}
        platos={samplePlatos}
        selectedId={1}
        mode="edit"
        dishGroupsMap={dishGroupsMap}
        menuItemByPlatoId={menuItemByPlatoId}
        soldOutTodayIds={soldOutTodayIds}
        formatMoney={(n) => `RD$ ${n.toFixed(0)}`}
        onSelectDish={vi.fn()}
        onAddDish={vi.fn()}
      />
    );

    expect(html).toContain("Almuerzos");
    expect(html).toContain("· 3 platos");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain("2 grupos · 1 obligatorio");
    expect(html).toContain("Sin opciones");
    expect(html).toContain("https://cdn.example.com/arroz.jpg");
    expect(html).not.toContain("FOTO");
    expect(html).toContain("RD$ 150");
    expect(html).toContain("● Activo");
    expect(html).toContain("○ Agotado hoy");
    expect(html).toContain("○ No disponible");
    expect(html).toContain("border-primary");
    expect(html).toContain("opacity-60");
  });
});
