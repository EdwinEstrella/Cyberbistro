import { AlertTriangle, BellRing } from "lucide-react";
import {
  computeActiveTotal,
  extractOrderLinkInfo,
  formatCurrencyDOP,
  formatOrderItemOptionsSummary,
  getActiveItems,
  groupOrderItems,
} from "../lib/orderItems";
import { isHomeDeliveryOrder } from "../lib/comandaLines";
import type { PendingOrder } from "../lib/pendingOrders";

interface IncomingOrderCardProps {
  pending: PendingOrder;
  waitingCount: number;
  accepting: boolean;
  onAccept: () => void;
  onLater: () => void;
  onOpenPedidos?: () => void;
}

export function orderDestination({ order }: PendingOrder): string {
  if (order.order_type === "company") return extractOrderLinkInfo(order).companyName || "Empresa";
  if (order.order_type === "in_store" && order.mesa_numero !== null) return `Mesa ${order.mesa_numero}`;
  return isHomeDeliveryOrder(order) ? "Domicilio" : "Para llevar";
}

export function IncomingOrderCard(props: IncomingOrderCardProps) {
  const { pending, waitingCount, accepting, onAccept, onLater, onOpenPedidos } = props;
  const { order, items, overCreditLimit } = pending;
  const activeItems = getActiveItems(items);

  return (
    <section
      role="status"
      aria-label="Pedido digital nuevo"
      className="flex max-h-[70vh] flex-col rounded-2xl border-2 border-primary bg-card p-4 text-foreground shadow-2xl"
    >
      <header className="flex items-start gap-3">
        <BellRing className="mt-1 size-5 shrink-0 text-primary" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-bold">
            Pedido nuevo{order.numero_pedido ? ` #${order.numero_pedido}` : ""} · {orderDestination(pending)}
          </p>
          <p className="truncate text-sm text-muted-foreground">
            {order.employee_name || order.customer_name}
            {order.customer_phone ? ` · ${order.customer_phone}` : ""}
          </p>
        </div>
        <strong className="shrink-0">{formatCurrencyDOP(computeActiveTotal(items))}</strong>
      </header>

      <ul className="my-3 min-h-0 flex-1 space-y-1 overflow-y-auto text-sm">
        {groupOrderItems(activeItems).map(({ mainItem, extras }) => {
          const options = formatOrderItemOptionsSummary(mainItem);
          return (
            <li key={mainItem.id}>
              <span className="font-semibold">
                {mainItem.quantity}× {mainItem.name_snapshot}
              </span>
              {options && <span className="block text-muted-foreground">{options}</span>}
              {extras.map((extra) => (
                <span key={extra.id} className="block text-muted-foreground">
                  + {extra.quantity}× {extra.name_snapshot}
                </span>
              ))}
              {mainItem.notes && <span className="block italic text-muted-foreground">{mainItem.notes}</span>}
            </li>
          );
        })}
        {order.notes && <li className="italic text-muted-foreground">Nota: {order.notes}</li>}
      </ul>

      {overCreditLimit && (
        <p className="mb-3 flex items-center gap-2 text-sm font-semibold text-amber-600 dark:text-amber-400">
          <AlertTriangle className="size-4 shrink-0" aria-hidden />
          Con este pedido la empresa pasa su límite de crédito.
        </p>
      )}

      <button
        type="button"
        onClick={onAccept}
        disabled={accepting || activeItems.length === 0}
        className="min-h-12 cursor-pointer rounded-xl bg-primary px-4 font-bold text-primary-foreground disabled:cursor-default disabled:opacity-60"
      >
        {accepting ? "Aceptando…" : "Aceptar e imprimir"}
      </button>
      <div className="mt-2 flex gap-2 text-sm">
        <button type="button" onClick={onLater} className="min-h-11 flex-1 cursor-pointer rounded-xl bg-muted px-3">
          Más tarde
        </button>
        {onOpenPedidos && (
          <button type="button" onClick={onOpenPedidos} className="min-h-11 flex-1 cursor-pointer rounded-xl bg-muted px-3">
            {waitingCount > 1 ? `Ver los ${waitingCount} pedidos` : "Ver en Pedidos"}
          </button>
        )}
      </div>
    </section>
  );
}
