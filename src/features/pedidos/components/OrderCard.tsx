import { AlertTriangle } from "lucide-react";
import { buildMapsUrl } from "../../digital-menu/lib/deliveryOrder";
import { wouldExceedCreditLimit } from "../../menu-links/lib/creditLimit";
import { isHomeDeliveryOrder } from "../lib/comandaLines";
import { orderStatusLabel } from "../lib/orderFilters";
import {
  computeActiveTotal,
  extractOrderLinkInfo,
  formatCurrencyDOP,
  formatExtraDisplay,
  formatOrderItemOptionsSummary,
  groupOrderItems,
} from "../lib/orderItems";
import type { DigitalOrder, DigitalOrderItem } from "../lib/pedidosTypes";

const REMOVE_BUTTON =
  "min-h-11 shrink-0 cursor-pointer rounded-xl border border-border bg-muted px-4 text-sm font-semibold text-foreground transition-colors hover:border-red-500/40 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 dark:hover:text-red-300";

function orderTypeLabel(type: string | null | undefined): string {
  if (type === "in_store") return "Mesa";
  if (type === "company") return "Empresa";
  if (type === "takeout") return "Para llevar";
  return "Digital";
}

interface OrderCardProps {
  order: DigitalOrder;
  lines: DigitalOrderItem[];
  /** What the company already owes; only used for company orders. */
  creditUsed: number;
  busy: boolean;
  isOffline: boolean;
  onAccept: () => void;
  onCancelOrder: () => void;
  onCancelItem: (item: DigitalOrderItem) => void;
}

