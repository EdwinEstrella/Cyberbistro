import {
  optionsFingerprint,
  unitPriceWithOptions,
  type OptionSnapshot,
} from "../../../menu/lib/modifiers";
import { toOrderItemOptions } from "../../lib/modifierMapper";
import type {
  CartExtra,
  CartLine,
  CreateOrderRpcArgs,
  LinkMenuExtra,
  LinkMenuItem,
} from "./types";

/**
 * Returns the unit price for a link-menu cart line including any selected modifier options.
 */
export function getLinkCartLineUnitPrice(line: Pick<CartLine, "price" | "opciones">): number {
  if (line.opciones && line.opciones.length > 0) {
    return unitPriceWithOptions(line.price || 0, line.opciones);
  }
  return line.price || 0;
}

/**
 * Calculates the total price for a single cart line:
 * Line total = ((dish price + options) × qty) + Σ(extra price × extra qty)
 */
export function calculateLineTotal(line: CartLine): number {
  const unitPrice = getLinkCartLineUnitPrice(line);
  const dishSubtotalCents = Math.round(unitPrice * 100) * (line.quantity || 0);
  const extrasSubtotalCents = (line.extras || []).reduce(
    (sum, extra) => sum + Math.round((extra.price || 0) * 100) * (extra.quantity || 0),
    0
  );
  return (dishSubtotalCents + extrasSubtotalCents) / 100;
}

/**
 * Calculates the total price for all lines in the cart.
 */
export function calculateCartTotal(cart: CartLine[]): number {
  return cart.reduce((sum, line) => sum + calculateLineTotal(line), 0);
}

/**
 * Calculates the total count of items in the cart (sum of main dish quantities).
 */
export function calculateCartItemCount(cart: CartLine[]): number {
  return cart.reduce((sum, line) => sum + (line.quantity || 0), 0);
}

