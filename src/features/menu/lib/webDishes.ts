import type { DigitalMenuItem, Plato } from "../../digital-menu/hooks/usePublicMenuDishes";

export interface WebDish {
  plato: Plato;
  item: DigitalMenuItem | null;
  name: string;
  imageUrl: string;
  visible: boolean;
  soldOutToday: boolean;
}

/** Joins each local dish with what the public menu shows for it. */
export function buildWebDishes(
  platos: readonly Plato[],
  menuItems: readonly DigitalMenuItem[],
  soldOutTodayIds: ReadonlySet<number>
): WebDish[] {
  const itemByPlato = new Map(menuItems.map((item) => [item.plato_id, item]));
  return platos
    .map((plato) => {
      const item = itemByPlato.get(plato.id) ?? null;
      return {
        plato,
        item,
        name: item?.display_name || plato.nombre,
        imageUrl: item?.image_url ?? "",
        visible: item ? item.visible : plato.disponible,
        soldOutToday: soldOutTodayIds.has(plato.id),
      };
    })
    .sort(
      (a, b) =>
        (a.plato.categoria ?? "").localeCompare(b.plato.categoria ?? "") ||
        a.name.localeCompare(b.name)
    );
}
