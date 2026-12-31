import type { DeliveryPricing } from "../../digital-menu/lib/deliveryPricing";
import type { DigitalMenuItem, Plato } from "../../digital-menu/hooks/usePublicMenuDishes";

export interface WebDish {
  plato: Plato;
  /** Missing until the dish gets a photo, a description or a delivery price. */
  item?: DigitalMenuItem;
  name: string;
  /** What home delivery pays, before any area fee. The local price is `plato.precio`. */
  price: number;
  imageUrl: string;
  visible: boolean;
  soldOutToday: boolean;
}

const byCategoryAndName = (
  a: { categoria?: string; name: string },
  b: { categoria?: string; name: string }
) => (a.categoria ?? "").localeCompare(b.categoria ?? "") || a.name.localeCompare(b.name);

/** With its own delivery menu, only the dishes added to it; otherwise every active local dish. */
export function buildWebDishes(
  platos: readonly Plato[],
  menuItems: readonly DigitalMenuItem[],
  soldOutTodayIds: ReadonlySet<number>,
  pricing: DeliveryPricing
): WebDish[] {
  const ownMenu = pricing === "menu";
  const itemByPlato = new Map(menuItems.map((item) => [item.plato_id, item]));
  return platos
    .flatMap((plato) => {
      const item = itemByPlato.get(plato.id);
      if (ownMenu ? item?.precio == null : !plato.disponible) return [];
      return [
        {
          plato,
          item,
          name: item?.display_name || plato.nombre,
          price: Number((ownMenu ? item?.precio : null) ?? plato.precio),
          imageUrl: item?.image_url ?? "",
          visible: item?.visible ?? true,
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

/** Active local dishes that are not in the delivery menu yet. */
export function dishesNotInDigitalMenu(
  platos: readonly Plato[],
  menuItems: readonly DigitalMenuItem[]
): Plato[] {
  const known = new Set(menuItems.filter((item) => item.precio != null).map((item) => item.plato_id));
  return platos
    .filter((plato) => plato.disponible && !known.has(plato.id))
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
