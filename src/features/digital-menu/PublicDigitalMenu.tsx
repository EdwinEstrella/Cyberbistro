import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { supabase } from "../../shared/lib/supabase";
import { ClosedRestaurantState } from "./components/ClosedRestaurantState";
import {
  PublicMenuOrderScreen,
  type CartLine,
  type PublicMenuItem,
} from "./components/PublicMenuOrderScreen";
import { isRestaurantClosedError, RESTAURANT_CLOSED_MESSAGE } from "./lib/onlineStatus";
import {
  asMenuPayload,
  buildCreateOrderRpcArgs,
  formatCurrency,
  getClientSessionId,
  type PublicMenuPayload,
} from "./lib/publicMenuPayload";
import { resolvePublicMenuMode } from "./lib/publicMenuMode";
import { EMPTY_DELIVERY_DRAFT, validateDeliveryDraft, type DeliveryDraft } from "./lib/deliveryOrder";
import { itemsForCustomer, repriceCart, zonesForCustomer } from "./lib/deliveryPricing";
import { OrderChannelChooser } from "./components/public-app/OrderChannelChooser";
import type { OptionSnapshot } from "../menu/lib/modifiers";
import {
  addToCartWithNote,
  getCartTotal,
  updateCartLineQuantity,
} from "./lib/cartOperations";
import { loadRecentDishes, recordRecentOrder, type RecentDish } from "./lib/recentDishes";
import { useOnlineMenuStatus } from "./lib/useOnlineMenuStatus";
import { publicMenuTheme } from "./components/public-app/publicMenuTheme";
import { usePublicMenuFonts } from "./hooks/usePublicMenuFonts";

export { asMenuPayload, buildCreateOrderRpcArgs, formatCurrency, getClientSessionId };
export type { PublicMenuPayload };

