import type { DigitalMenuItem, Plato } from "../../digital-menu/hooks/usePublicMenuDishes";

export interface WebDish {
  plato: Plato;
  item: DigitalMenuItem;
  name: string;
  /** What customers pay online. The local price is `plato.precio`. */
  price: number;
  imageUrl: string;
  visible: boolean;
  soldOutToday: boolean;
}

const byCategoryAndName = (
  a: { categoria?: string; name: string },
  b: { categoria?: string; name: string }
) => (a.categoria ?? "").localeCompare(b.categoria ?? "") || a.name.localeCompare(b.name);

/** The dishes added to the digital menu, with their own name, photo and price. */
export function buildWebDishes(
  platos: readonly Plato[],
  menuItems: readonly DigitalMenuItem[],
  soldOutTodayIds: ReadonlySet<number>
): WebDish[] {
  const itemByPlato = new Map(menuItems.map((item) => [item.plato_id, item]));
  return platos
    .flatMap((plato) => {
      const item = itemByPlato.get(plato.id);
      if (!item) return [];
      return [
        {
          plato,
          item,
          name: item.display_name || plato.nombre,
          price: Number(item.precio ?? plato.precio),
          imageUrl: item.image_url ?? "",
          visible: item.visible,
          soldOutToday: soldOutTodayIds.has(plato.id),
        },
      ];
    })
    .sort((a, b) =>
      byCategoryAndName(
        { categoria: a.plato.categoria, name: a.name },
        { categoria: b.plato.categoria, name: b.name }
      )
    );
}

/** Local dishes that are not in the digital menu yet. */
export function dishesNotInDigitalMenu(
  platos: readonly Plato[],
  menuItems: readonly DigitalMenuItem[]
): Plato[] {
  const known = new Set(menuItems.map((item) => item.plato_id));
  return platos
    .filter((plato) => !known.has(plato.id))
    .sort((a, b) =>
      byCategoryAndName(
        { categoria: a.categoria, name: a.nombre },
        { categoria: b.categoria, name: b.nombre }
      )
    );
}

/** Reads a typed price ("1,250.50"). Returns null when it is not a valid amount. */
export function parsePriceInput(text: string): number | null {
  const clean = text.replace(/,/g, "").trim();
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  return Number(clean);
}

export type WebDishFilter = "all" | "no_photo" | "hidden";

export function filterWebDishes(
  dishes: readonly WebDish[],
  search: string,
  filter: WebDishFilter
): WebDish[] {
  const term = search.trim().toLowerCase();
  return dishes.filter((dish) => {
    if (filter === "no_photo" && dish.imageUrl) return false;
    if (filter === "hidden" && dish.visible) return false;
    if (!term) return true;
    return [dish.name, dish.plato.nombre, dish.plato.categoria ?? ""].some((text) =>
      text.toLowerCase().includes(term)
    );
  });
}
