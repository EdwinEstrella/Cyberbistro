import {
  optionsFingerprint,
  unitPriceWithOptions,
  type OptionSnapshot,
} from "../../menu/lib/modifiers";
import { normalizeDeliverySurcharge } from "./deliveryPricing";
import type { CartLine, PublicMenuItem } from "./types";

export interface CartPricingOptions {
  /** When true, add the category delivery surcharge once per unit. */
  isHomeDelivery?: boolean;
}

/**
 * Computes the canonical cart-line identity key from
 * `plato_id + optionsFingerprint + trimmed note`.
 */
export function getCartLineKey(
  line: Pick<CartLine, "plato_id" | "opciones" | "notes">,
): string {
  const fp = optionsFingerprint(line.opciones);
  const note = line.notes?.trim() ?? "";
  return `${line.plato_id}::${fp}::${note}`;
}

/**
 * Returns the unit price for a cart line including any selected modifier
 * options and, for home delivery, the per-category surcharge once per unit
 * (never multiplied by option quantities).
 */
export function getCartLineUnitPrice(
  line: Pick<CartLine, "price" | "opciones" | "deliverySurcharge">,
  options: CartPricingOptions = {},
): number {
  const baseWithOptions = unitPriceWithOptions(line.price, line.opciones ?? []);
  const surcharge = options.isHomeDelivery
    ? normalizeDeliverySurcharge(line.deliverySurcharge)
    : 0;
  return (
    Math.round(baseWithOptions * 100 + Math.round(surcharge * 100)) / 100
  );
}

function getCartLineSubtotalCents(
  line: Pick<CartLine, "price" | "opciones" | "quantity" | "deliverySurcharge">,
  options: CartPricingOptions = {},
): number {
  return Math.round(getCartLineUnitPrice(line, options) * 100) * line.quantity;
}

/**
 * Returns the line subtotal (derived unit price × quantity) using integer cents.
 */
export function getCartLineSubtotal(
  line: Pick<CartLine, "price" | "opciones" | "quantity" | "deliverySurcharge">,
  options: CartPricingOptions = {},
): number {
  return getCartLineSubtotalCents(line, options) / 100;
}

/**
 * Returns the cart total across all lines using integer-cent arithmetic.
 */
export function getCartTotal(
  cart: readonly Pick<
    CartLine,
    "price" | "opciones" | "quantity" | "deliverySurcharge"
  >[],
  options: CartPricingOptions = {},
): number {
  const totalCents = cart.reduce(
    (sumCents, line) => sumCents + getCartLineSubtotalCents(line, options),
    0,
  );
  return totalCents / 100;
}

/**
 * Returns how much of the cart total comes from home-delivery surcharges.
 */
export function getCartDeliverySurchargeTotal(
  cart: readonly (Pick<CartLine, "deliverySurcharge" | "quantity">)[],
): number {
  const totalCents = cart.reduce(
    (sumCents, line) =>
      sumCents +
      Math.round(normalizeDeliverySurcharge(line.deliverySurcharge) * 100) *
        line.quantity,
    0,
  );
  return totalCents / 100;
}

/**
 * Pure function to add an item to the cart with quantity, optional kitchen note,
 * and optional modifier snapshot.
 *
 * Semantics:
 * - Cart lines are keyed by `plato_id + optionsFingerprint + note` (never `plato_id` alone).
 * - If an identical line (same dish, options fingerprint, and trimmed note) exists:
 *   adds `qty` to existing quantity (capped at 99).
 * - Otherwise creates a new cart line with `qty` (capped at 99, min 1).
 */
export function addToCartWithNote(
  cart: CartLine[],
  item: PublicMenuItem,
  qty: number,
  note?: string | null,
  opciones?: readonly OptionSnapshot[] | null,
): CartLine[] {
  const cleanQty = Math.max(1, Math.min(99, qty));
  const trimmed = note?.trim();
  const notes = trimmed && trimmed.length > 0 ? trimmed : undefined;
  const cleanOptions =
    opciones && opciones.length > 0 ? opciones.map((entry) => ({ ...entry })) : undefined;

  const targetKey = getCartLineKey({
    plato_id: item.plato_id,
    opciones: cleanOptions,
    notes,
  });

  const existingIndex = cart.findIndex((line) => getCartLineKey(line) === targetKey);
  if (existingIndex >= 0) {
    const existing = cart[existingIndex];
    const newQty = Math.min(99, existing.quantity + cleanQty);
    const updatedLine: CartLine = {
      ...existing,
      lineId: targetKey,
      quantity: newQty,
      ...(notes !== undefined ? { notes } : {}),
    };
    return cart.map((line, idx) => (idx === existingIndex ? updatedLine : line));
  }

  const newLine: CartLine = {
    ...item,
    lineId: targetKey,
    quantity: cleanQty,
    ...(notes !== undefined ? { notes } : {}),
    ...(cleanOptions !== undefined ? { opciones: cleanOptions } : {}),
  };
  return [...cart, newLine];
}

/**
 * Updates quantity for a line identified by its `lineId`.
 * Removes the line when `quantity <= 0`.
 */
export function updateCartLineQuantity(
  cart: CartLine[],
  lineId: string,
  quantity: number,
): CartLine[] {
  return cart.flatMap((line) => {
    if (line.lineId !== lineId) return [line];
    if (quantity <= 0) return [];
    return [{ ...line, quantity: Math.min(99, quantity) }];
  });
}