export function OrderCard(props: OrderCardProps) {
  const { order, lines, creditUsed, busy, isOffline, onAccept, onCancelOrder, onCancelItem } = props;
  const grouped = groupOrderItems(lines);
  const activeTotal = computeActiveTotal(lines);
  const linkInfo = extractOrderLinkInfo(order);
  const isInStore = order.order_type === "in_store";
  const isCompany = order.order_type === "company";
  const isPending = order.status === "pending";
  const isEditable = isPending || order.status === "accepted";

  return (
    <article
      className="rounded-2xl border border-border bg-background/60 p-4"
    >
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-lg text-foreground">
              {order.customer_name}
            </strong>

            {/* Order number badge */}
            {order.numero_pedido !== null && (
              <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
                #{order.numero_pedido}
              </span>
            )}

            {/* Order type badge */}
            <span
              className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
                isCompany
                  ? "bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300"
                  : isInStore
                  ? "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {orderTypeLabel(order.order_type)}
              {isInStore && order.mesa_numero !== null && ` ${order.mesa_numero}`}
            </span>

            {/* Home delivery badge (public takeout orders only) */}
            {isHomeDeliveryOrder(order) && (
              <span className="rounded-full bg-sky-100 px-2 py-1 text-[10px] font-bold uppercase text-sky-800 dark:bg-sky-900/30 dark:text-sky-300">
                A domicilio
              </span>
            )}

            {/* Status badge */}
            <span
              className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${
                order.status === "accepted"
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300"
                  : order.status === "rejected"
                  ? "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {orderStatusLabel(order.status)}
            </span>

            {/* Company & Employee badges for company orders */}
            {isCompany && (
              <>
                {linkInfo.companyName && (
                  <span className="rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 px-2 py-0.5 text-[10px] font-bold">
                    Empresa: {linkInfo.companyName}
                  </span>
                )}
                {linkInfo.employeeName && (
                  <span className="rounded-full bg-purple-500/10 text-purple-700 dark:text-purple-300 px-2 py-0.5 text-[10px] font-bold">
                    Empleado: {linkInfo.employeeName}
                  </span>
                )}
                {order.status === "pending" &&
                  linkInfo.creditLimit != null &&
                  wouldExceedCreditLimit(
                    creditUsed,
                    activeTotal,
                    linkInfo.creditLimit
                  ) && (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 px-2 py-0.5 text-[10px] font-bold"
                      title="Aceptar este pedido superará el límite de crédito configurado para la empresa"
                    >
                      <AlertTriangle className="size-3" />
                      Supera límite de crédito
                    </span>
                  )}
              </>
            )}

            {/* Public link label for non-company orders */}
            {!isCompany && linkInfo.linkLabel && (
              <span className="rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-[10px] font-medium">
                {linkInfo.linkLabel}
              </span>
            )}
          </div>

          {/* Timestamp + phone */}
          <p className="text-xs text-muted-foreground mt-1">
            {new Date(order.created_at).toLocaleString()}
            {order.customer_phone && (
              <span className="ml-2 font-medium">📞 {order.customer_phone}</span>
            )}
          </p>

          {order.notes && (
            <p className="mt-2 text-sm text-foreground">Nota: {order.notes}</p>
          )}

          {/* Where to deliver: reference text + maps link when the customer pinned a location */}
          {isHomeDeliveryOrder(order) && (
            <div className="mt-2 rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-sm text-foreground">
              <p className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">Entregar en</p>
              {order.delivery_reference && <p className="mt-0.5">{order.delivery_reference}</p>}
              {buildMapsUrl(order.delivery_lat, order.delivery_lng) ? (
                <a
                  href={buildMapsUrl(order.delivery_lat, order.delivery_lng) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-block font-semibold text-sky-700 underline dark:text-sky-300"
                >
                  Abrir ubicación en el mapa
                </a>
              ) : (
                !order.delivery_reference && <p className="mt-0.5 text-muted-foreground">Sin ubicación indicada</p>
              )}
            </div>
          )}

          {/* Items list with nested extras and per-item cancel */}
          <ul className="mt-3 space-y-2 text-sm">
            {grouped.map(({ mainItem, extras }) => {
              const isMainCancelled = mainItem.status === "cancelled";
              const optionsSummary = formatOrderItemOptionsSummary(mainItem);

              return (
                <li key={mainItem.id} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div
                      className={`flex items-center gap-2 ${
                        isMainCancelled
                          ? "line-through text-muted-foreground/60"
                          : "text-foreground"
                      }`}
                    >
                      <span>
                        {mainItem.quantity}× {mainItem.name_snapshot} —{" "}
                        {formatCurrencyDOP(mainItem.subtotal)}
                      </span>
                      {isMainCancelled && (
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground no-underline">
                          Cancelado
                        </span>
                      )}
                    </div>

                    {!isMainCancelled && isEditable && (
                      <button
                          type="button"
                          onClick={() => onCancelItem(mainItem)}
                          disabled={isOffline || busy}
                          aria-label={`Quitar ${mainItem.name_snapshot}`}
                          title={isOffline ? "Necesita internet" : undefined}
                          className={REMOVE_BUTTON}
                        >
                          Quitar
                        </button>
                    )}
                  </div>

                  {optionsSummary && (
                    <p
                      className={`ml-4 text-xs ${
                        isMainCancelled
                          ? "line-through text-muted-foreground/50"
                          : "text-muted-foreground"
                      }`}
                    >
                      {optionsSummary}
                    </p>
                  )}

                  {/* Nested extras */}
                  {extras.length > 0 && (
                    <ul className="ml-4 space-y-1 border-l-2 border-border/50 pl-2.5">
                      {extras.map((extra) => {
                        const isExtraCancelled = extra.status === "cancelled";

                        return (
                          <li
                            key={extra.id}
                            className="flex items-center justify-between gap-2 text-xs"
                          >
                            <div
                              className={`flex items-center gap-2 ${
                                isExtraCancelled
                                  ? "line-through text-muted-foreground/60"
                                  : "text-muted-foreground"
                              }`}
                            >
                              <span>{formatExtraDisplay(extra)}</span>
                              {isExtraCancelled && (
                                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground no-underline">
                                  Cancelado
                                </span>
                              )}
                            </div>

                            {!isExtraCancelled && isEditable && (
                              <button
                          type="button"
                          onClick={() => onCancelItem(extra)}
                          disabled={isOffline || busy}
                          aria-label={`Quitar ${extra.name_snapshot}`}
                          title={isOffline ? "Necesita internet" : undefined}
                          className={REMOVE_BUTTON}
                        >
                          Quitar
                        </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        {/* Card summary & action buttons */}
        <div className="flex flex-col gap-2 md:items-end shrink-0">
          <strong className="text-xl text-foreground">
            {formatCurrencyDOP(activeTotal)}
          </strong>
          {isEditable && (
            <div className="flex flex-wrap gap-2">
              {isPending && (
                <button
                  type="button"
                  onClick={onAccept}
                  disabled={isOffline || busy}
                  title={isOffline ? "Necesita internet" : undefined}
                  className="min-h-12 cursor-pointer rounded-xl border-0 bg-emerald-600 px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {busy ? "Un momento…" : "Aceptar e imprimir"}
                </button>
              )}
              <button
                type="button"
                onClick={onCancelOrder}
                disabled={isOffline || busy}
                title={isOffline ? "Necesita internet" : undefined}
                className="min-h-12 cursor-pointer rounded-xl border border-red-500/40 bg-red-500/10 px-5 text-sm font-bold text-red-700 disabled:cursor-not-allowed disabled:opacity-40 dark:text-red-300"
              >
                {isPending ? "Rechazar" : busy ? "Un momento…" : "Cancelar pedido"}
              </button>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