export function PublicDigitalMenu() {
  usePublicMenuFonts();
  const { slug = "" } = useParams();
  const [searchParams] = useSearchParams();

  const [menu, setMenu] = useState<PublicMenuPayload>({
    settings: null,
    items: [],
    cantidad_mesas: 0,
    contact: {},
  });
  const [cartLines, setCart] = useState<CartLine[]>([]);
  const [recentDishes, setRecentDishes] = useState<RecentDish[]>(() => loadRecentDishes(slug));

  useEffect(() => {
    setRecentDishes(loadRecentDishes(slug));
  }, [slug]);

  // Party size selection (table mode)
  const [partySize, setPartySize] = useState<number | null>(null);

  // Table security code
  const [mesaCodigo, setMesaCodigo] = useState("");
  const [mesaCodeError, setMesaCodeError] = useState<string | null>(null);

  // Active in-store order blocking
  const [hasActiveInStoreOrder, setHasActiveInStoreOrder] = useState(false);

  // Order form fields
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");

  // Pickup / home delivery (takeout orders only)
  const [delivery, setDelivery] = useState<DeliveryDraft>(EMPTY_DELIVERY_DRAFT);
  // Outside the restaurant prices depend on this choice, so it comes before the menu.
  const [channelChosen, setChannelChosen] = useState(false);

  // UI state
  const [loading, setLoading] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ message: string; numeroPedido: number | null } | null>(
    null
  );

  // Mode resolution (table vs takeout)
  const mode = useMemo(
    () =>
      resolvePublicMenuMode({
        mesaParam: searchParams.get("mesa"),
        cantidadMesas: menu.cantidad_mesas,
      }),
    [searchParams, menu.cantidad_mesas]
  );

  const items = useMemo(
    () => itemsForCustomer(menu.items, mode, delivery.mode),
    [menu.items, mode, delivery.mode]
  );
  const cart = useMemo(() => repriceCart(cartLines, items), [cartLines, items]);
  const zones = useMemo(
    () => zonesForCustomer(menu.settings, mode, delivery.mode),
    [menu.settings, mode, delivery.mode]
  );

  // Stable session ID
  const clientSessionId = useMemo(() => (slug ? getClientSessionId(slug) : ""), [slug]);

  // Online cycle status
  const { isOpen, setIsOpen, checking: isCheckingStatus, checkStatus } = useOnlineMenuStatus({
    slug,
  });

  // Load menu from RPC
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    void (async () => {
      const [{ data, error: rpcError }] = await Promise.all([
        supabase.rpc("get_public_digital_menu", { p_public_slug: slug }),
        checkStatus(),
      ]);
      if (!active) return;
      if (rpcError) {
        setError(rpcError.message || "No se pudo cargar el menú.");
        setLoading(false);
        return;
      }
      setMenu(asMenuPayload(data));
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [slug, checkStatus]);

  // Realtime: refresh menu on changes
  useEffect(() => {
    if (!menu.settings?.tenant_id) return;
    const channelName = `digital_menu:${menu.settings.tenant_id}`;
    let active = true;

    const channel = supabase.channel(channelName);

    const handleMenuChanged = (msg: unknown) => {
      if (!active) return;
      const m = msg as { meta?: { channel?: string } } | null;
      if (m?.meta?.channel && !m.meta.channel.includes(channelName)) return;
      void supabase
        .rpc("get_public_digital_menu", { p_public_slug: slug })
        .then(({ data, error: rpcError }) => {
          if (!rpcError && active) setMenu(asMenuPayload(data));
        });
    };

    channel
      .on("broadcast", { event: "menu_changed" }, handleMenuChanged)
      .subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          console.error("Realtime subscription failed:", status);
        }
      });

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [menu.settings?.tenant_id, slug]);

  // Check if this browser session already has an active in-store order
  useEffect(() => {
    if (!menu.settings?.tenant_id || !clientSessionId || mode.kind !== "table") return;

    void supabase
      .from("digital_orders")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", menu.settings.tenant_id)
      .eq("client_session_id", clientSessionId)
      .eq("status", "pending")
      .then(({ count }) => {
        setHasActiveInStoreOrder((count ?? 0) > 0);
      });
  }, [menu.settings?.tenant_id, clientSessionId, mode.kind, success]);

  // Cart actions
  function addItem(item: PublicMenuItem) {
    setSuccess(null);
    setCart((current) => addToCartWithNote(current, item, 1));
  }

  function addItemWithDetails(
    item: PublicMenuItem,
    qty: number,
    note?: string,
    opciones?: OptionSnapshot[],
  ) {
    setSuccess(null);
    setCart((current) => addToCartWithNote(current, item, qty, note, opciones));
  }

  function updateQuantity(lineId: string, quantity: number) {
    setCart((current) => updateCartLineQuantity(current, lineId, quantity));
  }

  function clearCart() {
    setCart([]);
  }

  // Place order
  async function placeOrder() {
    if (!customerName.trim()) {
      setError("Indica tu nombre para confirmar el pedido.");
      return;
    }
    if (cart.length === 0) {
      setError("Agrega al menos un producto al carrito.");
      return;
    }
    if (mode.kind === "table") {
      if (mesaCodigo.trim().length !== 4 || !/^\d{4}$/.test(mesaCodigo.trim())) {
        setError("El código de mesa debe ser de 4 dígitos.");
        return;
      }
      if (partySize === null) {
        setError("Elige la cantidad de personas para continuar.");
        return;
      }
    } else {
      const deliveryError = validateDeliveryDraft(delivery, customerPhone, zones);
      if (deliveryError) {
        setError(deliveryError);
        return;
      }
    }

    setPlacing(true);
    setError(null);
    setMesaCodeError(null);

    const rpcArgs = buildCreateOrderRpcArgs({
      slug,
      customerName,
      customerPhone,
      notes,
      cart,
      mode,
      partySize,
      mesaCodigo,
      clientSessionId,
      delivery,
    });

    const { data, error: rpcError } = await supabase.rpc(
      "create_public_digital_order",
      rpcArgs as Parameters<typeof supabase.rpc>[1]
    );

    setPlacing(false);

    if (rpcError) {
      const msg = rpcError.message || "No se pudo enviar el pedido.";
      if (isRestaurantClosedError(msg)) {
        setIsOpen(false);
        setError(RESTAURANT_CLOSED_MESSAGE);
        return;
      }
      if (msg.toLowerCase().includes("código de mesa incorrecto")) {
        setMesaCodeError("Código incorrecto. Verifica el código en la mesa.");
      } else if (msg.toLowerCase().includes("un pedido activo")) {
        setError("Ya tienes un pedido activo. Pide ayuda al personal para agregar más.");
      } else {
        setError(msg);
      }
      return;
    }

    const result = data as { order_id?: string; total?: number; numero_pedido?: number } | null;
    const currentTotal = getCartTotal(cart);
    const orderTotal = Number(result?.total ?? currentTotal);
    const numeroPedido = result?.numero_pedido ?? null;

    setRecentDishes(recordRecentOrder(slug, cart.map((line) => line.plato_id), new Date()));
    setCart([]);
    setNotes("");
    setMesaCodigo("");
    // Same choice and area for the next order; the exact spot is asked again.
    setDelivery({ ...EMPTY_DELIVERY_DRAFT, mode: delivery.mode, zoneId: delivery.zoneId });
    setHasActiveInStoreOrder(mode.kind === "table");
    setSuccess({
      message: `Pedido enviado. Total: ${formatCurrency(orderTotal, menu.settings?.currency ?? "DOP")}`,
      numeroPedido,
    });
  }

  // ── Render States ──────────────────────────────────────────────────────────

  if (isOpen === false) {
    return (
      <ClosedRestaurantState
        title={menu.settings?.title}
        logoUrl={menu.settings?.logo_url}
        onRetry={() => {
          void checkStatus().then((open) => {
            if (open) {
              void supabase
                .rpc("get_public_digital_menu", { p_public_slug: slug })
                .then(({ data, error: rpcErr }) => {
                  if (!rpcErr) setMenu(asMenuPayload(data));
                });
            }
          });
        }}
        isRetrying={isCheckingStatus}
      />
    );
  }

  if (loading) {
    return (
      <div className={publicMenuTheme.canvas} style={publicMenuTheme.rootStyle}>
        <div
          className={`${publicMenuTheme.deviceColumn} items-center justify-center p-6 text-center text-[#adaaaa]`}
          style={publicMenuTheme.rootStyle}
        >
          <div className="flex flex-col items-center gap-3">
            <div className="size-8 rounded-full border-2 border-[#ff906d] border-t-transparent animate-spin" />
            <p className="text-xs font-semibold text-[#adaaaa]">Cargando menú...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!menu.settings) {
    return (
      <div className={publicMenuTheme.canvas} style={publicMenuTheme.rootStyle}>
        <div
          className={`${publicMenuTheme.deviceColumn} items-center justify-center p-6 text-center`}
          style={publicMenuTheme.rootStyle}
        >
          <div className="w-full rounded-[20px] border border-[#262626] bg-[#131313] p-7 shadow-2xl">
            <p className="text-[10px] uppercase tracking-wider font-semibold text-[#adaaaa]">
              Menú no disponible
            </p>
            <h1 className={`mt-2 text-xl font-bold text-[#fafafa] ${publicMenuTheme.headingFontClass}`}>Este enlace no está activo.</h1>
            <p className="mt-2 text-xs text-[#adaaaa] leading-relaxed">
              Verifica el código QR o pide un enlace actualizado al restaurante.
            </p>
          </div>
        </div>
      </div>
    );
  }

  // Active in-store order blocker
  if (mode.kind === "table" && hasActiveInStoreOrder) {
    return (
      <div className={publicMenuTheme.canvas} style={publicMenuTheme.rootStyle}>
        <div
          className={`${publicMenuTheme.deviceColumn} items-center justify-center p-6 text-center`}
          style={publicMenuTheme.rootStyle}
        >
          <div className="w-full rounded-[20px] border border-[#262626] bg-[#131313] p-7 shadow-2xl">
            <div className="mx-auto size-14 rounded-full bg-[#2b160d] border border-[#5b2a17] text-[#ff906d] flex items-center justify-center text-2xl mb-4">
              ⏳
            </div>
            <h1 className={`text-xl font-bold text-[#fafafa] ${publicMenuTheme.headingFontClass}`}>Tu pedido está en camino</h1>
            <p className="mt-2 text-xs text-[#adaaaa] leading-relaxed">
              Ya tienes un pedido activo en la Mesa {mode.mesa}. Cuando esté listo, el personal te lo
              notificará.
            </p>
            <p className="mt-3 text-[11px] text-[#adaaaa]">
              Si necesitas agregar algo, solicita asistencia al camarero.
            </p>
            <button
              type="button"
              onClick={() => {
                if (typeof localStorage !== "undefined") {
                  localStorage.removeItem(`cb_session_${slug}`);
                }
                setHasActiveInStoreOrder(false);
                setSuccess(null);
              }}
              className="mt-6 text-xs text-[#adaaaa] hover:text-[#fafafa] underline cursor-pointer"
            >
              Soy un cliente diferente en esta mesa
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (mode.kind === "takeout" && !channelChosen) {
    return (
      <OrderChannelChooser
        title={menu.settings.title || menu.settings.business_name}
        logoUrl={menu.settings.logo_url}
        invalidMesa={mode.invalidMesa}
        onChoose={(deliveryMode) => {
          setDelivery((current) => ({ ...current, mode: deliveryMode }));
          setChannelChosen(true);
        }}
      />
    );
  }

  // Menu + Order Screen
  return (
    <PublicMenuOrderScreen
      settings={menu.settings}
      mode={mode}
      partySize={partySize}
      onPartySizeChange={setPartySize}
      items={items}
      cart={cart}
      onAddItem={addItem}
      onAddItemWithDetails={addItemWithDetails}
      recentDishes={recentDishes}
      onUpdateQuantity={updateQuantity}
      onClearCart={clearCart}
      customerName={customerName}
      onCustomerNameChange={setCustomerName}
      customerPhone={customerPhone}
      onCustomerPhoneChange={setCustomerPhone}
      notes={notes}
      onNotesChange={setNotes}
      mesaCodigo={mesaCodigo}
      onMesaCodigoChange={setMesaCodigo}
      mesaCodeError={mesaCodeError}
      delivery={delivery}
      onDeliveryChange={setDelivery}
      deliveryZones={zones}
      error={error}
      success={success}
      placing={placing}
      onPlaceOrder={() => void placeOrder()}
      onDismissSuccess={() => setSuccess(null)}
      contact={menu.contact}
      currencyFormatter={formatCurrency}
      slug={slug}
      tenantId={menu.settings?.tenant_id}
      isOpen={isOpen}
    />
  );
}
