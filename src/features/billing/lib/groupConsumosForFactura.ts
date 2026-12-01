import {
  formatOptionsSummary,
  optionsFingerprint,
  parseOptionSnapshot,
  type OptionSnapshot,
} from "../../menu/lib/modifiers";

export interface FacturaConsumoInput {
  plato_id: number | null;
  nombre: string;
  categoria?: string | null;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  opciones?: unknown;
}

export interface FacturaGroupedItem {
  plato_id: number | null;
  nombre: string;
  categoria: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  opciones?: OptionSnapshot[];
  descripcion?: string;
}

/**
 * Groups consumos into factura line items using `plato_id | optionsFingerprint | precio_unitario`.
 * Same dish with different modifier options or unit prices stays on separate lines;
 * identical dish + options + unit price merges quantities and subtotals.
 */
export function groupConsumosForFactura(
  consumos: readonly FacturaConsumoInput[],
  categoriaPorPlato?: ReadonlyMap<number, string>,
): FacturaGroupedItem[] {
  const grouped = new Map<string, FacturaGroupedItem>();

  for (const consumo of consumos) {
    const opciones = parseOptionSnapshot(consumo.opciones);
    const fingerprint = optionsFingerprint(opciones);
    const unitPrice = Number(consumo.precio_unitario);
    const idPart =
      consumo.plato_id != null
        ? String(consumo.plato_id)
        : `null:${consumo.nombre.trim().toLowerCase()}`;
    const key = `${idPart}|${fingerprint}|${unitPrice}`;

    const existing = grouped.get(key);
    if (!existing) {
      const categoriaFromMap =
        consumo.plato_id != null ? categoriaPorPlato?.get(consumo.plato_id) : undefined;
      const categoria = consumo.categoria?.trim() || categoriaFromMap || "General";
      const summary = formatOptionsSummary(opciones);

      const entry: FacturaGroupedItem = {
        plato_id: consumo.plato_id,
        nombre: consumo.nombre,
        categoria,
        cantidad: Number(consumo.cantidad),
        precio_unitario: unitPrice,
        subtotal: Math.round(Number(consumo.subtotal) * 100) / 100,
      };
      if (opciones.length > 0) {
        entry.opciones = opciones;
        entry.descripcion = summary;
      }
      grouped.set(key, entry);
    } else {
      existing.cantidad += Number(consumo.cantidad);
      existing.subtotal =
        Math.round((existing.subtotal + Number(consumo.subtotal)) * 100) / 100;
    }
  }

  return Array.from(grouped.values());
}
