import { parseConsumoOpciones } from "./consumoOpciones";

export interface InvoiceDeductionItemInput {
  plato_id?: string | number | null;
  id?: string | number | null;
  cantidad?: number | string | null;
  quantity?: number | string | null;
  opciones?: unknown;
}

export interface DishRecipeInput {
  plato_id?: string | number | null;
  insumo_id?: string | null;
  inventory_product_id?: string | null;
  cantidad?: number | string | null;
  quantity?: number | string | null;
}

export interface OptionRecipeInput {
  option_id?: string | null;
  insumo_id?: string | null;
  cantidad?: number | string | null;
}

interface ParsedOptionQuantity {
  optionId: string;
  quantity: number;
}

function parseItemQuantity(item: InvoiceDeductionItemInput): number {
  const qty = Number(item.cantidad ?? item.quantity ?? 0);
  return Number.isFinite(qty) && qty > 0 ? qty : 0;
}

function parseItemOptions(rawOpciones: unknown): ParsedOptionQuantity[] {
  const parsed = parseConsumoOpciones(rawOpciones);
  if (!parsed || parsed.length === 0) return [];

  const result: ParsedOptionQuantity[] = [];
  for (const entry of parsed) {
    const optionId = typeof entry.option_id === "string" ? entry.option_id.trim() : "";
    const quantity = Number(entry.quantity ?? 0);
    if (!optionId || !Number.isFinite(quantity) || quantity <= 0) continue;
    result.push({ optionId, quantity });
  }
  return result;
}

/**
 * Extracts all unique valid `option_id` values from invoice items with positive quantity.
 */
export function extractOptionIdsFromInvoiceItems(
  items: readonly InvoiceDeductionItemInput[],
): string[] {
  const ids = new Set<string>();
  for (const item of items) {
    if (parseItemQuantity(item) <= 0) continue;
    for (const opt of parseItemOptions(item.opciones)) {
      ids.add(opt.optionId);
    }
  }
  return Array.from(ids);
}

/**
 * Computes total inventory deductions per `insumo_id` across invoice items,
 * combining dish recipes (`recetas`) and chosen modifier option recipes
 * (`modifier_option_recetas`). Shared insumos are summed into one entry.
 */
export function computeInventoryDeductions(input: {
  items: readonly InvoiceDeductionItemInput[];
  dishRecipes: readonly DishRecipeInput[];
  optionRecipes: readonly OptionRecipeInput[];
}): Map<string, number> {
  const recipesByPlateId = new Map<string, Array<{ insumoId: string; cantidad: number }>>();
  for (const recipe of input.dishRecipes) {
    const plateId = recipe.plato_id != null ? String(recipe.plato_id).trim() : "";
    const insumoId = String(recipe.insumo_id ?? recipe.inventory_product_id ?? "").trim();
    const cantidad = Number(recipe.cantidad ?? recipe.quantity ?? 0);
    if (!plateId || !insumoId || !Number.isFinite(cantidad) || cantidad <= 0) continue;
    const list = recipesByPlateId.get(plateId) ?? [];
    list.push({ insumoId, cantidad });
    recipesByPlateId.set(plateId, list);
  }

  const recipesByOptionId = new Map<string, Array<{ insumoId: string; cantidad: number }>>();
  for (const recipe of input.optionRecipes) {
    const optionId = typeof recipe.option_id === "string" ? recipe.option_id.trim() : "";
    const insumoId = typeof recipe.insumo_id === "string" ? recipe.insumo_id.trim() : "";
    const cantidad = Number(recipe.cantidad ?? 0);
    if (!optionId || !insumoId || !Number.isFinite(cantidad) || cantidad <= 0) continue;
    const list = recipesByOptionId.get(optionId) ?? [];
    list.push({ insumoId, cantidad });
    recipesByOptionId.set(optionId, list);
  }

  const deductions = new Map<string, number>();
  const addDeduction = (insumoId: string, qty: number) => {
    if (!Number.isFinite(qty) || qty <= 0) return;
    deductions.set(insumoId, (deductions.get(insumoId) ?? 0) + qty);
  };

  for (const item of input.items) {
    const itemQuantity = parseItemQuantity(item);
    if (itemQuantity <= 0) continue;

    const plateId = String(item.plato_id ?? item.id ?? "").trim();
    if (plateId) {
      for (const recipe of recipesByPlateId.get(plateId) ?? []) {
        addDeduction(recipe.insumoId, recipe.cantidad * itemQuantity);
      }
    }

    for (const opt of parseItemOptions(item.opciones)) {
      for (const recipe of recipesByOptionId.get(opt.optionId) ?? []) {
        addDeduction(recipe.insumoId, recipe.cantidad * opt.quantity * itemQuantity);
      }
    }
  }

  return deductions;
}
