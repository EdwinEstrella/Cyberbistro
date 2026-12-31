import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useSucursal } from "../../app/context/SucursalContext";
import { useAuth, ensureAuthSessionFresh } from "../../shared/hooks/useAuth";
import { supabase } from "../../shared/lib/supabase";
import { tenantRealtimeSubscriptionManager } from "../../shared/lib/tenantRealtimeSubscriptionManager";
import type {
  DigitalOrder,
  DigitalOrderItem,
  MenuSettings,
} from "./lib/pedidosTypes";
import { extractOrderLinkInfo } from "./lib/orderItems";
import { getCancelItemConfirmMessage } from "./lib/cancelItemErrors";
import {
  cancelAcceptedOrder,
  cancelDigitalOrderItem,
  getCancelOrderWarning,
  rejectDigitalOrder,
} from "./lib/cancelDigitalOrder";
import { acceptDigitalOrder } from "./lib/acceptDigitalOrder";
import { fetchOrderInvoices, isChargeableOrder } from "./lib/chargeDigitalOrder";
import { mapAcceptOrderError } from "./lib/acceptOrderErrors";
import { countByStatus, ORDER_FILTERS, type OrderFilter } from "./lib/orderFilters";
import { sortOrdersForQueue } from "./lib/orderQueue";
import { OrderCard } from "./components/OrderCard";
import { toast } from "sonner";
import { ConfirmModal } from "../../shared/components/ConfirmModal";
import { fetchBatchCompanyCreditUsed } from "../menu-links/lib/creditRepo";
import {
  computeConnectionState,
  getConnectionBarConfig,
} from "./lib/connectionStatus";
import { createDedupedRefetch } from "./lib/dedupRefetch";
import { buildPublicMenuUrl } from "../menu-links/lib/menuLinkUrl";
import { useKitchenEnabled } from "../../shared/lib/tenantKitchenSettings";

// ── Helpers ───────────────────────────────────────────────────────────────────

type CancelTarget = { order: DigitalOrder; item?: DigitalOrderItem };

function describeCancel(target: CancelTarget | null): { title: string; message: string; confirm: string } {
  if (!target) return { title: "", message: "", confirm: "" };
  const { order, item } = target;
  if (item) {
    const tableNote =
      order.status === "accepted" && order.order_type === "in_store" ? `\n${getCancelOrderWarning(order)}` : "";
    return {
      title: "Quitar del pedido",
      message: getCancelItemConfirmMessage(item.name_snapshot, order.order_type === "company") + tableNote,
      confirm: "Sí, quitar",
    };
  }
  const number = order.numero_pedido ? ` #${order.numero_pedido}` : "";
  return {
    title: order.status === "pending" ? "Rechazar pedido" : "Cancelar pedido",
    message: `Pedido${number} de ${order.customer_name}.\n${getCancelOrderWarning(order)}`,
    confirm: order.status === "pending" ? "Sí, rechazar" : "Sí, cancelar",
  };
}

// ── Component ─────────────────────────────────────────────────────────────────

