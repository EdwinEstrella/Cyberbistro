/**
 * A company cut issues ONE invoice for many orders, but each order keeps its own debt row.
 * These helpers present those rows as a single debt and split its payments back into them.
 */
export interface DebtRow {
  id: string;
  tenant_id: string;
  sucursal_id: string | null;
  factura_id: string | null;
  customer_id: string;
  monto_total: number;
  monto_pagado: number;
  fecha_emision: string;
  fecha_vencimiento: string;
  estado: "pendiente" | "parcial" | "pagada" | "anulada";
  observacion: string | null;
}

export type InvoiceDebt<T extends DebtRow = DebtRow> = T & {
  /** The debt rows behind this line; more than one only for a consolidated invoice. */
  partes: T[];
};

const cents = (value: number) => Math.round((Number(value) || 0) * 100);
const earliest = (values: string[]) => values.reduce((a, b) => (a < b ? a : b));

/** One line per invoice. Cancelled debts are dropped: nobody owes them. */
export function groupDebtsByInvoice<T extends DebtRow>(rows: T[]): InvoiceDebt<T>[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    if (row.estado === "anulada") continue;
    const key = row.factura_id ? `factura:${row.factura_id}` : row.id;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  return [...groups.values()].map((partes) => {
    if (partes.length === 1) return { ...partes[0], partes };
    const total = partes.reduce((sum, p) => sum + cents(p.monto_total), 0);
    const paid = partes.reduce((sum, p) => sum + cents(p.monto_pagado), 0);
    return {
      ...partes[0],
      monto_total: total / 100,
      monto_pagado: paid / 100,
      estado: paid >= total ? "pagada" : paid > 0 ? "parcial" : "pendiente",
      fecha_emision: earliest(partes.map((p) => p.fecha_emision)),
      fecha_vencimiento: earliest(partes.map((p) => p.fecha_vencimiento)),
      observacion: `Factura única de ${partes.length} pedidos`,
      partes,
    };
  });
}

/** Splits one payment over the debts, oldest first. Throws when it exceeds what is owed. */
export function splitPayment(
  debts: Pick<DebtRow, "id" | "monto_total" | "monto_pagado" | "fecha_emision">[],
  amount: number
): { cuentaCobrarId: string; monto: number }[] {
  let left = cents(amount);
  if (left <= 0) throw new Error("El monto del pago debe ser mayor a cero.");

  const owed = debts.reduce((sum, d) => sum + Math.max(0, cents(d.monto_total) - cents(d.monto_pagado)), 0);
  if (left > owed) {
    throw new Error(`El monto del pago (${left / 100}) excede el balance pendiente (${owed / 100}).`);
  }

  const parts: { cuentaCobrarId: string; monto: number }[] = [];
  for (const debt of [...debts].sort((a, b) => a.fecha_emision.localeCompare(b.fecha_emision))) {
    const take = Math.min(left, cents(debt.monto_total) - cents(debt.monto_pagado));
    if (take <= 0) continue;
    parts.push({ cuentaCobrarId: debt.id, monto: take / 100 });
    left -= take;
  }
  return parts;
}

/** Shows as one payment the pieces a single payment of a consolidated invoice was split into. */
export function groupPayments<
  T extends { cuenta_cobrar_id: string; monto: number; fecha_pago: string; metodo_pago: string },
>(payments: T[], invoiceOf: (cuentaCobrarId: string) => string | null | undefined): T[] {
  const groups = new Map<string, T>();
  payments.forEach((payment, index) => {
    const invoice = invoiceOf(payment.cuenta_cobrar_id);
    const key = invoice ? `${invoice}|${payment.fecha_pago}|${payment.metodo_pago}` : `#${index}`;
    const found = groups.get(key);
    groups.set(key, found ? { ...found, monto: (cents(found.monto) + cents(payment.monto)) / 100 } : payment);
  });
  return [...groups.values()];
}
