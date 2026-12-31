import { isSaleInvoice } from "../../../shared/lib/invoiceKind";

export interface CycleSaleInvoice {
  estado?: string | null;
  credit_note_of?: string | null;
  metodo_pago?: string | null;
  subtotal: number;
  itbis: number;
  propina?: number | null;
  total: number;
}

export interface CycleCxcPayment {
  metodo_pago?: string | null;
  monto: number;
}

/**
 * Sales summary of a cash cycle, the same one for the screen and the printed report.
 * Only money that came in counts as collected: paid invoices plus what credit customers paid.
 * A credit sale (pendiente) is reported apart, and counted when it is collected. Credit notes (E34)
 * reverse a sale and the refund is booked as an expense, so they never count as a sale.
 */
export function summarizeCycleSales<T extends CycleSaleInvoice>(facturas: T[], cxcPagos: CycleCxcPayment[]) {
  const sales = facturas.filter((f) => isSaleInvoice(f) && f.estado === "pagada");
  const credit = facturas.filter((f) => isSaleInvoice(f) && f.estado === "pendiente");
  const totalFacturas = sales.reduce((s, f) => s + Number(f.total), 0);
  const subtotal = sales.reduce((s, f) => s + Number(f.subtotal), 0);
  const itbis = sales.reduce((s, f) => s + Number(f.itbis), 0);
  const propina = sales.reduce((s, f) => s + Number(f.propina ?? 0), 0);
  const totalCxc = cxcPagos.reduce((s, p) => s + Number(p.monto), 0);

  const byMethod = new Map<string, { cantidad: number; total: number }>();
  for (const f of sales) {
    const k = f.metodo_pago || "otro";
    const cur = byMethod.get(k) ?? { cantidad: 0, total: 0 };
    cur.cantidad += 1;
    cur.total += Number(f.total);
    byMethod.set(k, cur);
  }
  for (const p of cxcPagos) {
    const k = p.metodo_pago || "otro";
    const cur = byMethod.get(k) ?? { cantidad: 0, total: 0 };
    cur.cantidad += 1;
    cur.total += Number(p.monto);
    byMethod.set(k, cur);
  }
  return {
    cantidadVentas: sales.length + credit.length,
    totalCredito: credit.reduce((s, f) => s + Number(f.total), 0),
    totalPagado: totalFacturas + totalCxc,
    subtotalPagado: subtotal,
    itbisPagado: itbis,
    propinaPagado: propina,
    porMetodo: [...byMethod.entries()].map(([metodo, v]) => ({ metodo, ...v })).sort((a, b) => b.total - a.total),
  };
}
