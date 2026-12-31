import { describe, expect, it } from "vitest";
import type { DigitalMenuItem, Plato } from "../../digital-menu/hooks/usePublicMenuDishes";
import { buildWebDishes, dishesNotInDigitalMenu, parsePriceInput } from "./webDishes";

const plato = (id: number, precio: number): Plato => ({
  id,
  nombre: `Plato ${id}`,
  precio,
  categoria: "Comidas",
  disponible: true,
  va_a_cocina: true,
});
const item = (plato_id: number, precio?: number | null): DigitalMenuItem => ({
  id: `i-${plato_id}`,
  tenant_id: "t",
  plato_id,
  visible: true,
  precio,
});

describe("digital menu dishes", () => {
  const platos = [plato(1, 250), plato(2, 100), plato(3, 80)];

  it("delivery menu: only the dishes with a delivery price", () => {
    const dishes = buildWebDishes(platos, [item(1, 275), item(2, null)], new Set(), "menu");
    expect(dishes.map((d) => [d.plato.id, d.price, d.plato.precio])).toEqual([
      [1, 275, 250],
    ]);
  });

  it("is empty without digital dishes and offers the whole local menu to copy", () => {
    expect(buildWebDishes(platos, [], new Set(), "menu")).toEqual([]);
    expect(dishesNotInDigitalMenu(platos, []).map((p) => p.id)).toEqual([1, 2, 3]);
    expect(dishesNotInDigitalMenu(platos, [item(1, 5), item(3, 5), item(2, null)]).map((p) => p.id)).toEqual([2]);
  });

  it.each(["free", "zones"] as const)("%s: every active local dish at its local price", (pricing) => {
    const off = { ...plato(4, 10), disponible: false };
    const dishes = buildWebDishes([...platos, off], [item(1, 275)], new Set(), pricing);
    expect(dishes.map((d) => [d.plato.id, d.price])).toEqual([[1, 250], [2, 100], [3, 80]]);
  });

  it("reads typed prices", () => {
    expect(parsePriceInput("1,250.50")).toBe(1250.5);
    expect(parsePriceInput(" 275 ")).toBe(275);
    for (const bad of ["", "-5", "abc", "1e3", "2.555"]) expect(parsePriceInput(bad)).toBeNull();
  });
});
