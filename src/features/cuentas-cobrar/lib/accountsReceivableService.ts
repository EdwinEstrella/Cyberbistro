import { enqueueLocalWrite, readLocalMirror, getDeviceId } from "../../../shared/lib/localFirst";
import { supabase } from "../../../shared/lib/supabase";
import { splitPayment } from "./invoiceDebts";
import { executeReceivablesCommandLocally } from "../../../shared/lib/receivablesUiAdapter";

/** True on desktop where the SQLite receivables bridge is available. */
function hasSqliteReceivables(): boolean {
  return typeof window !== "undefined" && Boolean(window.electronAPI?.executeReceivablesCommand);
}

export interface PaymentInput {
  tenantId: string;
  sucursalId: string | null;
  usuarioId: string | null;
  cuentaCobrarId: string;
  monto: number;
  metodoPago: "efectivo" | "tarjeta" | "transferencia" | "digital";
  notas?: string;
}

/** Every collection belongs to the open cycle. Cash requires one, because it goes into the drawer. */
async function cashCycleId(
  tenantId: string,
  sucursalId: string | null,
  metodoPago: PaymentInput["metodoPago"]
): Promise<string> {
  const cycles = await readLocalMirror<{
    id: string;
    closed_at: string | null;
    sucursal_id: string | null;
    opened_at: string;
  }>(tenantId, "cierres_operativos");

  const active = cycles
    .filter((c) => !c.closed_at && (c.sucursal_id === sucursalId || !c.sucursal_id))
    .sort((a, b) => b.opened_at.localeCompare(a.opened_at))[0];

  if (!active) {
    if (metodoPago !== "efectivo") return "";
    throw new Error("No hay un ciclo operativo abierto para registrar un pago en efectivo.");
  }
  return active.id;
}

/**
 * Pays a consolidated invoice (one invoice, many orders) with a single payment.
 * The balances are read again from the server, and every piece goes in one insert:
 * either the whole payment is saved or nothing is. The server recomputes each debt.
 */
export async function registrarPagoFactura(
  input: Omit<PaymentInput, "cuentaCobrarId"> & { facturaId: string }
): Promise<void> {
  const { tenantId, sucursalId, usuarioId, facturaId, monto, metodoPago, notas } = input;
  const cycleId = await cashCycleId(tenantId, sucursalId, metodoPago);

  const { data: debts, error } = await supabase
    .from("cuentas_cobrar")
    .select("id, monto_total, monto_pagado, fecha_emision")
    .eq("tenant_id", tenantId)
    .eq("factura_id", facturaId)
    .neq("estado", "anulada");
  if (error) throw new Error(`No se pudo leer la deuda: ${error.message}`);

  const fechaPago = new Date().toISOString();
  const { error: insertError } = await supabase.from("cxc_pagos").insert(
    splitPayment(debts ?? [], monto).map((part) => ({
      id: crypto.randomUUID(),
      tenant_id: tenantId,
      sucursal_id: sucursalId,
      cuenta_cobrar_id: part.cuentaCobrarId,
      monto: part.monto,
      fecha_pago: fechaPago,
      metodo_pago: metodoPago,
      notas: notas || null,
      cycle_id: cycleId || null,
      created_by_auth_user_id: usuarioId,
      created_at: fechaPago,
    }))
  );
  if (insertError) throw new Error(`No se pudo guardar el pago: ${insertError.message}`);
  void window.electronAPI?.triggerSync?.().catch(() => undefined);
}

export async function registrarPagoCxC(input: PaymentInput): Promise<{ pagoId: string }> {
  const { tenantId, sucursalId, usuarioId, cuentaCobrarId, monto, metodoPago, notas } = input;
  
  if (monto <= 0) {
    throw new Error("El monto del pago debe ser mayor a cero.");
  }

  const deviceId = await getDeviceId();
  const pagoId = crypto.randomUUID();
  const fechaPago = new Date().toISOString();

  // 1. Fetch debt details
  const cuentasCobrar = await readLocalMirror<{
    id: string;
    tenant_id: string;
    customer_id: string;
    monto_total: number;
    monto_pagado: number;
    estado: string;
  }>(tenantId, "cuentas_cobrar");

  const debt = cuentasCobrar.find(c => c.id === cuentaCobrarId);
  // On desktop the debt may live only in SQLite (not mirrored to IndexedDB); in
  // that case the SQLite command validates the balance authoritatively below.
  if (!debt && !hasSqliteReceivables()) {
    throw new Error("La cuenta por cobrar no existe.");
  }

  if (debt) {
    const total = Number(debt.monto_total) || 0;
    const pagado = Number(debt.monto_pagado) || 0;
    const balance = Number((total - pagado).toFixed(2));
    if (monto > balance) {
      throw new Error(`El monto del pago (${monto}) excede el balance pendiente (${balance}).`);
    }
  }

  // 2. Active cycle validation for cash payments
  const activeCycleId = await cashCycleId(tenantId, sucursalId, metodoPago);

  // 3. Write the payment. On desktop, SQLite is the local-first engine: the
  // command inserts the cxc_pago and updates the local debt balance, and its
  // outbox pushes ONLY the cxc_pago — the cloud trigger recomputes the debt
  // balance from the sum of payments, so we never send a competing balance
  // update. Falls back to the IndexedDB engine on web or if SQLite rejects it
  // (e.g. the debt has not been pulled into SQLite yet).
  if (hasSqliteReceivables()) {
    try {
      await executeReceivablesCommandLocally({
        type: "receivables.payment.record",
        paymentId: pagoId,
        receivableId: cuentaCobrarId,
        amount: monto,
        paymentMethod: metodoPago,
        sucursalId,
        cycleId: activeCycleId || null,
        notas: notas || null,
        usuarioId,
        fechaPago,
      });
      return { pagoId };
    } catch (error) {
      console.warn("[CxC] SQLite payment path failed, falling back to IndexedDB:", error);
    }
  }

  // 4. IndexedDB fallback. Requires the debt in the mirror to compute the new
  // balance; guarded above so this only runs on web where the mirror is truth.
  if (!debt) {
    throw new Error("La cuenta por cobrar no existe.");
  }
  const total = Number(debt.monto_total) || 0;
  const pagado = Number(debt.monto_pagado) || 0;

  await enqueueLocalWrite({
    tenantId,
    tableName: "cxc_pagos",
    rowId: pagoId,
    op: "insert",
    payload: {
      id: pagoId,
      tenant_id: tenantId,
      sucursal_id: sucursalId,
      cuenta_cobrar_id: cuentaCobrarId,
      monto,
      fecha_pago: fechaPago,
      metodo_pago: metodoPago,
      notas: notas || null,
      cycle_id: activeCycleId || null,
      created_by_auth_user_id: usuarioId,
      created_at: fechaPago,
    },
    deviceId,
  });

  const nuevoPagado = Number((pagado + monto).toFixed(2));
  const nuevoEstado = nuevoPagado >= total ? "pagada" : "parcial";

  await enqueueLocalWrite({
    tenantId,
    tableName: "cuentas_cobrar",
    rowId: cuentaCobrarId,
    op: "update",
    payload: {
      monto_pagado: nuevoPagado,
      estado: nuevoEstado,
      updated_at: new Date().toISOString(),
    },
    deviceId,
  });

  return { pagoId };
}
