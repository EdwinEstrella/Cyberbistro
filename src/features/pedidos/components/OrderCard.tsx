import { buildMapsUrl } from "../../digital-menu/lib/deliveryOrder";
import { isHomeDeliveryOrder } from "../lib/comandaLines";
import { computeActiveTotal, formatCurrencyDOP } from "../lib/orderItems";
import type { DigitalOrder, DigitalOrderItem } from "../lib/pedidosTypes";
import { OrderBadges } from "./OrderBadges";
import { OrderLines } from "./OrderLines";

interface OrderCardProps {
  order: DigitalOrder;
  lines: DigitalOrderItem[];
  /** What the company already owes; only used for company orders. */
  creditUsed: number;
  busy: boolean;
  isOffline: boolean;
  /** Invoice that charged this order; null when it is still unpaid. */
  invoiceNumber: number | null;
  /** Absent when this order is not charged from here (tables, companies). */
  onCharge?: () => void;
  onAccept: () => void;
  onCancelOrder: () => void;
  onCancelItem: (item: DigitalOrderItem) => void;
}

/** Where to deliver: reference text and a map link when the customer pinned a location. */
function DeliveryAddress({ order }: { order: DigitalOrder }) {
  const mapsUrl = buildMapsUrl(order.delivery_lat, order.delivery_lng);
  return (
    <div className="mt-2 rounded-lg border border-sky-500/30 bg-sky-500/10 p-2.5 text-sm text-foreground">
      <p className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">Entregar en</p>
      {order.delivery_zone && <p className="mt-0.5 font-semibold">Zona: {order.delivery_zone}</p>}
      {order.delivery_reference && <p className="mt-0.5">{order.delivery_reference}</p>}
      {mapsUrl ? (
        <a
          href={mapsUrl}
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
  );
}

type OrderActionsProps = Pick<OrderCardProps, "busy" | "isOffline" | "onCharge" | "onAccept" | "onCancelOrder"> & {
  isPending: boolean;
};

function OrderActions({ isPending, busy, isOffline, onCharge, onAccept, onCancelOrder }: OrderActionsProps) {
  return (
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
      {onCharge && (
        <button
          type="button"
          onClick={onCharge}
          disabled={isOffline || busy}
          title={isOffline ? "Necesita internet" : undefined}
          className="min-h-12 cursor-pointer rounded-xl border-0 bg-primary px-6 text-sm font-bold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-50"
        >
          Cobrar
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
  );
}

export function OrderCard(props: OrderCardProps) {
  const { order, lines, creditUsed, busy, isOffline, invoiceNumber, onCharge, onAccept, onCancelOrder, onCancelItem } = props;
  const activeTotal = computeActiveTotal(lines);
  const isPending = order.status === "pending";
  const isEditable = invoiceNumber === null && (isPending || order.status === "accepted");

  return (
    <article className="rounded-2xl border border-border bg-background/60 p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="flex-1 min-w-0">
          <OrderBadges order={order} activeTotal={activeTotal} creditUsed={creditUsed} />

          <p className="text-xs text-muted-foreground mt-1">
            {new Date(order.created_at).toLocaleString()}
            {order.customer_phone && (
              <span className="ml-2 font-medium">📞 {order.customer_phone}</span>
            )}
          </p>

          {order.notes && (
            <p className="mt-2 text-sm text-foreground">Nota: {order.notes}</p>
          )}

          {isHomeDeliveryOrder(order) && <DeliveryAddress order={order} />}

          <OrderLines
            lines={lines}
            canRemove={isEditable}
            busy={busy}
            isOffline={isOffline}
            onCancelItem={onCancelItem}
          />
        </div>

        <div className="flex flex-col gap-2 md:items-end shrink-0">
          <strong className="text-xl text-foreground">{formatCurrencyDOP(activeTotal)}</strong>
          {invoiceNumber !== null && (
            <span className="rounded-full bg-emerald-100 px-3 py-1 text-sm font-bold text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
              Cobrado · Factura #{invoiceNumber}
            </span>
          )}
          {isEditable && (
            <OrderActions
              isPending={isPending}
              busy={busy}
              isOffline={isOffline}
              onCharge={onCharge}
              onAccept={onAccept}
              onCancelOrder={onCancelOrder}
            />
          )}
        </div>
      </div>
    </article>
  );
}
