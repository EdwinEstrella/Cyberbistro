import { describe, expect, it } from "vitest";
import { EMPTY_DELIVERY_DRAFT, toDeliveryRpcArgs, validateDeliveryDraft } from "./deliveryOrder";
import { itemsForCustomer, parseDeliveryZones, repriceCart, zonesForCustomer } from "./deliveryPricing";
import type { CartLine, PublicMenuItem, PublicMenuSettings } from "./types";

const dish = (plato_id: number, price: number, over: Partial<PublicMenuItem> = {}) =>
  ({ id: `i${plato_id}`, plato_id, name: `P${plato_id}`, price, category: "C", sort_order: 0, ...over }) as PublicMenuItem;
const items = [dish(1, 250, { delivery_price: 275, online: true }), dish(2, 90, { delivery_price: 90, online: false })];
const table = { kind: "table", mesa: 3 } as const;
const outside = { kind: "takeout", invalidMesa: false } as const;
const prices = (list: PublicMenuItem[]) => list.map((i) => [i.plato_id, i.price]);

describe("menu each customer sees", () => {
  it("table: every dish at the local price, whatever was chosen before", () => {
    expect(prices(itemsForCustomer(items, table, "delivery"))).toEqual([[1, 250], [2, 90]]);
  });

  it("pickup pays the local price and delivery its own", () => {
    expect(prices(itemsForCustomer(items, outside, "pickup"))).toEqual([[1, 250]]);
    expect(prices(itemsForCustomer(items, outside, "delivery"))).toEqual([[1, 275]]);
  });

  it("reads menus published before delivery prices existed", () => {
    expect(prices(itemsForCustomer([dish(3, 40)], outside, "delivery"))).toEqual([[3, 40]]);
  });

  it("reprices the cart when the customer changes their mind", () => {
    const cart = [{ ...items[0], lineId: "a", quantity: 2 }] as CartLine[];
    expect(repriceCart(cart, itemsForCustomer(items, outside, "delivery"))[0].price).toBe(275);
    expect(repriceCart(cart, itemsForCustomer(items, outside, "pickup"))[0].price).toBe(250);
  });
});

describe("delivery by area", () => {
  const zones = [{ id: "c", name: "Centro", fee: 50 }];
  const settings = { delivery_pricing: "zones", delivery_zones: zones } as unknown as PublicMenuSettings;

  it("asks for the area only on home delivery", () => {
    expect(zonesForCustomer(settings, outside, "delivery")).toEqual(zones);
    expect(zonesForCustomer(settings, outside, "pickup")).toEqual([]);
    expect(zonesForCustomer(settings, table, "delivery")).toEqual([]);
    expect(zonesForCustomer({ ...settings, delivery_pricing: "free" }, outside, "delivery")).toEqual([]);
  });

  it("does not send an order without a known area", () => {
    const draft = { ...EMPTY_DELIVERY_DRAFT, mode: "delivery" as const, reference: "Parque" };
    expect(validateDeliveryDraft(draft, "809", zones)).toBe("Elige tu zona de envío.");
    expect(validateDeliveryDraft({ ...draft, zoneId: "old" }, "809", zones)).toBe("Elige tu zona de envío.");
    expect(validateDeliveryDraft({ ...draft, zoneId: "c" }, "809", zones)).toBeNull();
    expect(toDeliveryRpcArgs({ ...draft, zoneId: "c" })).toMatchObject({ p_delivery_zone: "c" });
    expect(toDeliveryRpcArgs(draft)).not.toHaveProperty("p_delivery_zone");
  });

  it("ignores broken areas", () => {
    expect(parseDeliveryZones([{ id: "a" }, null, { id: "b", name: "B", fee: -1 }, zones[0]])).toEqual(zones);
    expect(parseDeliveryZones("x")).toEqual([]);
  });
});
