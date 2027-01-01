import type { LocalFirstWrite } from "./localFirst";
import { enqueueThermalPrint, type PrintThermalResult } from "./thermalPrint";
import { buildEcfDocumentPayloadForServer, buildFiscalOutboxPayloadForServer } from "./fiscalSyncPayload";
import { isCloudAvailabilityFailure } from "./cloudAvailability";
import { supabase } from "./supabase";

export type CheckoutErrorCode =
  | "already_paid"
  | "items_changed"
  | "order_not_chargeable"
  | "number_taken"
  | "not_deployed"
  | "unconfirmed"
  | "rejected";

export class CheckoutError extends Error {
  constructor(readonly code: CheckoutErrorCode, message: string) {
    super(message);
    this.name = "CheckoutError";
  }
}

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 600;

function toServerPayload(write: LocalFirstWrite): Record<string, unknown> | null {
  if (!write.payload) return null;
  if (write.tableName === "ecf_documents") return buildEcfDocumentPayloadForServer(write.payload).payload;
  if (write.tableName === "fiscal_outbox") return buildFiscalOutboxPayloadForServer(write.payload).payload;
  return write.payload;
}

function toCheckoutError(error: { message?: string; code?: string }): CheckoutError {
  const message = error.message ?? "";
  if (message.includes("CHECKOUT_ALREADY_PAID")) {
    return new CheckoutError("already_paid", "Esta cuenta ya fue cobrada en otro dispositivo. No se emitió otra factura.");
  }
  if (message.includes("CHECKOUT_ITEMS_CHANGED")) {
    return new CheckoutError("items_changed", "La cuenta cambió mientras cobrabas. Revisa el total actualizado y vuelve a cobrar.");
  }
  if (message.includes("CHECKOUT_ORDER_NOT_CHARGEABLE")) {
    return new CheckoutError("order_not_chargeable", "Este pedido fue cancelado o ya no se puede cobrar. Revísalo en Pedidos.");
  }
  if (message.includes("CHECKOUT_NUMBER_TAKEN")) {
    return new CheckoutError("number_taken", "Ese número de factura ya existe. Vuelve a cobrar para recibir uno nuevo.");
  }
  if (error.code === "PGRST202") {
    return new CheckoutError("not_deployed", "El servidor todavía no tiene la función de cobro. Contacta a soporte.");
  }
  return new CheckoutError("rejected", message || "El servidor rechazó el cobro.");
}

/**
 * Commits the sale in one database transaction. A lost response is retried with the same invoice
 * ids, which the server recognises, so a retry can never charge twice.
 */
async function commitOnServer(writes: readonly LocalFirstWrite[]): Promise<void> {
  const args = {
    p_tenant_id: writes[0].tenantId,
    p_writes: writes.map((write) => ({
      table: write.tableName,
      op: write.op,
      id: write.rowId,
      payload: toServerPayload(write),
    })),
  };
  for (let attempt = 1; ; attempt++) {
    const { error } = await supabase.rpc("cloudix_commit_checkout", args);
    if (!error) return;
    if (!isCloudAvailabilityFailure(error)) throw toCheckoutError(error);
    if (attempt >= MAX_ATTEMPTS) {
      throw new CheckoutError(
        "unconfirmed",
        "No se pudo confirmar el cobro por un problema de conexión. Revisa en Facturación si la factura se creó antes de volver a cobrar.",
      );
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
  }
}

export async function commitCheckout(args: {
  writes: readonly LocalFirstWrite[];
  prints: ReadonlyArray<{ id: string; label: string; print: () => Promise<PrintThermalResult> }>;
}): Promise<void> {
  const tenantIds = new Set(args.writes.map((write) => write.tenantId));
  if (tenantIds.size !== 1) throw new Error("Checkout must contain writes for exactly one tenant.");

  const desktopCommit = typeof window !== "undefined" ? window.electronAPI?.commitCheckout : undefined;
  if (desktopCommit) {
    await desktopCommit({ tenantId: args.writes[0].tenantId, writes: [...args.writes] });
  } else {
    await commitOnServer(args.writes);
  }
  for (const print of args.prints) enqueueThermalPrint(print);
}
