import { useState } from "react";
import { useNavigate } from "react-router";
import { orderDestination } from "../../features/pedidos/components/IncomingOrderCard";
import { IncomingOrderPrompt } from "../../features/pedidos/components/IncomingOrderPrompt";
import { usePendingOrders } from "../../features/pedidos/hooks/usePendingOrders";
import { computeActiveTotal, formatCurrencyDOP } from "../../features/pedidos/lib/orderItems";
import { useServiceRequestAlerts } from "../../features/tables/hooks/useServiceRequestAlerts";
import {
  buildAttentionNotices,
  readDismissed,
  saveDismissed,
  type AttentionNotice,
} from "../lib/attentionNotices";
import { AttentionToasts } from "./AttentionToasts";

interface AttentionCenterProps {
  tenantId: string;
  sucursalId: string;
  pathname: string;
  /** Cashiers cannot open Pedidos: they answer orders on the Venta card. */
  canOpenPedidos: boolean;
}

/** New orders and tables asking for the bill, announced on every screen. */
export function AttentionCenter({ tenantId, sucursalId, pathname, canOpenPedidos }: AttentionCenterProps) {
  const navigate = useNavigate();
  const { pending, refresh, removePending } = usePendingOrders(tenantId, sucursalId);
  const { alerts } = useServiceRequestAlerts({
    tenantId,
    enabled: true,
    // Mesas has its own bell with the same sound.
    sound: pathname !== "/tables",
  });
  const [postponedIds, setPostponedIds] = useState<ReadonlySet<string>>(new Set());
  const [dismissedIds, setDismissedIds] = useState<ReadonlySet<string>>(() => readDismissed(tenantId));

  const onVenta = pathname === "/dashboard";
  const orderOnCard = onVenta ? pending.find(({ order }) => !postponedIds.has(order.id)) : undefined;
  const notices = buildAttentionNotices({
    orders: pending,
    orderOnCardId: orderOnCard?.order.id ?? null,
    alerts,
    sucursalId,
    dismissedIds,
    now: Date.now(),
    describeOrder: (order) =>
      `${orderDestination(order)} · ${order.order.employee_name || order.order.customer_name} · ${formatCurrencyDOP(computeActiveTotal(order.items))}`,
  });

  const open = (notice: AttentionNotice) => {
    if (notice.kind === "bill") {
      navigate("/dashboard", { state: { selectMesaNumero: notice.mesaNumero } });
      return;
    }
    if (canOpenPedidos) {
      navigate("/pedidos");
      return;
    }
    // Bring this order's card back: every other pending order waits its turn.
    setPostponedIds(new Set(pending.map(({ order }) => order.id).filter((id) => id !== notice.id)));
    if (!onVenta) navigate("/dashboard");
  };

  const dismiss = (id: string) => {
    const next = new Set(dismissedIds).add(id);
    setDismissedIds(next);
    saveDismissed(tenantId, next);
  };

  return (
    <>
      {onVenta && (
        <IncomingOrderPrompt
          tenantId={tenantId}
          sucursalId={sucursalId}
          pending={pending}
          postponedIds={postponedIds}
          onPostpone={(id) => setPostponedIds((ids) => new Set(ids).add(id))}
          onAccepted={removePending}
          onRefresh={refresh}
          onOpenPedidos={canOpenPedidos ? () => navigate("/pedidos") : undefined}
        />
      )}
      <AttentionToasts notices={notices} besideCart={onVenta} onOpen={open} onDismiss={dismiss} />
    </>
  );
}
