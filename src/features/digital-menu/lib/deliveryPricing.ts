/**
 * Helpers for the per-category home-delivery surcharge exposed by the public
 * menu RPC (`delivery_surcharge` / `deliverySurcharge`) and applied only while
 * the customer has home delivery selected.
 */

/**
 * Parses a surcharge amount from a JSON number or a numeric string.
 * Returns null for anything that is not a finite, non-negative amount.
 */
export function parseSurchargeAmount(value: unknown): number | null {
  const amount =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

/** Normalizes an RPC/API value into a surcharge amount, falling back to 0. */
export function normalizeDeliverySurcharge(value: unknown): number {
  return parseSurchargeAmount(value) ?? 0;
}

/** Visible note shown in the cart when a delivery surcharge is included. */
export const HOME_DELIVERY_SURCHARGE_NOTE = "Incluye recargo por entrega a domicilio";
