import { useCallback, useEffect, useRef, useState } from "react";
import { ensureAuthSessionFresh } from "../../../shared/hooks/useAuth";
import { isDesktopCloudUnavailable } from "../../../shared/lib/cloudAvailability";
import { tenantRealtimeSubscriptionManager } from "../../../shared/lib/tenantRealtimeSubscriptionManager";
import { fetchPendingOrders, type PendingOrder } from "../lib/pendingOrders";

const SAFETY_REFETCH_MS = 30_000;

/** Digital orders waiting for an answer in one branch, kept up to date live. */
export function usePendingOrders(tenantId: string, sucursalId: string) {
  const [pending, setPending] = useState<PendingOrder[]>([]);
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
      console.warn("[usePendingOrders] No se pudieron leer los pedidos:", e);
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

  const removePending = useCallback((orderId: string) => {
    setPending((rows) => rows.filter((row) => row.order.id !== orderId));
  }, []);

  return { pending, refresh, removePending };
}
