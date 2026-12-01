import {
  optionsFingerprint,
  unitPriceWithOptions,
  type ModifierGroup,
  type OptionSnapshot,
} from "../../menu/lib/modifiers";
import type { OrderCartLine, OrderCartPlato } from "./orderWrites";

export interface PosCartLine<TPlato extends OrderCartPlato = OrderCartPlato>
  extends OrderCartLine<TPlato> {
  lineId: string;
  plato: TPlato;
  cantidad: number;
  opciones: OptionSnapshot[];
  unitPrice: number;
  nota?: string;
}

export interface AddCartLineInput<TPlato extends OrderCartPlato> {
  plato: TPlato;
  cantidad?: number;
  opciones?: OptionSnapshot[];
  unitPrice?: number;
  nota?: string;
}

export interface UpdateCartLineInput {
  cantidad?: number;
  opciones: OptionSnapshot[];
  unitPrice?: number;
  nota?: string;
}

export type DishTapAction<TPlato extends OrderCartPlato> =
  | { type: "open_picker"; plato: TPlato; groups: ModifierGroup[] }
  | { type: "add_direct"; plato: TPlato };

/**
 * Resolves whether tapping a dish card in POS should open the modifier picker
 * or perform a one-tap direct add to the cart.
 */
export function resolveDishTapAction<TPlato extends OrderCartPlato>(
  plato: TPlato,
  groups: ModifierGroup[],
): DishTapAction<TPlato> {
  if (groups.length > 0) {
    return { type: "open_picker", plato, groups };
  }
  return { type: "add_direct", plato };
}

/**
 * Produces the merge identity for a cart line: identical dish + identical
 * option fingerprint + identical trimmed note merge quantities.
 */
export function cartLineMergeKey(
  platoId: number,
  opciones: readonly OptionSnapshot[] | null | undefined,
  nota?: string,
): string {
  const fp = optionsFingerprint(opciones);
  const normalizedNote = (nota ?? "").trim();
  return `${platoId}::${fp}::${normalizedNote}`;
}

function normalizeNote(nota?: string): string | undefined {
  const trimmed = nota?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * Adds a line to the cart, merging quantities when an existing line has the
 * same dish, options fingerprint, and note; otherwise appends a new line.
 */
export function addCartLine<TPlato extends OrderCartPlato>(
  cart: readonly PosCartLine<TPlato>[],
  input: AddCartLineInput<TPlato>,
  newLineId: () => string = () => crypto.randomUUID(),
): PosCartLine<TPlato>[] {
  const qtyToAdd = Math.max(1, Math.floor(input.cantidad ?? 1));
  const opciones = input.opciones ?? [];
  const unitPrice = input.unitPrice ?? unitPriceWithOptions(input.plato.precio, opciones);
  const nota = normalizeNote(input.nota);
  const targetKey = cartLineMergeKey(input.plato.id, opciones, nota);

  const existing = cart.find(
    (line) => cartLineMergeKey(line.plato.id, line.opciones, line.nota) === targetKey,
  );

  if (existing) {
    return cart.map((line) =>
      line.lineId === existing.lineId
        ? { ...line, cantidad: line.cantidad + qtyToAdd }
        : line,
    );
  }

  const nextLine: PosCartLine<TPlato> = {
    lineId: newLineId(),
    plato: input.plato,
    cantidad: qtyToAdd,
    opciones,
    unitPrice,
    ...(nota ? { nota } : {}),
  };

  return [...cart, nextLine];
}

/**
 * Updates an existing cart line (e.g. from modifier picker edit mode).
 * If the updated line's fingerprint + note matches another existing line for the
 * same dish, merges quantities into that line and removes the edited duplicate.
 */
export function updateCartLine<TPlato extends OrderCartPlato>(
  cart: readonly PosCartLine<TPlato>[],
  lineId: string,
  input: UpdateCartLineInput,
): PosCartLine<TPlato>[] {
  const target = cart.find((line) => line.lineId === lineId);
  if (!target) return [...cart];

  const nextQty = Math.max(1, Math.floor(input.cantidad ?? target.cantidad));
  const nextOpciones = input.opciones;
  const nextUnitPrice =
    input.unitPrice ?? unitPriceWithOptions(target.plato.precio, nextOpciones);
  const nextNota = normalizeNote(input.nota);
  const targetKey = cartLineMergeKey(target.plato.id, nextOpciones, nextNota);

  const matchingSibling = cart.find(
    (line) =>
      line.lineId !== lineId &&
      cartLineMergeKey(line.plato.id, line.opciones, line.nota) === targetKey,
  );

  if (matchingSibling) {
    return cart
      .filter((line) => line.lineId !== lineId)
      .map((line) =>
        line.lineId === matchingSibling.lineId
          ? { ...line, cantidad: line.cantidad + nextQty }
          : line,
      );
  }

  return cart.map((line) => {
    if (line.lineId !== lineId) return line;
    const updated: PosCartLine<TPlato> = {
      lineId: line.lineId,
      plato: line.plato,
      cantidad: nextQty,
      opciones: nextOpciones,
      unitPrice: nextUnitPrice,
      ...(nextNota ? { nota: nextNota } : {}),
    };
    return updated;
  });
}

export function changeCartLineQty<TPlato extends OrderCartPlato>(
  cart: readonly PosCartLine<TPlato>[],
  lineId: string,
  delta: number,
): PosCartLine<TPlato>[] {
  return cart
    .map((line) =>
      line.lineId === lineId ? { ...line, cantidad: line.cantidad + delta } : line,
    )
    .filter((line) => line.cantidad > 0);
}

export function removeCartLine<TPlato extends OrderCartPlato>(
  cart: readonly PosCartLine<TPlato>[],
  lineId: string,
): PosCartLine<TPlato>[] {
  return cart.filter((line) => line.lineId !== lineId);
}

export function getCartSubtotal<TPlato extends OrderCartPlato>(
  cart: readonly PosCartLine<TPlato>[],
): number {
  let totalCents = 0;
  for (const line of cart) {
    totalCents += Math.round(line.unitPrice * 100) * line.cantidad;
  }
  return totalCents / 100;
}

export function getCartItemCount<TPlato extends OrderCartPlato>(
  cart: readonly PosCartLine<TPlato>[],
): number {
  let count = 0;
  for (const line of cart) {
    count += line.cantidad;
  }
  return count;
}

export function getDishCountInCart<TPlato extends OrderCartPlato>(
  cart: readonly PosCartLine<TPlato>[],
  platoId: number,
): number {
  let count = 0;
  for (const line of cart) {
    if (line.plato.id === platoId) {
      count += line.cantidad;
    }
  }
  return count;
}
