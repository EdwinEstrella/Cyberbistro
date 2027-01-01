import type { PendingOrder } from "../../features/pedidos/lib/pendingOrders";
import type { ServiceAlert } from "../../features/tables/lib/serviceAlerts";

export interface AttentionNotice {
  id: string;
  kind: "order" | "bill";
  title: string;
  detail: string;
  mesaNumero: number | null;
}

/** A bill request nobody attended in this time is from a finished visit. */
const BILL_MAX_AGE_MS = 3 * 60 * 60 * 1000;

export interface BuildAttentionNoticesInput {
  orders: readonly PendingOrder[];
  /** Order already shown on the Venta card, so it is not announced twice. */
  orderOnCardId: string | null;
  alerts: readonly ServiceAlert[];
  sucursalId: string;
  dismissedIds: ReadonlySet<string>;
  now: number;
  describeOrder: (pending: PendingOrder) => string;
}

/** What the register must not miss: new digital orders and tables asking for the bill. */
export function buildAttentionNotices(input: BuildAttentionNoticesInput): AttentionNotice[] {
  const bills = input.alerts
    .filter(
      (alert) =>
        alert.kind === "bill" &&
        (alert.sucursalId === null || alert.sucursalId === input.sucursalId) &&
        input.now - Date.parse(alert.createdAt) < BILL_MAX_AGE_MS
    )
    .map((alert): AttentionNotice => ({
      id: alert.id,
      kind: "bill",
      title: `Mesa ${alert.mesaNumero} pide la cuenta`,
      detail: "Toca para cobrarla",
      mesaNumero: alert.mesaNumero,
    }));

  const orders = input.orders
    .filter(({ order }) => order.id !== input.orderOnCardId)
    .map((pending): AttentionNotice => ({
      id: pending.order.id,
      kind: "order",
      title: `Pedido nuevo${pending.order.numero_pedido ? ` #${pending.order.numero_pedido}` : ""}`,
      detail: input.describeOrder(pending),
      mesaNumero: null,
    }));

  return [...bills, ...orders].filter((notice) => !input.dismissedIds.has(notice.id));
}

const MAX_REMEMBERED = 200;
const storageKey = (tenantId: string) => `cloudix:attention-dismissed:${tenantId}`;

/** Notices closed with the X stay closed on this computer after changing screen or restarting. */
export function readDismissed(tenantId: string): Set<string> {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(storageKey(tenantId)) ?? "[]");
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

export function saveDismissed(tenantId: string, ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(storageKey(tenantId), JSON.stringify([...ids].slice(-MAX_REMEMBERED)));
  } catch {
    // Storage full or blocked: the notice is still closed until the app restarts.
  }
}
