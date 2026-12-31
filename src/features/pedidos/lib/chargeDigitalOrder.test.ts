import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCartSubtotal } from "../../pos/lib/cartLines";
import {
  buildCartFromOrder,
  fetchOrderInvoices,
  isChargeableOrder,
  loadOrderToCharge,
  orderChargeNote,
} from "./chargeDigitalOrder";
import type { DigitalOrderItem } from "./pedidosTypes";

const m = vi.hoisted(() => ({ results: {} as Record<string, { data?: unknown; error?: unknown }> }));
vi.mock("../../../shared/lib/supabase", () => ({
  supabase: {
    from: (table: string) => {
      const answer = () => Promise.resolve({ data: null, error: null, ...m.results[table] });
      const chain: any = { maybeSingle: answer, then: (ok: any, ko: any) => answer().then(ok, ko) };
      for (const step of ["select", "eq", "in", "not"]) chain[step] = () => chain;
      return chain;
    },
  },
}));

const item = (id: string, over: Partial<DigitalOrderItem> = {}) =>
  ({ id, order_id: "o1", plato_id: 1, name_snapshot: id, price_snapshot: 475, quantity: 1, subtotal: 475, status: "active", parent_item_id: null, ...over }) as DigitalOrderItem;
const platos = [{ id: 1, nombre: "Burger", precio: 450, categoria: "Platos Fuertes", va_a_cocina: true }];
const order = { id: "o1", customer_name: "Ana", numero_pedido: 7, order_type: "takeout", status: "accepted", delivery_mode: "delivery" };

describe("buildCartFromOrder", () => {
  it("keeps the price of the order, not the one of the menu", () => {
    const [line] = buildCartFromOrder([item("Burger", { quantity: 2, subtotal: 950, notes: " sin cebolla " })], platos);
    expect(line).toMatchObject({ unitPrice: 475, cantidad: 2, nota: "sin cebolla" });
    expect(line.plato).toMatchObject({ id: 1, nombre: "Burger", categoria: "Platos Fuertes" });
  });

  it("charges the delivery fee as one more line that skips the kitchen", () => {
    const fee = item("Envío: Centro", { plato_id: null, price_snapshot: 50, subtotal: 50, kind: "delivery_fee" });
    const cart = buildCartFromOrder([item("Burger"), fee], platos);
    expect(getCartSubtotal(cart)).toBe(525);
    expect(cart[1].plato).toMatchObject({ nombre: "Envío: Centro", categoria: "Envío", va_a_cocina: false });
  });

  it("adds up to the order total with extras and dishes no longer in the menu", () => {
    const cart = buildCartFromOrder(
      [item("Burger"), item("Queso", { parent_item_id: "Burger", price_snapshot: 50, quantity: 2, subtotal: 100, plato_id: null }), item("Viejo", { plato_id: 99, price_snapshot: 25, subtotal: 25 })],
      platos
    );
    expect(cart.map((line) => line.plato.nombre)).toEqual(["Burger", "+ Queso", "Viejo"]);
    expect(getCartSubtotal(cart)).toBe(600);
  });

  it("never merges equal lines", () => {
    expect(buildCartFromOrder([item("a"), item("b")], platos)).toHaveLength(2);
  });
});

describe("isChargeableOrder", () => {
  it.each([
    ["takeout", "accepted", true],
    ["takeout", "pending", false],
    ["in_store", "accepted", false],
    ["company", "accepted", false],
  ])("%s %s → %s", (order_type, status, expected) => {
    expect(isChargeableOrder({ order_type, status })).toBe(expected);
  });
});

describe("loadOrderToCharge", () => {
  beforeEach(() => {
    m.results = { digital_orders: { data: order }, digital_order_items: { data: [item("Burger")] }, facturas: { data: [] } };
  });

  it("returns the order ready to charge", async () => {
    const result = await loadOrderToCharge("o1", "t1", "s1");
    expect(result).toMatchObject({ ok: true, order: { numero: 7, customerName: "Ana", isDelivery: true } });
    if (result.ok) expect(orderChargeNote(result.order)).toBe("Pedido #7 (A domicilio)");
  });

  it("says which invoice already charged it", async () => {
    m.results.facturas = { data: [{ digital_order_id: "o1", numero_factura: 88 }] };
    expect(await loadOrderToCharge("o1", "t1", "s1")).toEqual({ ok: false, message: "Este pedido ya fue cobrado en la factura #88." });
  });

  it.each([
    ["it was cancelled", { digital_orders: { data: { ...order, status: "rejected" } } }],
    ["it is from another branch", { digital_orders: { data: null } }],
    ["it has no dishes left", { digital_order_items: { data: [] } }],
  ])("refuses when %s", async (_why, over) => {
    Object.assign(m.results, over);
    expect(await loadOrderToCharge("o1", "t1", "s1")).toMatchObject({ ok: false });
  });

  it("never offers to charge when the invoices cannot be read", async () => {
    m.results.facturas = { error: { message: "boom" } };
    await expect(loadOrderToCharge("o1", "t1", "s1")).rejects.toEqual({ message: "boom" });
    await expect(fetchOrderInvoices("t1", ["o1"])).rejects.toBeDefined();
  });
});