function areExtrasEqual(a: CartExtra[], b: CartExtra[]): boolean {
  const aFiltered = a.filter((e) => e.quantity > 0).sort((x, y) => x.plato_id - y.plato_id);
  const bFiltered = b.filter((e) => e.quantity > 0).sort((x, y) => x.plato_id - y.plato_id);

  if (aFiltered.length !== bFiltered.length) return false;
  for (let i = 0; i < aFiltered.length; i++) {
    if (
      aFiltered[i].plato_id !== bFiltered[i].plato_id ||
      aFiltered[i].quantity !== bFiltered[i].quantity
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Adds an item with quantity, notes, extras, and optional modifier selections to the cart.
 * If an identical line already exists (same dish, notes, extras, and options), merges quantities.
 */
export function addToCart(
  cart: CartLine[],
  item: {
    plato_id: number;
    name: string;
    price: number;
    quantity?: number;
    notes?: string;
    extras?: CartExtra[];
    opciones?: readonly OptionSnapshot[];
  }
): CartLine[] {
  const quantity = Math.max(1, item.quantity ?? 1);
  const notes = item.notes?.trim() || undefined;
  const extras = (item.extras || []).filter((e) => e.quantity > 0);
  const cleanOptions =
    item.opciones && item.opciones.length > 0
      ? item.opciones.map((entry) => ({ ...entry }))
      : undefined;
  const targetFp = optionsFingerprint(cleanOptions);

  const existingIndex = cart.findIndex(
    (line) =>
      line.plato_id === item.plato_id &&
      (line.notes || "") === (notes || "") &&
      areExtrasEqual(line.extras || [], extras) &&
      optionsFingerprint(line.opciones) === targetFp
  );

  if (existingIndex >= 0) {
    return cart.map((line, idx) =>
      idx === existingIndex
        ? { ...line, quantity: line.quantity + quantity }
        : line
    );
  }

  const newLine: CartLine = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    plato_id: item.plato_id,
    name: item.name,
    price: item.price,
    quantity,
    notes,
    extras,
    ...(cleanOptions !== undefined ? { opciones: cleanOptions } : {}),
  };

  return [...cart, newLine];
}

/**
 * Updates the quantity of a specific cart line by its id.
 * If quantity <= 0, the line is removed from the cart.
 */
export function updateLineQuantity(
  cart: CartLine[],
  lineId: string,
  quantity: number
): CartLine[] {
  if (quantity <= 0) {
    return cart.filter((line) => line.id !== lineId);
  }
  return cart.map((line) =>
    line.id === lineId ? { ...line, quantity } : line
  );
}

/**
 * Removes a specific line from the cart.
 */
export function removeLine(cart: CartLine[], lineId: string): CartLine[] {
  return cart.filter((line) => line.id !== lineId);
}

/**
 * Updates the extras attached to a specific line.
 */
export function updateLineExtras(
  cart: CartLine[],
  lineId: string,
  extras: CartExtra[]
): CartLine[] {
  const filteredExtras = extras.filter((e) => e.quantity > 0);
  return cart.map((line) =>
    line.id === lineId ? { ...line, extras: filteredExtras } : line
  );
}

/**
 * Updates the modifier options attached to a specific line.
 */
export function updateLineOptions(
  cart: CartLine[],
  lineId: string,
  opciones: readonly OptionSnapshot[] | undefined
): CartLine[] {
  const cleanOptions =
    opciones && opciones.length > 0 ? opciones.map((entry) => ({ ...entry })) : undefined;
  return cart.map((line) => {
    if (line.id !== lineId) return line;
    if (!cleanOptions) {
      const { opciones: _removed, ...rest } = line;
      return rest;
    }
    return { ...line, opciones: cleanOptions };
  });
}

/**
 * Updates notes for a specific line.
 */
export function updateLineNotes(
  cart: CartLine[],
  lineId: string,
  notes: string
): CartLine[] {
  const trimmed = notes.trim() || undefined;
  return cart.map((line) =>
    line.id === lineId ? { ...line, notes: trimmed } : line
  );
}

/**
 * Returns an empty cart.
 */
export function clearCart(): CartLine[] {
  return [];
}

/**
 * Builds the RPC arguments payload for `create_order_by_link`.
 * IMPORTANT: NEVER sends prices.
 */
export function buildCreateOrderPayload(
  token: string,
  employeeName: string | null | undefined,
  notes: string | null | undefined,
  cart: CartLine[],
  sessionId: string | null | undefined
): CreateOrderRpcArgs {
  return {
    p_token: token.trim(),
    p_employee_name: employeeName?.trim() || null,
    p_notes: notes?.trim() || null,
    p_items: cart.map((line) => {
      const options = toOrderItemOptions(line.opciones);
      return {
        plato_id: line.plato_id,
        quantity: line.quantity,
        notes: line.notes?.trim() || null,
        extras: (line.extras || [])
          .filter((extra) => extra.quantity > 0)
          .map((extra) => ({
            plato_id: extra.plato_id,
            quantity: extra.quantity,
          })),
        ...(options.length > 0 ? { options } : {}),
      };
    }),
    p_session_id: sessionId?.trim() || null,
  };
}

/**
 * Prunes unavailable dishes, options, or extras from the cart after reloading the menu.
 * Returns the pruned cart along with names of dropped dishes and extras.
 */
export function pruneCart(
  cart: CartLine[],
  availableItems: LinkMenuItem[],
  availableExtras: LinkMenuExtra[]
): {
  prunedCart: CartLine[];
  removedLines: string[];
  removedExtras: string[];
} {
  const availableItemsById = new Map(availableItems.map((item) => [item.plato_id, item]));
  const availableExtraIds = new Set(availableExtras.map((extra) => extra.plato_id));

  const removedLinesSet = new Set<string>();
  const removedExtrasSet = new Set<string>();

  const prunedCart: CartLine[] = [];

  for (const line of cart) {
    const matchedDish = availableItemsById.get(line.plato_id);
    if (!matchedDish) {
      removedLinesSet.add(line.name);
      continue;
    }

    if (line.opciones && line.opciones.length > 0) {
      const availableOptionIds = new Set<string>();
      for (const grp of matchedDish.modifier_groups ?? []) {
        for (const opt of grp.options) {
          if (opt.available) availableOptionIds.add(opt.id);
        }
      }
      const hasInvalidOption = line.opciones.some((opt) => !availableOptionIds.has(opt.option_id));
      if (hasInvalidOption) {
        removedLinesSet.add(line.name);
        continue;
      }
    }

    const validExtras: CartExtra[] = [];
    for (const extra of line.extras || []) {
      if (availableExtraIds.has(extra.plato_id)) {
        validExtras.push(extra);
      } else {
        removedExtrasSet.add(extra.name);
      }
    }

    prunedCart.push({
      ...line,
      extras: validExtras,
    });
  }

  return {
    prunedCart,
    removedLines: Array.from(removedLinesSet),
    removedExtras: Array.from(removedExtrasSet),
  };
}
