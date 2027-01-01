import type { LocalFirstWrite } from "../../../shared/lib/localFirst";

const CREDIT_DAYS = 30;

export interface CreditSaleInput {
  tenantId: string;
  sucursalId: string | null;
  facturaId: string;
  customerId: string;
  total: number;
  /** Cash the customer hands over at the time of the sale; 0 when nothing is paid. */
  initialPayment: number;
  /** Open cycle that receives that cash; required when there is an initial payment. */
  cycleId: string | null;
  nowIso: string;
  observacion: string;
  deviceId: string;
}

/**
 * The debt of a sale on credit, plus the down payment as its first collection.
 *
 * The server recomputes the paid amount from the SUM of cxc_pagos, so a down payment without its own
 * row would vanish from the balance at the next collection. It carries the cycle because the invoice
 * itself counts as credit, not cash: this row is the only thing that puts the money in the drawer.
 */
export function buildCreditSaleWrites(input: CreditSaleInput): LocalFirstWrite[] {
  const { tenantId, sucursalId, nowIso, deviceId, initialPayment } = input;
  if (initialPayment > 0 && !input.cycleId) {
    throw new Error("No se pudo comprobar la caja abierta para registrar el abono. Inténtalo de nuevo.");
  }
  const cuentaId = crypto.randomUUID();
  const dueDate = new Date(nowIso);
  dueDate.setDate(dueDate.getDate() + CREDIT_DAYS);
  const writes: LocalFirstWrite[] = [{
    tenantId,
    tableName: "cuentas_cobrar",
    rowId: cuentaId,
    op: "insert",
    payload: {
      id: cuentaId,
      tenant_id: tenantId,
      sucursal_id: sucursalId,
      factura_id: input.facturaId,
      customer_id: input.customerId,
      monto_total: input.total,
      monto_pagado: initialPayment,
      fecha_emision: nowIso,
      fecha_vencimiento: dueDate.toISOString(),
      estado: "pendiente",
      observacion: input.observacion,
      created_at: nowIso,
      updated_at: nowIso,
    },
    deviceId,
  }];
  if (initialPayment > 0) {
    const pagoId = crypto.randomUUID();
    writes.push({
      tenantId,
      tableName: "cxc_pagos",
      rowId: pagoId,
      op: "insert",
      payload: {
        id: pagoId,
        tenant_id: tenantId,
        sucursal_id: sucursalId,
        cuenta_cobrar_id: cuentaId,
        monto: initialPayment,
        metodo_pago: "efectivo",
        fecha_pago: nowIso,
        cycle_id: input.cycleId,
        created_by_auth_user_id: null,
        notas: "Adelanto inicial recibido con la factura",
        created_at: nowIso,
      },
      deviceId,
    });
  }
  return writes;
}
