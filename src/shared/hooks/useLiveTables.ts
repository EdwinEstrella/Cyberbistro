import { useEffect, useLayoutEffect, useRef } from "react";
import { tenantRealtimeSubscriptionManager } from "../lib/tenantRealtimeSubscriptionManager";

interface LiveTablesOptions {
  enabled?: boolean;
  /** Joins the several changes of one order or sale into a single refresh. */
  waitMs?: number;
  /** Ignore computers still in local mode, whose sync announces every table every 30 seconds. */
  onlineOnly?: boolean;
}

/**
 * Calls `onChange` when anybody changes one of `tables` on the server, so the screen can read again.
 * It also fires after a lost connection comes back, because those changes were not announced.
 * Computers still in local mode react when the change reaches their local copy.
 * `tables` must be a constant array and be part of the `supabase_realtime` publication.
 */
export function useLiveTables(
  tenantId: string | null | undefined,
  tables: readonly string[],
  onChange: () => void,
  { enabled = true, waitMs = 30, onlineOnly = false }: LiveTablesOptions = {}
): void {
  const latest = useRef(onChange);
  useLayoutEffect(() => {
    latest.current = onChange;
  });

  useEffect(() => {
    if (!tenantId || !enabled) return;
    const watched = new Set<string>(tables);
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      timer ??= setTimeout(() => {
        timer = null;
        latest.current();
      }, waitMs);
    };

    let unsubscribe = () => {};
    const onLocalData = window.electronAPI?.onLocalDataUpdated;
    if (!onLocalData) {
      let lostConnection = false;
      unsubscribe = tenantRealtimeSubscriptionManager.acquire(
        `cocina:${tenantId}`,
        {
          postgres_changes: (payload) => {
            const change = payload as { table?: string; new?: { tenant_id?: string } } | null;
            if (!change?.table || !watched.has(change.table)) return;
            // A deletion only carries the id; support users receive every business.
            if (change.new?.tenant_id && change.new.tenant_id !== tenantId) return;
            schedule();
          },
        },
        (status) => {
          if (status !== "SUBSCRIBED") lostConnection = true;
          else if (lostConnection) {
            lostConnection = false;
            schedule();
          }
        }
      ).release;
    } else if (!onlineOnly) {
      unsubscribe = onLocalData((payload) => {
        if (payload?.tenantId && payload.tenantId !== tenantId) return;
        if (!payload?.tables || payload.tables.some((table) => watched.has(table))) schedule();
      });
    }

    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [tenantId, tables, enabled, waitMs, onlineOnly]);
}