export function Pedidos() {
  const { tenantId, loading: authLoading, tenantAccessValidated } = useAuth();
  const { activeSucursalId } = useSucursal();
  const navigate = useNavigate();
  const kitchenEnabled = useKitchenEnabled(tenantId);
  const [settings, setSettings] = useState<MenuSettings | null>(null);
  const [orders, setOrders] = useState<DigitalOrder[]>([]);
  const [orderItems, setOrderItems] = useState<DigitalOrderItem[]>([]);
  /** Invoice number per charged order. Null until it is known: without it nothing can be charged twice by mistake. */
  const [orderInvoices, setOrderInvoices] = useState<ReadonlyMap<string, number> | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<OrderFilter>("pending");
  const visibleOrders = useMemo(
    () => sortOrdersForQueue(orders).filter((order) => order.status === filter),
    [orders, filter]
  );
  const [toCancel, setToCancel] = useState<CancelTarget | null>(null);
  const busyRef = useRef(new Set<string>());
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set());
  const [creditUsedMap, setCreditUsedMap] = useState<Record<string, number>>({});

  // Online / Realtime state
  const [isNavigatorOnline, setIsNavigatorOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [channelStatus, setChannelStatus] = useState<string | null>(null);

  const connectionState = useMemo(
    () => computeConnectionState(isNavigatorOnline, channelStatus),
    [isNavigatorOnline, channelStatus]
  );
  const isOffline = connectionState === "offline";
  const barConfig = useMemo(() => getConnectionBarConfig(connectionState), [connectionState]);

  const menuUrl = settings ? buildPublicMenuUrl(settings.public_slug) : "";

  // ── Load data ───────────────────────────────────────────────────────────────

  const loadDataRaw = useCallback(
    async (background = false) => {
      if (!tenantId || !tenantAccessValidated || !activeSucursalId) return;
      if (!background) setLoading(true);
      await ensureAuthSessionFresh();

      const settingsQuery = supabase
        .from("digital_menu_settings")
        .select("id, tenant_id, public_slug")
        .eq("tenant_id", tenantId);

      const fetchOrders = (withDelivery: boolean) =>
        supabase
          .from("digital_orders")
          .select(
            `id, tenant_id, customer_name, customer_phone, notes, status, total, created_at,
             order_type, mesa_numero, numero_pedido, sucursal_id, menu_link_id, employee_name, comanda_id,
             ${withDelivery ? "delivery_mode, delivery_lat, delivery_lng, delivery_reference," : ""}
             menu_links(label, link_type, customer_id, customer:customers(id, name, credit_limit))`
          )
          .eq("tenant_id", tenantId)
          .eq("sucursal_id", activeSucursalId)
          // Cancelled orders leave the screen for good: the owner wants no history of them.
          .neq("status", "rejected")
          .order("created_at", { ascending: false })
          .limit(50);

      const [settingsRes, firstOrdersRes] = await Promise.all([
        settingsQuery.eq("sucursal_id", activeSucursalId).maybeSingle(),
        fetchOrders(true),
      ]);
      // Rolling deploys: if the delivery columns are not in the database yet, keep the screen working without them.
      const ordersRes = firstOrdersRes.error?.message?.includes("delivery_")
        ? await fetchOrders(false)
        : firstOrdersRes;

      if (settingsRes.error) console.error(settingsRes.error.message);
      if (ordersRes.error) console.error(ordersRes.error.message);

      const loadedOrders = (ordersRes.data ?? []) as unknown as DigitalOrder[];
      const orderIds = loadedOrders.map((order) => order.id);

      // Load credit usage for company orders
      const custIds = loadedOrders
        .filter((o) => o.order_type === "company")
        .map((o) => extractOrderLinkInfo(o).customerId)
        .filter(Boolean) as string[];
      if (custIds.length > 0) {
        void fetchBatchCompanyCreditUsed(tenantId, custIds)
          .then((map) => setCreditUsedMap(map))
          .catch(() => {});
      }
      let loadedOrderItems: DigitalOrderItem[] = [];

      const invoices = await fetchOrderInvoices(tenantId, orderIds).catch((error) => {
        console.error("[Pedidos] No se pudo leer qué pedidos están cobrados:", error);
        return null;
      });

      if (orderIds.length > 0) {
        const orderItemsRes = await supabase
          .from("digital_order_items")
          .select(
            "id, order_id, plato_id, name_snapshot, price_snapshot, quantity, subtotal, status, parent_item_id, notes, opciones"
          )
          .in("order_id", orderIds);
        if (orderItemsRes.error) console.error(orderItemsRes.error.message);
        loadedOrderItems = (orderItemsRes.data ?? []) as unknown as DigitalOrderItem[];
      }

      setSettings((settingsRes.data as MenuSettings | null) ?? null);
      setOrders(loadedOrders);
      setOrderItems(loadedOrderItems);
      setOrderInvoices(invoices);
      setLoading(false);
    },
    [activeSucursalId, tenantId, tenantAccessValidated]
  );

  // Deduped refetch runner ref so concurrent calls coalesce
  const dedupedRefetchRef = useRef<() => Promise<void>>(createDedupedRefetch(async () => {}));
  useEffect(() => {
    dedupedRefetchRef.current = createDedupedRefetch(() => loadDataRaw(true));
  }, [loadDataRaw]);

  const loadData = useCallback(
    async (background = false) => {
      if (background) {
        await dedupedRefetchRef.current();
      } else {
        await loadDataRaw(false);
      }
    },
    [loadDataRaw]
  );

  // Initial load
  useEffect(() => {
    if (!authLoading && tenantId && tenantAccessValidated) void loadData();
    if (!authLoading && (!tenantId || !tenantAccessValidated)) setLoading(false);
  }, [authLoading, loadData, tenantId, tenantAccessValidated]);

  // ── Network & Focus Listeners ───────────────────────────────────────────────

  useEffect(() => {
    const handleOnline = () => {
      setIsNavigatorOnline(true);
      void loadData(true);
    };
    const handleOffline = () => {
      setIsNavigatorOnline(false);
    };
    const handleFocus = () => {
      if (navigator.onLine) {
        void loadData(true);
      }
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
    };
  }, [loadData]);

  // ── Periodic Safety-Net Refetch (every 30s while visible) ────────────────────

  useEffect(() => {
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && !document.hidden && navigator.onLine) {
        void loadData(true);
      }
    }, 30000);

    return () => clearInterval(interval);
  }, [loadData]);

  // ── Realtime Subscription ───────────────────────────────────────────────────

  useEffect(() => {
    if (!tenantId || !tenantAccessValidated) return;
    const channelName = `cocina:${tenantId}`;
    let active = true;

    const handleDigitalOrderChanged = (msg: unknown) => {
      if (!active) return;
      const m = msg as { meta?: { channel?: string } } | null;
      if (m?.meta?.channel && !m.meta.channel.includes(channelName)) return;
      void loadData(true);
    };

    const registration = tenantRealtimeSubscriptionManager.acquire(
      channelName,
      {
        INSERT_digital_order: handleDigitalOrderChanged,
        UPDATE_digital_order: handleDigitalOrderChanged,
        DELETE_digital_order: handleDigitalOrderChanged,
      },
      (status) => {
        if (!active) return;
        setChannelStatus(status);
        if (status === "SUBSCRIBED") {
          void loadData(true);
        }
      }
    );

    return () => {
      active = false;
      registration.release();
    };
  }, [tenantId, loadData, tenantAccessValidated]);

  // ── Accept & Reject Handlers ────────────────────────────────────────────────

  /** Runs one change on an order: blocks double clicks and always reloads what the server has. */
  async function runOnOrder(order: DigitalOrder, action: (sucursalId: string) => Promise<string>) {
    if (isOffline) {
      toast("Necesitas conexión a internet para gestionar pedidos.");
      return;
    }
    if (!activeSucursalId || order.sucursal_id !== activeSucursalId) {
      toast("Este pedido no pertenece a la sucursal activa.");
      return;
    }
    if (busyRef.current.has(order.id)) return;
    busyRef.current.add(order.id);
    setBusyIds(new Set(busyRef.current));
    try {
      toast(await action(activeSucursalId));
    } catch (err) {
      toast(mapAcceptOrderError(err));
    } finally {
      await loadData(true).catch(() => {});
      busyRef.current.delete(order.id);
      setBusyIds(new Set(busyRef.current));
    }
  }

  function acceptOrder(order: DigitalOrder) {
    return runOnOrder(order, async (sucursalId) => {
      const result = await acceptDigitalOrder({
        order,
        items: orderItems,
        tenantId: order.tenant_id,
        sucursalId,
        kitchenEnabled,
      });
      if (!result.ok) return result.message;
      return result.message ?? `Pedido de ${order.customer_name} aceptado.`;
    });
  }

  const closeCancel = useCallback(() => setToCancel(null), []);

  async function confirmCancel() {
    if (!toCancel) return;
    const { order, item } = toCancel;
    setToCancel(null);
    await runOnOrder(order, async (sucursalId) => {
      const result = item
        ? await cancelDigitalOrderItem(order, item)
        : order.status === "pending"
          ? await rejectDigitalOrder(order, sucursalId)
          : await cancelAcceptedOrder(order, orderItems);
      if (!result.ok) return result.message;
      return item ? `Se quitó "${item.name_snapshot}".` : `Pedido de ${order.customer_name} cancelado.`;
    });
  }

  const cancelText = describeCancel(toCancel);

  async function copyMenuLink() {
    if (!menuUrl) return;
    await navigator.clipboard?.writeText(menuUrl);
    toast("Enlace copiado.");
  }

  if (authLoading || loading)
    return <div className="p-8 text-muted-foreground">Cargando pedidos...</div>;

  if (!activeSucursalId)
    return <div className="p-8 text-muted-foreground">Seleccioná una sucursal para ver los pedidos.</div>;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-background p-4 sm:p-8">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-6">
        {/* Connection status bar */}
        <div
          className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all ${barConfig.barClass}`}
        >
          <span className={`inline-block size-2 rounded-full ${barConfig.dotClass}`} />
          <span>{barConfig.text}</span>
        </div>

        <header className="rounded-[28px] border border-black/10 bg-card p-6 shadow-sm dark:border-white/10">
          <p className="text-[11px] font-bold uppercase tracking-[0.22em] text-primary">
            Menú digital
          </p>
          <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h1 className="font-['Space_Grotesk'] text-3xl font-black text-foreground">
                Pedidos entrantes
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                Respondé pedidos entrantes desde el menú público o corporativo.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => void copyMenuLink()}
                disabled={!menuUrl}
                className="rounded-xl border border-border bg-muted px-4 py-2 text-xs font-bold uppercase tracking-widest text-foreground disabled:opacity-40 cursor-pointer"
              >
                Copiar link
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Menú digital: ${menuUrl}`)}`}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold uppercase tracking-widest text-white no-underline"
              >
                WhatsApp
              </a>
            </div>
          </div>
        </header>

        <section className="rounded-[24px] border border-black/10 bg-card p-5 dark:border-white/10">
          <div role="group" aria-label="Filtrar pedidos" className="flex flex-wrap gap-2">
            {ORDER_FILTERS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-pressed={filter === id}
                onClick={() => setFilter(id)}
                className={`min-h-11 cursor-pointer rounded-xl px-4 text-sm font-bold ${
                  filter === id ? "bg-primary text-primary-foreground" : "bg-muted text-foreground"
                }`}
              >
                {label} ({countByStatus(orders, id)})
              </button>
            ))}
          </div>
          <div className="mt-4 grid gap-3">
            {visibleOrders.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {ORDER_FILTERS.find(({ id }) => id === filter)?.empty}
              </p>
            ) : (
              visibleOrders.map((order) => (
                <OrderCard
                  key={order.id}
                  order={order}
                  lines={orderItems.filter((item) => item.order_id === order.id)}
                  creditUsed={creditUsedMap[extractOrderLinkInfo(order).customerId || ""] || 0}
                  busy={busyIds.has(order.id)}
                  isOffline={isOffline}
                  invoiceNumber={orderInvoices?.get(order.id) ?? null}
                  onCharge={
                    orderInvoices && isChargeableOrder(order)
                      ? () => navigate("/dashboard", { state: { chargeDigitalOrderId: order.id } })
                      : undefined
                  }
                  onAccept={() => void acceptOrder(order)}
                  onCancelOrder={() => setToCancel({ order })}
                  onCancelItem={(item) => setToCancel({ order, item })}
                />
              ))
            )}
          </div>
        </section>
      </div>
      <ConfirmModal
        open={toCancel !== null}
        title={cancelText.title}
        message={cancelText.message}
        confirmLabel={cancelText.confirm}
        cancelLabel="Volver"
        onConfirm={() => void confirmCancel()}
        onCancel={closeCancel}
      />
      <style>{`.input-field{width:100%;background-color:var(--muted);border:1px solid var(--border);border-radius:12px;padding:10px 12px;font-size:13px;color:var(--foreground);outline:none}.input-field:focus{border-color:var(--primary);background-color:transparent}`}</style>
    </div>
  );
}
