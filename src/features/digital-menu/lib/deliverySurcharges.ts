/**
 * Pure helpers for the admin "Precios para entrega a domicilio" setting:
 * discovering dish categories, converting saved `delivery_surcharges` JSONB
 * into form strings, validating inputs and building the saved object.
 */

import { parseSurchargeAmount } from "./deliveryPricing";

export const DEFAULT_DELIVERY_SURCHARGE_CATEGORY = "General";
export const DELIVERY_SURCHARGE_SECTION_TITLE = "Precios para entrega a domicilio";
export const DELIVERY_SURCHARGE_INVALID_ERROR =
  "Ingresa un monto válido mayor o igual a 0.";

function normalizeCategoryName(value: unknown): string {
  if (typeof value !== "string") return DEFAULT_DELIVERY_SURCHARGE_CATEGORY;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : DEFAULT_DELIVERY_SURCHARGE_CATEGORY;
}

/**
 * Collects distinct dish categories (case-insensitive) using the same
 * missing/empty category -> "General" rule as the SQL helper.
 */
export function collectDeliverySurchargeCategories(
  platos: readonly { categoria?: string | null }[] | null | undefined
): string[] {
  const seen = new Map<string, string>();
  for (const plato of platos ?? []) {
    const name = normalizeCategoryName(plato?.categoria);
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, name);
    }
  }
  return Array.from(seen.values()).sort((a, b) =>
    a.localeCompare(b, "es", { sensitivity: "base" })
  );
}

/**
 * Merges the catalog categories with any extra keys already present in the
 * saved settings form, so legacy/removed categories remain editable.
 */
export function mergeDeliverySurchargeCategories(
  categories: readonly string[],
  existingFormValues: Readonly<Record<string, string>> | null | undefined
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const add = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(trimmed);
  };

  categories.forEach(add);
  Object.keys(existingFormValues ?? {}).forEach(add);
  return result;
}

/**
 * Converts persisted `delivery_surcharges` into raw form input strings,
 * ignoring invalid, negative or non-finite entries.
 */
export function deliverySurchargeFormValuesFromSettings(
  value: unknown
): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};

  const result: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(value as Record<string, unknown>)) {
    const category = rawKey.trim();
    if (!category) continue;
    const amount = parseSurchargeAmount(rawValue);
    if (amount === null) continue;
    result[category] = String(amount);
  }
  return result;
}

/**
 * Parses one form input: empty means 0, otherwise a non-negative decimal
 * matching the SQL JSON numeric expectation.
 */
export function parseDeliverySurchargeInput(
  raw: string | number | null | undefined
): { valid: boolean; value: number } {
  const text =
    raw === null || raw === undefined ? "" : String(raw).trim();
  if (text === "") return { valid: true, value: 0 };
  if (!/^[0-9]+(\.[0-9]+)?$/.test(text)) {
    return { valid: false, value: 0 };
  }
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0) {
    return { valid: false, value: 0 };
  }
  return { valid: true, value };
}

export interface BuildDeliverySurchargesResult {
  valid: boolean;
  surcharges: Record<string, number>;
  errors: Record<string, string>;
  firstError?: string;
}

/**
 * Validates the whole form map and builds the JSON object to persist.
 * Empty and zero values are omitted; invalid values are collected as errors.
 */
export function buildDeliverySurchargesPayload(
  formValues: Readonly<Record<string, string>> | null | undefined
): BuildDeliverySurchargesResult {
  const surcharges: Record<string, number> = {};
  const errors: Record<string, string> = {};

  for (const [rawCategory, rawValue] of Object.entries(formValues ?? {})) {
    const category = rawCategory.trim();
    if (!category) continue;
    const parsed = parseDeliverySurchargeInput(rawValue);
    if (!parsed.valid) {
      errors[category] = DELIVERY_SURCHARGE_INVALID_ERROR;
      continue;
    }
    if (parsed.value > 0) {
      surcharges[category] = parsed.value;
    }
  }

  const errorKeys = Object.keys(errors);
  return {
    valid: errorKeys.length === 0,
    surcharges,
    errors,
    firstError: errorKeys.length > 0 ? errors[errorKeys[0]] : undefined,
  };
}
