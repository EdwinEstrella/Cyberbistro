import type { DeliveryMode } from "./deliveryOrder";
import type { PublicMenuMode } from "./publicMenuMode";
import type { CartLine, PublicMenuItem, PublicMenuSettings } from "./types";

/**
 * How a business charges home delivery:
 * - free: same prices everywhere. - zones: a fee per area. - menu: delivery has its own dishes and prices.
 */
export type DeliveryPricing = "free" | "zones" | "menu";

export interface DeliveryZone {
  id: string;
  name: string;
  fee: number;
}

export function parseDeliveryPricing(value: unknown): DeliveryPricing {
  return value === "zones" || value === "menu" ? value : "free";
}

export function parseDeliveryZones(value: unknown): DeliveryZone[] {
  if (!Array.isArray(value)) return [];
  return (value as Partial<DeliveryZone>[]).flatMap((zone) =>
    zone && typeof zone.id === "string" && typeof zone.name === "string" && Number(zone.fee) >= 0
      ? [{ id: zone.id, name: zone.name, fee: Number(zone.fee) }]
      : []
  );
}

/**
 * The menu one customer sees. Tables get every active dish at the local price; outside the restaurant
 * only the dishes offered online, and only home delivery uses the delivery price.
 */
export function itemsForCustomer(
  items: readonly PublicMenuItem[],
  mode: PublicMenuMode,
  deliveryMode: DeliveryMode
): PublicMenuItem[] {
  if (mode.kind === "table") return [...items];
  return items
    .filter((item) => item.online !== false)
    .map((item) =>
      deliveryMode === "delivery" ? { ...item, price: item.delivery_price ?? item.price } : item
    );
}

/** The cart with today's price of each dish, so changing between delivery and pickup reprices it. */
export function repriceCart(cart: readonly CartLine[], items: readonly PublicMenuItem[]): CartLine[] {
  const priceByPlato = new Map(items.map((item) => [item.plato_id, item.price]));
  return cart.map((line) => ({ ...line, price: priceByPlato.get(line.plato_id) ?? line.price }));
}

/** Areas the customer must choose from; empty when delivery is not charged by area. */
export function zonesForCustomer(
  settings: PublicMenuSettings | null,
  mode: PublicMenuMode,
  deliveryMode: DeliveryMode
): DeliveryZone[] {
  if (mode.kind === "table" || deliveryMode !== "delivery") return [];
  if (parseDeliveryPricing(settings?.delivery_pricing) !== "zones") return [];
  return parseDeliveryZones(settings?.delivery_zones);
}
