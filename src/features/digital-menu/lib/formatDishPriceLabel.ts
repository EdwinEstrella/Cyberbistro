import { priceRangeForDish, type ModifierGroup } from "../../menu/lib/modifiers";

export interface FormatDishPriceLabelOptions {
  price: number;
  groups?: readonly ModifierGroup[] | null;
  currency: string;
  currencyFormatter: (value: number, currency: string) => string;
}

/**
 * Formats a dish price label for menu rows and detail headers.
 * Shows "Desde {min}" when modifier groups produce a range (max > min),
 * or the resolved minimum/base price otherwise.
 */
export function formatDishPriceLabel({
  price,
  groups,
  currency,
  currencyFormatter,
}: FormatDishPriceLabelOptions): string {
  const safeGroups = groups ?? [];
  if (safeGroups.length === 0) {
    return currencyFormatter(price, currency);
  }
  const range = priceRangeForDish(price, safeGroups);
  if (range.max > range.min) {
    return `Desde ${currencyFormatter(range.min, currency)}`;
  }
  return currencyFormatter(range.min, currency);
}
