import { describe, expect, it } from "vitest";
import {
  addToCartWithNote,
  getCartDeliverySurchargeTotal,
  getCartLineKey,
  getCartLineSubtotal,
  getCartLineUnitPrice,
  getCartTotal,
  updateCartLineQuantity,
} from "./cartOperations";
import type { OptionSnapshot } from "../../menu/lib/modifiers";
import type { CartLine, PublicMenuItem } from "./types";

describe("addToCartWithNote pure function", () => {
  const itemA: PublicMenuItem = {
    id: "item-1",
    plato_id: 101,
    name: "Mofongo de Chicharrón",
    description: "Plátano verde majado con ajo y chicharrón crujiente",
    image_url: "https://example.com/mofongo.jpg",
    price: 450,
    category: "Platos Fuertes",
    sort_order: 1,
  };

  const itemB: PublicMenuItem = {
    id: "item-2",
    plato_id: 102,
    name: "Jugo de Chinola",
    description: "Natural y refrescante",
    image_url: null,
    price: 150,
    category: "Bebidas",
    sort_order: 2,
  };

  const optPollo: OptionSnapshot = {
    group_id: "g-carne",
    group_name: "Elige tu carne",
    option_id: "o-pollo",
    option_name: "Pollo horneado",
    extra_price: 75,
    quantity: 1,
  };

  const optRes: OptionSnapshot = {
    group_id: "g-carne",
    group_name: "Elige tu carne",
    option_id: "o-res",
    option_name: "Res guisada",
    extra_price: 90,
    quantity: 1,
  };

  it("creates a new cart line when item is not in cart", () => {
    const cart: CartLine[] = [];
    const result = addToCartWithNote(cart, itemA, 2, "sin ajo");

    expect(result).toHaveLength(1);
    expect(result[0]).toEqual({
      ...itemA,
      lineId: "101::::sin ajo",
      quantity: 2,
      notes: "sin ajo",
    });
    // Verifies immutability
    expect(cart).toHaveLength(0);
  });

  it("merges quantities when plato_id, options fingerprint, and trimmed note match", () => {
    const initialCart: CartLine[] = [
      {
        ...itemA,
        lineId: "101::o-pollo:1::sin ajo",
        quantity: 2,
        notes: "sin ajo",
        opciones: [optPollo],
      },
    ];

    const result = addToCartWithNote(initialCart, itemA, 3, "  sin ajo  ", [optPollo]);

    expect(result).toHaveLength(1);
    expect(result[0].plato_id).toBe(101);
    expect(result[0].lineId).toBe("101::o-pollo:1::sin ajo");
    expect(result[0].quantity).toBe(5);
    expect(result[0].notes).toBe("sin ajo");
  });

  it("keeps lines separate when notes differ for the same plato_id", () => {
    const initialCart: CartLine[] = [
      {
        ...itemA,
        lineId: "101::::sin ajo",
        quantity: 2,
        notes: "sin ajo",
      },
    ];

    const result = addToCartWithNote(initialCart, itemA, 3, "con extra chicharrón");

    expect(result).toHaveLength(2);
    expect(result[0].quantity).toBe(2);
    expect(result[0].notes).toBe("sin ajo");
    expect(result[1].quantity).toBe(3);
    expect(result[1].notes).toBe("con extra chicharrón");
  });

  it("keeps lines separate when modifier options differ for the same plato_id", () => {
    let cart = addToCartWithNote([], itemA, 1, null, [optPollo]);
    cart = addToCartWithNote(cart, itemA, 2, null, [optRes]);

    expect(cart).toHaveLength(2);
    expect(getCartLineUnitPrice(cart[0])).toBe(525);
    expect(getCartLineUnitPrice(cart[1])).toBe(540);
    expect(cart[0].lineId).not.toBe(cart[1].lineId);
  });

  it("caps total line quantity at 99 when adding to existing matching line", () => {
    const initialCart: CartLine[] = [
      {
        ...itemA,
        lineId: "101::::",
        quantity: 95,
      },
    ];

    const result = addToCartWithNote(initialCart, itemA, 10);
    expect(result[0].quantity).toBe(99);
  });

  it("caps quantity at 99 when creating a new line with quantity > 99", () => {
    const result = addToCartWithNote([], itemA, 150);
    expect(result[0].quantity).toBe(99);
  });

  it("enforces minimum quantity of 1 for new items even if qty <= 0", () => {
    const result = addToCartWithNote([], itemA, 0);
    expect(result[0].quantity).toBe(1);
  });

  it("trims whitespace from notes", () => {
    const result = addToCartWithNote([], itemA, 1, "   poca sal y bien caliente   ");
    expect(result[0].notes).toBe("poca sal y bien caliente");
  });

  it("sets notes to undefined if note is empty string or only whitespace", () => {
    const resultEmpty = addToCartWithNote([], itemA, 1, "");
    expect(resultEmpty[0].notes).toBeUndefined();

    const resultSpaces = addToCartWithNote([], itemA, 1, "    ");
    expect(resultSpaces[0].notes).toBeUndefined();
  });

  it("creates a separate line without note when empty note is passed alongside an existing noted line", () => {
    const initialCart: CartLine[] = [
      {
        ...itemA,
        lineId: "101::::sin cebolla",
        quantity: 1,
        notes: "sin cebolla",
      },
    ];

    const result = addToCartWithNote(initialCart, itemA, 1, "  ");
    expect(result).toHaveLength(2);
    expect(result[0].notes).toBe("sin cebolla");
    expect(result[1].notes).toBeUndefined();
  });

  it("keeps multiple distinct dishes separate (one line per plato_id)", () => {
    const initialCart: CartLine[] = [
      {
        ...itemA,
        lineId: "101::::bien cocido",
        quantity: 1,
        notes: "bien cocido",
      },
    ];

    const result = addToCartWithNote(initialCart, itemB, 2, "frío");
    expect(result).toHaveLength(2);
    expect(result[0].plato_id).toBe(101);
    expect(result[0].quantity).toBe(1);
    expect(result[0].notes).toBe("bien cocido");

    expect(result[1].plato_id).toBe(102);
    expect(result[1].quantity).toBe(2);
    expect(result[1].notes).toBe("frío");
  });

  it("updates and removes a specific customized line by lineId without touching sibling variants", () => {
    let cart = addToCartWithNote([], itemA, 1, null, [optPollo]);
    cart = addToCartWithNote(cart, itemA, 1, null, [optRes]);

    const polloKey = getCartLineKey(cart[0]);
    const resKey = getCartLineKey(cart[1]);

    const updated = updateCartLineQuantity(cart, polloKey, 4);
    expect(updated).toHaveLength(2);
    expect(updated[0].quantity).toBe(4);
    expect(updated[1].quantity).toBe(1);

    const removed = updateCartLineQuantity(updated, resKey, 0);
    expect(removed).toHaveLength(1);
    expect(removed[0].lineId).toBe(polloKey);
  });

  it("computes derived unit price, line subtotal, and cart total in integer cents", () => {
    const decimalItemA: PublicMenuItem = { ...itemA, price: 10.1 };
    const decimalItemB: PublicMenuItem = { ...itemB, price: 0.2 };
    const decimalOpt: OptionSnapshot = {
      ...optPollo,
      extra_price: 2.05,
      quantity: 2,
    };

    let cart = addToCartWithNote([], decimalItemA, 3, null, [decimalOpt]);
    cart = addToCartWithNote(cart, decimalItemB, 1);

    // Line 0: 10.10 + 2 * 2.05 = 14.20 unit; 3 * 14.20 = 42.60
    // Line 1: 0.20 unit; 1 * 0.20 = 0.20
    // Total: 42.80 (avoids floating-point drift)
    expect(getCartLineUnitPrice(cart[0])).toBe(14.2);
    expect(getCartLineSubtotal(cart[0])).toBe(42.6);
    expect(getCartLineSubtotal(cart[1])).toBe(0.2);
    expect(getCartTotal(cart)).toBe(42.8);
    expect(getCartTotal([])).toBe(0);
  });

  it("adds the category delivery surcharge once per unit only for home delivery", () => {
    const itemWithSurcharge: PublicMenuItem = { ...itemA, price: 100, deliverySurcharge: 25 };
    const option: OptionSnapshot = { ...optPollo, extra_price: 30, quantity: 2 };
    const cart = addToCartWithNote([], itemWithSurcharge, 2, null, [option]);

    // Base 100 + option extras 30 * 2 = 160; surcharge is added once per unit.
    expect(getCartLineUnitPrice(cart[0])).toBe(160);
    expect(getCartLineUnitPrice(cart[0], { isHomeDelivery: true })).toBe(185);
    expect(getCartLineSubtotal(cart[0], { isHomeDelivery: true })).toBe(370);
    expect(getCartTotal(cart, { isHomeDelivery: true })).toBe(370);
    expect(getCartTotal(cart)).toBe(320);
    expect(getCartDeliverySurchargeTotal(cart)).toBe(50);
  });

  it("keeps base prices when an item has no surcharge or delivery is not selected", () => {
    const cart = addToCartWithNote([], itemA, 2);
    expect(getCartTotal(cart, { isHomeDelivery: true })).toBe(900);
    expect(getCartTotal(cart, { isHomeDelivery: false })).toBe(900);
    expect(getCartDeliverySurchargeTotal(cart)).toBe(0);
  });
});
