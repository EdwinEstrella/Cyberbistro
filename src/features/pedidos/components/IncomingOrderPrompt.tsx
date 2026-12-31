import { useCallback, useEffect, useRef, useState } from "react";
import { ensureAuthSessionFresh } from "../../../shared/hooks/useAuth";
import { isDesktopCloudUnavailable } from "../../../shared/lib/cloudAvailability";
import { loadTenantKitchenSettings } from "../../../shared/lib/tenantKitchenSettings";
import { tenantRealtimeSubscriptionManager } from "../../../shared/lib/tenantRealtimeSubscriptionManager";
import { acceptDigitalOrder } from "../lib/acceptDigitalOrder";
import { mapAcceptOrderError } from "../lib/acceptOrderErrors";
import { fetchPendingOrders, type PendingOrder } from "../lib/pendingOrders";
import { IncomingOrderCard } from "./IncomingOrderCard";

const SAFETY_REFETCH_MS = 30_000;
/** A card that just appeared ignores clicks, so a double click never accepts the next order too. */
const NEW_CARD_GUARD_MS = 700;

interface IncomingOrderPromptProps {
  tenantId: string;
  sucursalId: string;
  onOpenPedidos: () => void;
}

/**
 * Shows digital orders to the cashier on top of Venta, without leaving the sale.
 * Floating and non-modal on purpose: the sale in progress stays usable behind it.
 */
export function IncomingOrderPrompt({ tenantId, sucursalId, onOpenPedidos }: IncomingOrderPromptProps) {
  const [pending, setPending] = useState<PendingOrder[]>([]);
  const [postponedIds, setPostponedIds] = useState<ReadonlySet<string>>(new Set());
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const acceptingRef = useRef(false);
  const latestRequest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      if (!navigator.onLine || (await isDesktopCloudUnavailable())) return;
      await ensureAuthSessionFresh();
      const next = await fetchPendingOrders(tenantId, sucursalId);
      // An older, slower answer must not bring back an order that was already handled.
      if (request === latestRequest.current) setPending(next);
    } catch (e) {
      console.warn("[IncomingOrderPrompt] No se pudieron leer los pedidos:", e);
    }
  }, [tenantId, sucursalId]);

  useEffect(() => {
    void refresh();
    const onChange = () => void refresh();
    const registration = tenantRealtimeSubscriptionManager.acquire(
      `cocina:${tenantId}`,
      { INSERT_digital_order: onChange, UPDATE_digital_order: onChange, DELETE_digital_order: onChange },
      (status) => {
        if (status === "SUBSCRIBED") onChange();
      }
    );
    const interval = setInterval(onChange, SAFETY_REFETCH_MS);
    window.addEventListener("online", onChange);
    return () => {
      latestRequest.current++;
      registration.release();
      clearInterval(interval);
      window.removeEventListener("online", onChange);
    };
  }, [refresh, tenantId]);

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
      if (result.ok) setPending((rows) => rows.filter((row) => row.order.id !== order.id));
      else setError(result.message);
    } catch (e) {
      setError(mapAcceptOrderError(e));
    } finally {
      acceptingRef.current = false;
      setAcceptingId(null);
      void refresh();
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
          onLater={() => setPostponedIds((ids) => new Set(ids).add(current.order.id))}
          onOpenPedidos={onOpenPedidos}
        />
      )}
    </div>
  );
}
