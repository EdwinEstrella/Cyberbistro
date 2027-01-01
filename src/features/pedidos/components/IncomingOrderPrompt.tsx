import { useEffect, useRef, useState } from "react";
import { loadTenantKitchenSettings } from "../../../shared/lib/tenantKitchenSettings";
import { acceptDigitalOrder } from "../lib/acceptDigitalOrder";
import { mapAcceptOrderError } from "../lib/acceptOrderErrors";
import type { PendingOrder } from "../lib/pendingOrders";
import { IncomingOrderCard } from "./IncomingOrderCard";

/** A card that just appeared ignores clicks, so a double click never accepts the next order too. */
const NEW_CARD_GUARD_MS = 700;

interface IncomingOrderPromptProps {
  tenantId: string;
  sucursalId: string;
  pending: readonly PendingOrder[];
  /** Orders left for later: they stay as a notice in the corner. */
  postponedIds: ReadonlySet<string>;
  onPostpone: (orderId: string) => void;
  onAccepted: (orderId: string) => void;
  onRefresh: () => Promise<void>;
  /** Missing for roles that cannot open Pedidos. */
  onOpenPedidos?: () => void;
}

/**
 * Shows digital orders to the cashier on top of Venta, without leaving the sale.
 * Floating and non-modal on purpose: the sale in progress stays usable behind it.
 */
export function IncomingOrderPrompt({
  tenantId,
  sucursalId,
  pending,
  postponedIds,
  onPostpone,
  onAccepted,
  onRefresh,
  onOpenPedidos,
}: IncomingOrderPromptProps) {
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const acceptingRef = useRef(false);

  const current = pending.find(({ order }) => !postponedIds.has(order.id));
  const currentId = current?.order.id;
  const shownAt = useRef(0);
  useEffect(() => {
    shownAt.current = Date.now();
  }, [currentId]);

  async function accept({ order, items }: PendingOrder) {
    if (acceptingRef.current || Date.now() - shownAt.current < NEW_CARD_GUARD_MS) return;
    acceptingRef.current = true;
    setAcceptingId(order.id);
    setError(null);
    try {
      const kitchenEnabled = await loadTenantKitchenSettings(tenantId);
      const result = await acceptDigitalOrder({ order, items, tenantId, sucursalId, kitchenEnabled });
      if (result.ok) onAccepted(order.id);
      else setError(result.message);
    } catch (e) {
      setError(mapAcceptOrderError(e));
    } finally {
      acceptingRef.current = false;
      setAcceptingId(null);
      void onRefresh();
    }
  }

  if (!current && !error) return null;

  return (
    <div className="fixed left-1/2 top-16 z-40 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 space-y-2">
      {error && (
        <div role="alert" className="flex items-center gap-3 rounded-xl border border-red-500/40 bg-card p-3 text-sm shadow-xl">
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} className="min-h-11 cursor-pointer px-2 font-bold">
            Cerrar
          </button>
        </div>
      )}
      {current && (
        <IncomingOrderCard
          pending={current}
          waitingCount={pending.length}
          accepting={acceptingId === current.order.id}
          onAccept={() => void accept(current)}
          onLater={() => onPostpone(current.order.id)}
          onOpenPedidos={onOpenPedidos}
        />
      )}
    </div>
  );
}
