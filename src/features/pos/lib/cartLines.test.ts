import { describe, expect, it } from "vitest";
import type { ModifierGroup, OptionSnapshot } from "../../menu/lib/modifiers";
import {
  addCartLine,
  changeCartLineQty,
  getCartItemCount,
  getCartSubtotal,
  getDishCountInCart,
  removeCartLine,
  resolveDishTapAction,
  updateCartLine,
  type PosCartLine,
} from "./cartLines";
import type { OrderCartPlato } from "./orderWrites";

const plato1: OrderCartPlato = {
  id: 1,
  nombre: "Arroz blanco",
  precio: 150,
  categoria: "Almuerzos",
  va_a_cocina: true,
};

const plato2: OrderCartPlato = {
  id: 2,
  nombre: "Refresco",
  precio: 50,
  categoria: "Bebidas",
  va_a_cocina: false,
};

const polloHorneado: OptionSnapshot = {
  group_id: "g1",
  group_name: "Carne",
  option_id: "o1",
  option_name: "Pollo horneado",
  extra_price: 75,
  quantity: 1,
};

const resGuisada: OptionSnapshot = {
  group_id: "g1",
  group_name: "Carne",
  option_id: "o2",
  option_name: "Res guisada",
  extra_price: 0,
  quantity: 1,
};

const aguacate: OptionSnapshot = {
  group_id: "g2",
  group_name: "Adicionales",
  option_id: "o3",
  option_name: "Aguacate",
  extra_price: 40,
  quantity: 1,
};

function makeIdGen() {
  let i = 0;
  return () => `line-${++i}`;
}

describe("cartLines", () => {
  it("resolves dish tap action to open_picker when groups exist, add_direct otherwise", () => {
    const group: ModifierGroup = {
      id: "g1",
      name: "Carne",
      required: true,
      minSelect: 1,
      maxSelect: 1,
      sortOrder: 0,
      options: [],
    };
    expect(resolveDishTapAction(plato1, [group]).type).toBe("open_picker");
    expect(resolveDishTapAction(plato2, []).type).toBe("add_direct");
  });

  it("merges identical dish + fingerprint + note, and splits different options or notes", () => {
    const nextId = makeIdGen();
    let cart: PosCartLine<OrderCartPlato>[] = [];

    // 1. Add Arroz + Pollo horneado
    cart = addCartLine(cart, { plato: plato1, opciones: [polloHorneado], cantidad: 1 }, nextId);
    expect(cart).toHaveLength(1);
    expect(cart[0]).toMatchObject({ lineId: "line-1", cantidad: 1, unitPrice: 225 });

    // 2. Add Arroz + Pollo horneado + Aguacate (different option order shouldn't matter if same fingerprint, here different set)
    cart = addCartLine(cart, { plato: plato1, opciones: [polloHorneado, aguacate], cantidad: 1 }, nextId);
    expect(cart).toHaveLength(2);
    expect(cart[1]).toMatchObject({ lineId: "line-2", cantidad: 1, unitPrice: 265 });

    // 3. Add Arroz + Aguacate + Pollo horneado (same fingerprint, different order -> merges into line-2)
    cart = addCartLine(cart, { plato: plato1, opciones: [aguacate, polloHorneado], cantidad: 2 }, nextId);
    expect(cart).toHaveLength(2);
    expect(cart[1].cantidad).toBe(3);

    // 4. Add Arroz + Pollo horneado with note -> splits from line-1
    cart = addCartLine(cart, { plato: plato1, opciones: [polloHorneado], nota: "sin sal", cantidad: 1 }, nextId);
    expect(cart).toHaveLength(3);
    expect(cart[2]).toMatchObject({ lineId: "line-3", nota: "sin sal", cantidad: 1 });

    // 5. Same note with surrounding whitespace merges into line-3
    cart = addCartLine(cart, { plato: plato1, opciones: [polloHorneado], nota: "  sin sal  ", cantidad: 1 }, nextId);
    expect(cart).toHaveLength(3);
    expect(cart[2].cantidad).toBe(2);

    // 6. Direct dish without options merges with itself
    cart = addCartLine(cart, { plato: plato2 }, nextId);
    cart = addCartLine(cart, { plato: plato2 }, nextId);
    expect(cart).toHaveLength(4);
    expect(cart[3]).toMatchObject({ lineId: "line-4", cantidad: 2, unitPrice: 50, opciones: [] });

    expect(getDishCountInCart(cart, 1)).toBe(6);
    expect(getCartItemCount(cart)).toBe(8);
    // 1*225 + 3*265 + 2*225 + 2*50 = 225 + 795 + 450 + 100 = 1570
    expect(getCartSubtotal(cart)).toBe(1570);
  });

  it("changes quantity and removes lines by lineId without affecting sibling variants", () => {
    const nextId = makeIdGen();
    let cart: PosCartLine<OrderCartPlato>[] = [];
    cart = addCartLine(cart, { plato: plato1, opciones: [polloHorneado] }, nextId);
    cart = addCartLine(cart, { plato: plato1, opciones: [resGuisada] }, nextId);

    cart = changeCartLineQty(cart, "line-1", 2);
    expect(cart[0].cantidad).toBe(3);
    expect(cart[1].cantidad).toBe(1);

    cart = changeCartLineQty(cart, "line-2", -1);
    expect(cart).toHaveLength(1);
    expect(cart[0].lineId).toBe("line-1");

    cart = removeCartLine(cart, "line-1");
    expect(cart).toEqual([]);
  });

  it("updates an existing line in edit mode and merges if it becomes identical to another line", () => {
    const nextId = makeIdGen();
    let cart: PosCartLine<OrderCartPlato>[] = [];
    cart = addCartLine(cart, { plato: plato1, opciones: [polloHorneado], cantidad: 1 }, nextId);
    cart = addCartLine(cart, { plato: plato1, opciones: [resGuisada], cantidad: 2 }, nextId);

    // Edit line-2 to use aguacate -> stays separate line-2
    cart = updateCartLine(cart, "line-2", {
      opciones: [resGuisada, aguacate],
      cantidad: 2,
      nota: "extra crujiente",
    });
    expect(cart).toHaveLength(2);
    expect(cart[1]).toMatchObject({
      lineId: "line-2",
      unitPrice: 190,
      cantidad: 2,
      nota: "extra crujiente",
    });

    // Edit line-2 to match line-1 (Pollo horneado, no note) -> merges into line-1
    cart = updateCartLine(cart, "line-2", {
      opciones: [polloHorneado],
      cantidad: 2,
      nota: "",
    });
    expect(cart).toHaveLength(1);
    expect(cart[0]).toMatchObject({
      lineId: "line-1",
      cantidad: 3,
      unitPrice: 225,
    });
  });
});
