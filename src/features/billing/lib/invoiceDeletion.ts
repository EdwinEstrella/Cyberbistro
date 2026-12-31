import { supabase } from "../../../shared/lib/supabase";
import { deleteLocalConsumo, readLocalConsumos } from "../../../shared/lib/ordersLocal";
import { deleteLocalInvoice } from "./invoicesLocal";

export const ECF_DELETE_BLOCKED_MESSAGE =
  "Esta factura es un comprobante electrónico (e-CF) y no se puede eliminar. Para anularla, emite una nota de crédito desde Notas de crédito.";

interface InvoiceDeletionFields {
  ncf?: string | null;
  fiscal_mode?: string | null;
}

/**
 * True when the invoice carries (or will carry) an e-CF: it was reported to the
 * DGII, so it can only be reversed with a credit note, never hard-deleted.
 */
export function isEcfInvoice(invoice: InvoiceDeletionFields & { estado?: string | null }, hasEcfDocument = false): boolean {
  if (hasEcfDocument) return true;
  if (invoice.fiscal_mode === "dgii_ecf") return true;
  return /^E\d{2}/i.test(String(invoice.ncf ?? "").trim());
}

export const DEBT_WITH_PAYMENTS_MESSAGE =
  "Esta venta a crédito ya tiene pagos del cliente y no se puede eliminar: se perdería el registro de ese dinero.";

/**
 * Deletes a sale with everything it left behind: its order lines and the customer's debt.
 * The invoice goes first. If the server refuses it, nothing else has been touched yet.
 */
export async function deleteSale(tenantId: string, invoiceId: string): Promise<void> {
  const { data: debts, error: debtError } = await supabase
    .from("cuentas_cobrar")
    .select("id, monto_pagado")
    .eq("tenant_id", tenantId)
    .eq("factura_id", invoiceId);
  if (debtError) throw new Error(debtError.message);
  if ((debts ?? []).some((debt) => Number(debt.monto_pagado) > 0)) throw new Error(DEBT_WITH_PAYMENTS_MESSAGE);

  // Desktop computers that still work on local data: SQLite is the source and syncs the deletion.
  if (typeof window !== "undefined" && window.electronAPI?.deleteInvoiceLocal) {
    const lines = (await readLocalConsumos(tenantId)).filter((line) => line.factura_id === invoiceId);
    await deleteLocalInvoice(tenantId, invoiceId);
    await Promise.all(lines.map((line) => deleteLocalConsumo(tenantId, String(line.id))));
  } else {
    // Deleting the invoice clears factura_id on its lines, so they are looked up before.
    const { data: lines, error: linesError } = await supabase
      .from("consumos")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("factura_id", invoiceId);
    if (linesError) throw new Error(linesError.message);

    const { data: deleted, error } = await supabase
      .from("facturas")
      .delete()
      .eq("tenant_id", tenantId)
      .eq("id", invoiceId)
      .select("id");
    if (error) throw new Error(error.message);
    if (!deleted?.length) throw new Error("Solo un administrador puede eliminar facturas.");

    if (lines?.length) {
      const { error: consumosError } = await supabase
        .from("consumos")
        .delete()
        .eq("tenant_id", tenantId)
        .in("id", lines.map((line) => line.id));
      if (consumosError) throw new Error(`La factura se eliminó, pero no sus platos: ${consumosError.message}`);
    }
  }

  if (debts?.length) {
    const { error } = await supabase
      .from("cuentas_cobrar")
      .delete()
      .eq("tenant_id", tenantId)
      .in("id", debts.map((debt) => debt.id));
    if (error) throw new Error(`La factura se eliminó, pero la deuda del cliente no: ${error.message}`);
  }
}
