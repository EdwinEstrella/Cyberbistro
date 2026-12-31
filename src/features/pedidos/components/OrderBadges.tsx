import { AlertTriangle } from "lucide-react";
import { wouldExceedCreditLimit } from "../../menu-links/lib/creditLimit";
import { isHomeDeliveryOrder } from "../lib/comandaLines";
import { orderStatusLabel } from "../lib/orderFilters";
import { extractOrderLinkInfo } from "../lib/orderItems";
import type { DigitalOrder } from "../lib/pedidosTypes";

function orderTypeLabel(type: string | null | undefined): string {
  if (type === "in_store") return "Mesa";
  if (type === "company") return "Empresa";
  if (type === "takeout") return "Para llevar";
  return "Digital";
}

function OrderTypeBadge({ order }: { order: DigitalOrder }) {
  const isInStore = order.order_type === "in_store";
  const isCompany = order.order_type === "company";
  return (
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
  );
}

function OrderStatusBadge({ order }: { order: DigitalOrder }) {
  return (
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
  );
}

interface OrderBadgesProps {
  order: DigitalOrder;
  activeTotal: number;
  /** What the company already owes; only used for company orders. */
  creditUsed: number;
}

function CompanyBadges({ order, activeTotal, creditUsed }: OrderBadgesProps) {
  const linkInfo = extractOrderLinkInfo(order);
  return (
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
  );
}

export function OrderBadges({ order, activeTotal, creditUsed }: OrderBadgesProps) {
  const isCompany = order.order_type === "company";
  const { linkLabel } = extractOrderLinkInfo(order);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <strong className="text-lg text-foreground">
        {order.customer_name}
      </strong>
      {order.numero_pedido !== null && (
        <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-bold uppercase text-primary">
          #{order.numero_pedido}
        </span>
      )}
      <OrderTypeBadge order={order} />
      {/* Public takeout orders only */}
      {isHomeDeliveryOrder(order) && (
        <span className="rounded-full bg-sky-100 px-2 py-1 text-[10px] font-bold uppercase text-sky-800 dark:bg-sky-900/30 dark:text-sky-300">
          A domicilio
        </span>
      )}
      <OrderStatusBadge order={order} />
      {isCompany && (
        <CompanyBadges order={order} activeTotal={activeTotal} creditUsed={creditUsed} />
      )}
      {!isCompany && linkLabel && (
        <span className="rounded-full bg-muted text-muted-foreground px-2 py-0.5 text-[10px] font-medium">
          {linkLabel}
        </span>
      )}
    </div>
  );
}
