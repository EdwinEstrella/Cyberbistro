import { unitPriceWithOptions, type OptionSnapshot } from "../../menu/lib/modifiers";

/**
 * Pure builders for the "enviar a cocina" write set, extracted from the POS
 * component so every branch (kitchen / direct / mixed) is unit-testable without
 * React, the printer, or the network. The component only wires these to the
 * SQLite local-first save functions and to the panel refresh.
 */

export interface OrderCartPlato {
  id: number;
  nombre: string;
  precio: number;
  categoria: string;
  /** false = served directly (no kitchen ticket); anything else goes to the kitchen. */
  va_a_cocina: boolean;
}

export interface OrderCartLine<TPlato extends OrderCartPlato = OrderCartPlato> {
  lineId?: string;
  plato: TPlato;
  cantidad: number;
  opciones?: OptionSnapshot[];
  unitPrice?: number;
  nota?: string;
}

export interface OrderWriteContext {
  tenantId: string;
  sucursalId: string;
  mesaNumero: number;
  userId: string | null;
  /** Raw order notes; trimmed here, empty becomes null. */
  notes: string;
  /** When false, no kitchen comanda is created and all lines become direct consumos. Defaults to true. */
  kitchenEnabled?: boolean;
  /** Injectable for deterministic tests; defaults to crypto.randomUUID(). */
  newId?: () => string;
  /** Injectable for deterministic tests; defaults to new Date().toISOString(). */
  now?: () => string;
}

export interface OrderWrites {
  /** The kitchen comanda to persist and print, or null when nothing goes to the kitchen. */
  comanda: Record<string, unknown> | null;
  comandaId: string | null;
  /** One consumo per cart line (kitchen + direct), in cart order. */
  consumos: Array<Record<string, unknown>>;
}

function resolveLinePricing(line: OrderCartLine): {
  opciones: OptionSnapshot[] | null;
  unitPrice: number;
  subtotal: number;
  lineNota: string | undefined;
} {
  const opciones = line.opciones && line.opciones.length > 0 ? line.opciones : null;
  const unitPrice =
    line.unitPrice ??
    (opciones ? unitPriceWithOptions(line.plato.precio, opciones) : line.plato.precio);
  const subtotal = (Math.round(unitPrice * 100) * line.cantidad) / 100;
  const trimmedNote = line.nota?.trim();
  return {
    opciones,
    unitPrice,
    subtotal,
    lineNota: trimmedNote ? trimmedNote : undefined,
  };
}

/**
 * Splits cart lines by destination. When kitchenEnabled is false, no items go to
 * kitchen and all lines are treated as direct. Defaults to true (fail safe).
 */
export function splitCartByDestination<TLine extends OrderCartLine>(
  cart: readonly TLine[],
  kitchenEnabled: boolean = true
): {
  kitchenItems: TLine[];
  directItems: TLine[];
} {
  if (kitchenEnabled === false) {
    return {
      kitchenItems: [],
      directItems: [...cart],
    };
  }
  return {
    kitchenItems: cart.filter((i) => i.plato.va_a_cocina !== false),
    directItems: cart.filter((i) => i.plato.va_a_cocina === false),
  };
}

/**
 * Builds the comanda (kitchen only) and the consumos for every cart line.
 * Kitchen lines link to the comanda (estado "enviado_cocina"); direct lines are
 * unlinked and already "entregado". Behaviour mirrors the previous inline code.
 */
export function buildOrderWrites(cart: readonly OrderCartLine[], ctx: OrderWriteContext): OrderWrites {
  const newId = ctx.newId ?? (() => crypto.randomUUID());
  const now = ctx.now ?? (() => new Date().toISOString());
  const { kitchenItems, directItems } = splitCartByDestination(cart, ctx.kitchenEnabled ?? true);

  let comanda: Record<string, unknown> | null = null;
  let comandaId: string | null = null;

  if (kitchenItems.length > 0) {
    comandaId = newId();
    comanda = {
      id: comandaId,
      mesa_numero: ctx.mesaNumero,
      estado: "pendiente",
      items: kitchenItems.map((i) => {
        const { opciones, unitPrice, lineNota } = resolveLinePricing(i);
        return {
          nombre: i.plato.nombre,
          categoria: i.plato.categoria || "General",
          cantidad: i.cantidad,
          precio: unitPrice,
          ...(opciones ? { opciones } : {}),
          ...(lineNota ? { notas: lineNota } : {}),
        };
      }),
      notas: ctx.notes.trim() || null,
      tenant_id: ctx.tenantId,
      sucursal_id: ctx.sucursalId,
      creado_por: ctx.userId,
      created_at: now(),
      updated_at: now(),
    };
  }

  const consumos: Array<Record<string, unknown>> = [
    ...kitchenItems.map((i) => {
      const { opciones, unitPrice, subtotal } = resolveLinePricing(i);
      return {
        id: newId(),
        mesa_numero: ctx.mesaNumero,
        tenant_id: ctx.tenantId,
        sucursal_id: ctx.sucursalId,
        comanda_id: comandaId,
        plato_id: i.plato.id,
        nombre: i.plato.nombre,
        cantidad: i.cantidad,
        precio_unitario: unitPrice,
        subtotal,
        opciones,
        tipo: "cocina" as const,
        estado: "enviado_cocina" as const,
        created_by_auth_user_id: ctx.userId,
        created_at: now(),
        updated_at: now(),
      };
    }),
    ...directItems.map((i) => {
      const { opciones, unitPrice, subtotal } = resolveLinePricing(i);
      return {
        id: newId(),
        mesa_numero: ctx.mesaNumero,
        tenant_id: ctx.tenantId,
        sucursal_id: ctx.sucursalId,
        comanda_id: null,
        plato_id: i.plato.id,
        nombre: i.plato.nombre,
        cantidad: i.cantidad,
        precio_unitario: unitPrice,
        subtotal,
        opciones,
        tipo: "directo" as const,
        estado: "entregado" as const,
        created_by_auth_user_id: ctx.userId,
        created_at: now(),
        updated_at: now(),
      };
    }),
  ];

  return { comanda, comandaId, consumos };
}

export interface OrderWriteDeps {
  saveComanda: (tenantId: string, payload: Record<string, unknown>) => Promise<void>;
  saveConsumo: (tenantId: string, payload: Record<string, unknown>) => Promise<void>;
}

/**
 * Persists the order through the SQLite local-first path (the injected saves),
 * comanda first so the consumo → comanda foreign key resolves. This is the only
 * write path: there is no IndexedDB fallback here.
 */
export async function persistOrderWrites(
  deps: OrderWriteDeps,
  tenantId: string,
  writes: OrderWrites,
): Promise<void> {
  if (writes.comanda) {
    await deps.saveComanda(tenantId, writes.comanda);
  }
  for (const consumo of writes.consumos) {
    await deps.saveConsumo(tenantId, consumo);
  }
}
