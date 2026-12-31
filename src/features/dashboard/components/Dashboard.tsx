import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from "react";
import { toast } from "sonner";
import { useLocation, useNavigate } from "react-router";
import svgPaths from "../../../imports/svg-qgatbhef3k";
import { useVentaCartSearch } from "../../../app/context/VentaCartSearchContext";
import { useSucursal } from "../../../app/context/SucursalContext";

import { useLiveTables } from "../../../shared/hooks/useLiveTables";
import { applyOpenAccounts } from "../lib/openAccounts";
import { supabase } from "../../../shared/lib/supabase";
import { generateMesasConfig } from "../../tables/config/mesas";
import { loadCantidadMesas } from "../../../shared/lib/tenantMesasSettings";
import { useAuth, ensureAuthSessionFresh } from "../../../shared/hooks/useAuth";
import {
  buildFacturaReceiptHtml,
  buildComandaReceiptHtml,
  buildDispatchSlipHtml,
} from "../../../shared/lib/receiptTemplates";
import { getThermalPrintSettings } from "../../../shared/lib/thermalStorage";
import { printThermalHtml } from "../../../shared/lib/thermalPrint";
import { printKitchenComanda } from "../lib/printKitchenComanda";
import { printDispatchSlip } from "../../../shared/lib/dispatchSlip";
import {
  buildCartFromOrder,
  loadOrderToCharge,
  orderChargeNote,
  type OrderToCharge,
} from "../../pedidos/lib/chargeDigitalOrder";
import { mapAcceptOrderError } from "../../pedidos/lib/acceptOrderErrors";
import { loadTenantKitchenSettings } from "../../../shared/lib/tenantKitchenSettings";
import { printLocalInvoiceReceipt } from "../../../shared/lib/localInvoiceReceipt";
import { gateFiscalPrint, isEcfInvoiceDocument } from "../../../shared/lib/fiscalPrintGate";
import { useTenantCurrency } from "../../../shared/hooks/useTenantCurrency";
import { useTheme } from "../../../shared/context/ThemeContext";
import { buildPosCategoryTabs, suggestCategoryColor } from "../../../shared/lib/menuCategories";
import { MesaCloseAccountModal } from "../../billing/components/MesaCloseAccountModal";
import { canUseFeature } from "../../../shared/lib/planFeatures";
// DashboardTickerStrip removed
import {
  DEFAULT_CHECKOUT_ECF_TYPE,
  getCheckoutNcfTypeOptions,
  isNcfTypeActive,
  pickCheckoutNcfType,
  type NcfTypeCode,
} from "../../../shared/lib/ncf";
import {
  getFiscalCustomerIssue,
  resolveInvoiceCustomerName,
} from "../../billing/lib/fiscalCustomerRequirement";
import { loadTenantBillingSettings } from "../../../shared/lib/tenantBillingSettings";
import { calculateInvoiceTotals } from "../../../shared/lib/billingTotals";
import { type FiscalMode } from "../../../shared/lib/fiscalTypes";
import { resolveActiveFiscalMode, runFiscalEngine, buildEcfDocumentWrites } from "../../../shared/lib/fiscalEngine";
import { resolveInitialSkipFiscal, resolveTogglesAfterSkipChange, shouldRunCheckoutFiscal } from "../../../shared/lib/checkoutFiscalSkip";
import { getLocalFirstStatusSnapshot, readLocalMirror, readLocalOutbox, getDeviceId, shouldReadLocalFirst, LOCAL_NCF_RESERVED_PAYLOAD_FLAG, type LocalFirstWrite } from "../../../shared/lib/localFirst";
import { hasOpenCycle, tableOrderBlockedReason } from "../../cierre/lib/openCycle";
import { readLocalPlatos, readLocalMenuCategories } from "../../soporte/lib/catalogLocal";
import { readLocalMesasEstado, readLocalConsumos, saveLocalConsumos, saveLocalComanda, deleteLocalConsumo } from "../../../shared/lib/ordersLocal";
import { commitCheckout } from "../../../shared/lib/checkoutCommit";
import { createSingleFlight } from "../../../shared/lib/singleFlight";
import { getNextFacturaNumber } from "../../../shared/lib/invoiceNumber";
import { writePosMutationLocalFirst } from "../../pos/lib/localFirstMutations";
import { buildOrderWrites, persistOrderWrites, splitCartByDestination } from "../../pos/lib/orderWrites";
import { parseOptionSnapshot, type ModifierGroup } from "../../menu/lib/modifiers";
import { useDishModifiers } from "../../pos/hooks/useDishModifiers";
import {
  addCartLine,
  changeCartLineQty,
  getCartSubtotal,
  getDishCountInCart,
  removeCartLine,
  resolveDishTapAction,
  updateCartLine,
  type PosCartLine,
} from "../../pos/lib/cartLines";
import {
  ModifierPickerDialog,
  type ModifierPickerConfirmPayload,
} from "../../pos/components/ModifierPickerDialog";
import { CartLineOptionsSummary } from "../../pos/components/CartLineOptionsSummary";
import { groupConsumosForFactura } from "../../billing/lib/groupConsumosForFactura";
import { cacheLogoFromUrl } from "../../../shared/lib/logoCache";
import { hasSalesAccess, normalizeTenantRol } from "../../../shared/lib/roleNav";
import { isDesktopCloudUnavailable, isDesktopRuntime } from "../../../shared/lib/cloudAvailability";
import { CustomerSelect } from "../../clientes/components/CustomerSelect";
import type { Customer } from "../../clientes/lib/customers";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";

interface Plato {
  id: number;
  nombre: string;
  precio: number;
  categoria: string;
  disponible: boolean;
  va_a_cocina: boolean;
  sucursal_id?: string | null;
}

interface MenuCategoryRow {
  id: string;
  tenant_id: string;
  nombre: string;
  color: string;
  sort_order: number;
  sucursal_id?: string | null;
}

interface MesaBasic {
  id: string;
  numero: number;
  estado: string;
  fusionada?: boolean;
  fusion_padre_id?: string | null;
  fusion_hijos?: string[];
  deuda_pendiente?: number;
  items_pendientes?: number;
}

type CartItem = PosCartLine<Plato>;

interface Consumo {
  id: string;
  /** Coincide con columna `mesa_numero` en BD (no existe mesa_id en consumos). */
  mesa_numero: number | null;
  comanda_id: string | null;
  plato_id: number;
  nombre: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  tipo: 'cocina' | 'directo';
  estado: 'pedido' | 'enviado_cocina' | 'listo' | 'entregado' | 'pagado';
  factura_id: string | null;
  created_at: string;
  created_by_auth_user_id?: string | null;
  sucursal_id?: string | null;
  opciones?: unknown;
}

const ITBIS = 0.18;
function canDeleteOpenConsumo(
  rol: string | null | undefined,
  salesAccessGranted: boolean,
  userId: string | null | undefined,
  consumo: Consumo,
) {
  const normalizedRole = normalizeTenantRol(rol ?? null);
  const isOpenUnbilled = consumo.factura_id == null && consumo.estado !== "pagado";
  if (!isOpenUnbilled) return false;
  if (normalizedRole === "admin") return true;
  const isDeletingStaff = normalizedRole === "mesero" || hasSalesAccess(rol ?? null, salesAccessGranted);
  return Boolean(userId && isDeletingStaff && consumo.created_by_auth_user_id === userId);
}

const LIVE_ACCOUNT_TABLES = ["consumos"] as const;

export function Dashboard() {
  const { query: cartSearchQuery } = useVentaCartSearch();
  const { tenantId, user, rol, salesAccessGranted, plan, loading: authLoading } = useAuth();
  const { activeSucursalId, loading: sucursalLoading } = useSucursal();
  const location = useLocation();
  const navigate = useNavigate();
  const { theme } = useTheme();
  const { formatMoney, currencySymbol } = useTenantCurrency();
  const isDark = theme === "dark";
  const [platos, setPlatos] = useState<Plato[]>([]);
  const [menuCategories, setMenuCategories] = useState<MenuCategoryRow[]>([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuLoadError, setMenuLoadError] = useState(false);
  const [mesas, setMesas] = useState<MesaBasic[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  /** Digital order being charged. Its cart is locked: it must match what the customer ordered. */
  const [orderToCharge, setOrderToCharge] = useState<OrderToCharge | null>(null);
  const [pickerTarget, setPickerTarget] = useState<{
    mode: "add" | "edit";
    plato: Plato;
    groups: ModifierGroup[];
    line?: CartItem;
  } | null>(null);
  const [posModifierPickerEnabled, setPosModifierPickerEnabled] = useState(true);
  const { groupsForDish } = useDishModifiers(tenantId, plan, { pickerEnabled: posModifierPickerEnabled });
  const [activeCategory, setActiveCategory] = useState("Todos");
  const [selectedMesa, setSelectedMesa] = useState<MesaBasic | null>(null);
  const [sending, setSending] = useState(false);
  const [sentOk, setSentOk] = useState(false);
  const [kitchenClosed, setKitchenClosed] = useState(false);
  const [charging, setCharging] = useState(false);
  const [runCharge] = useState(createSingleFlight);
  /** The cart already invoiced: a late click must not charge it again before React clears it. */
  const chargedCartRef = useRef<typeof cart | null>(null);
  const [chargeOk, setChargeOk] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<
    "efectivo" | "tarjeta" | "digital" | "transferencia" | "fiado"
  >("efectivo");
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showConsumosModal, setShowConsumosModal] = useState(false);
  const [showMesaDropdown, setShowMesaDropdown] = useState(false);
  const [mesaConsumos, setMesaConsumos] = useState<Consumo[]>([]);
  const [mesaAccountLoading, setMesaAccountLoading] = useState(false);
  /** Partes para ticket “separar cuenta” (solo referencia en carrito; reparte ítems en ronda, no el monto). */
  const [isTakeout, setIsTakeout] = useState(false);
  const [deletingConsumoId, setDeletingConsumoId] = useState<string | null>(null);
  /** Por defecto sin ITBIS en totales y factura; se activa desde el carrito. */
  const [cartItbisEnabled, setCartItbisEnabled] = useState(false);
  /** Por defecto sin propina legal; se activa desde Ajustes o por cobro. */
  const [cartPropinaEnabled, setCartPropinaEnabled] = useState(false);
  const [itbisIncluded, setItbisIncluded] = useState(false);
  const [kitchenEnabled, setKitchenEnabled] = useState(true);
  const [tenantNcfFiscalActive, setTenantNcfFiscalActive] = useState(false);
  const [solicitaComprobante, setSolicitaComprobante] = useState(false);
  const [skipFiscal, setSkipFiscal] = useState(false);
  const [selectedNcfType, setSelectedNcfType] = useState<NcfTypeCode>(DEFAULT_CHECKOUT_ECF_TYPE);
  const [ncfTiposActivos, setNcfTiposActivos] = useState<Record<string, boolean>>({});
  const [ecfAuthorizedTypes, setEcfAuthorizedTypes] = useState<string[] | null>(null);
  const [fiscalMode, setFiscalMode] = useState<FiscalMode>("internal_receipt");
  const [certificateId, setCertificateId] = useState<string | null>(null);

  // Business setting "Sin comprobante por defecto": the switch returns to this value after every sale.
  const [skipFiscalDefault, setSkipFiscalDefault] = useState(false);
  // Charging before the billing settings arrive would use the wrong ITBIS and receipt type.
  const [billingReady, setBillingReady] = useState(false);

  const toggleSkipFiscal = () => {
    const next = !skipFiscal;
    setSkipFiscal(next);
    const effects = resolveTogglesAfterSkipChange(next);
    setCartItbisEnabled(effects.itbisEnabled);
    if (effects.clearSolicitaComprobante) {
      setSolicitaComprobante(false);
    }
  };

  const resetSkipFiscal = () => {
    setSkipFiscal(skipFiscalDefault);
    setSolicitaComprobante(false);
    if (skipFiscalDefault) setCartItbisEnabled(false);
  };

  const checkoutNcfOptions = useMemo(
    () =>
      getCheckoutNcfTypeOptions({
        fiscalMode,
        activeMap: ncfTiposActivos,
        ecfAuthorizedTypes,
      }),
    [fiscalMode, ncfTiposActivos, ecfAuthorizedTypes]
  );

  useEffect(() => {
    if (checkoutNcfOptions.length > 0 && !checkoutNcfOptions.some((o) => o.codigo === selectedNcfType)) {
      const next = pickCheckoutNcfType(checkoutNcfOptions, solicitaComprobante);
      if (next) setSelectedNcfType(next);
    }
  }, [checkoutNcfOptions, selectedNcfType, solicitaComprobante]);

  const [takeoutCustomer, setTakeoutCustomer] = useState<Customer | null>(null);
  const [takeoutCustomerName, setTakeoutCustomerName] = useState("");
  const [cashReceivedInput, setCashReceivedInput] = useState("");
  const [orderNotes, setOrderNotes] = useState("");

  const fiscalCustomerIssue = getFiscalCustomerIssue({
    fiscalActive: tenantNcfFiscalActive,
    solicitaComprobante,
    ncfType: selectedNcfType,
    customer: takeoutCustomer,
  });
  const [deleteConfirm, setDeleteConfirm] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    variant?: "danger" | "primary";
  }>({ open: false, title: "", message: "", onConfirm: () => {} });

  useEffect(() => {
    if (authLoading || !tenantId) return;

    let cancelled = false;

    void loadTenantKitchenSettings(tenantId).then((val) => {
      if (!cancelled) setKitchenEnabled(val);
    });

    void loadTenantBillingSettings(tenantId).then(async (settings) => {
      if (cancelled) return;

      // "Sin comprobante por defecto" starts the switch ON, which also keeps ITBIS off (still toggleable).
      const skipByDefault = resolveInitialSkipFiscal(settings?.sinComprobantePorDefecto);
      setSkipFiscalDefault(skipByDefault);
      setCartItbisEnabled(skipByDefault ? false : (settings?.defaultItbisEnabled ?? false));
      setCartPropinaEnabled(settings?.defaultPropinaEnabled ?? false);
      setItbisIncluded(settings?.itbisIncluded ?? false);
      setPosModifierPickerEnabled(settings?.posModifierPickerEnabled ?? true);
      const isOnline = navigator.onLine;
      const { mode, certificateId: certId } = await resolveActiveFiscalMode(tenantId, settings, isOnline, rol);
      setFiscalMode(mode);
      setCertificateId(certId);
      setTenantNcfFiscalActive(mode !== "internal_receipt");
      const activeMap = settings?.ncfTiposActivos ?? {};
      setNcfTiposActivos(activeMap);
      const authorized = settings?.ecfAuthorizedTypes ?? null;
      setEcfAuthorizedTypes(authorized);

      const options = getCheckoutNcfTypeOptions({
        fiscalMode: mode,
        activeMap,
        ecfAuthorizedTypes: authorized,
      });
      const defaultType = pickCheckoutNcfType(options, false);
      if (defaultType) {
        setSelectedNcfType(defaultType);
      }
      setSolicitaComprobante(false);
      setSkipFiscal(skipByDefault);
    }).finally(() => {
      if (!cancelled) setBillingReady(true);
    });

    // Proactively cache the tenant logo for offline printing
    void (async () => {
      try {
        const localTenants = await readLocalMirror<any>(tenantId, "tenants").catch(() => []);
        const t = localTenants.find((row: any) => row.id === tenantId);
        if (t?.logo_url) void cacheLogoFromUrl(t.logo_url);
      } catch { /* best effort */ }
    })();

    return () => {
      cancelled = true;
    };
  }, [authLoading, tenantId, rol]);

  useEffect(() => {
    // Set initial to empty since it depends on the database
    setMesas([]);
    setPlatos([]);
    setMenuCategories([]);
    setMenuLoading(true);
    setMenuLoadError(false);
 
    // Esperar a que auth y sucursales terminen antes de decidir si cargar o mostrar estado vacío.
    if (authLoading || !tenantId || sucursalLoading) return;

    if (!activeSucursalId) {
      setMenuLoading(false);
      return;
    }
 
    let cancelled = false;
 
    const load = async () => {
      // Revalidar sesión en segundo plano sin bloquear el renderizado local-first
      void ensureAuthSessionFresh();
 
      const snapshot = await getLocalFirstStatusSnapshot(tenantId);
      const localMode = snapshot.status === "history_complete" || snapshot.status === "ready_history_syncing";
      const outbox = localMode ? await readLocalOutbox(tenantId).catch(() => []) : [];
      const hasPendingConsumos = outbox.some((entry) =>
        entry.table_name === "consumos" &&
        (entry.status === "pending" || entry.status === "syncing" || entry.status === "error")
      );
      const useLocalRead = await shouldReadLocalFirst(tenantId, ["platos", "menu_categories", "mesas_estado"]);
      const useLocalOpenConsumos = await shouldReadLocalFirst(tenantId, ["consumos"]) || hasPendingConsumos;
 
      let [platosData, categoriasData, estadosData, consumosData, cantidadMesas] = await Promise.all([
        useLocalRead
          ? readLocalPlatos(tenantId).then(rows => (rows as unknown as Plato[]).filter(r => !r.sucursal_id || r.sucursal_id === activeSucursalId))
          : supabase
              .from("platos")
              .select("*")
              .eq("tenant_id", tenantId)
              .eq("sucursal_id", activeSucursalId)
              .eq("disponible", true)
              .order("categoria")
              .then(r => r.data ?? []),
        useLocalRead
          ? readLocalMenuCategories(tenantId).then(rows => (rows as unknown as MenuCategoryRow[]).filter(r => !r.sucursal_id || r.sucursal_id === activeSucursalId))
          : supabase
              .from("menu_categories")
              .select("id, tenant_id, nombre, color, sort_order")
              .eq("tenant_id", tenantId)
              .eq("sucursal_id", activeSucursalId)
              .order("sort_order")
              .order("nombre")
              .then(r => r.data ?? []),
        useLocalRead
          ? readLocalMesasEstado(tenantId, activeSucursalId).then(rows => rows.filter(r => !r.sucursal_id || r.sucursal_id === activeSucursalId))
          : supabase
              .from("mesas_estado")
              .select("*")
              .eq("tenant_id", tenantId)
              .eq("sucursal_id", activeSucursalId)
              .then(r => r.data ?? []),
        useLocalOpenConsumos
          ? readLocalConsumos(tenantId, { sucursalId: activeSucursalId, unpaidOnly: true })
              .then(rows => rows.filter(row => row.estado !== "pagado" && (!row.sucursal_id || row.sucursal_id === activeSucursalId)))
          : supabase
              .from("consumos")
              .select("mesa_numero, subtotal")
              .eq("tenant_id", tenantId)
              .eq("sucursal_id", activeSucursalId)
              .neq("estado", "pagado")
              .then(r => r.data ?? []),
        loadCantidadMesas(tenantId),
      ]);

      const isCloudDown = await isDesktopCloudUnavailable();
      if (useLocalRead && (platosData as Plato[]).filter(p => p.disponible).length === 0 && navigator.onLine && !isCloudDown) {
        const [serverPlatosRes, serverCategoriesRes] = await Promise.all([
          supabase
            .from("platos")
            .select("*")
            .eq("tenant_id", tenantId)
            .eq("sucursal_id", activeSucursalId)
            .eq("disponible", true)
            .order("categoria"),
          supabase
            .from("menu_categories")
            .select("id, tenant_id, nombre, color, sort_order, sucursal_id")
            .eq("tenant_id", tenantId)
            .eq("sucursal_id", activeSucursalId)
            .order("sort_order")
            .order("nombre"),
        ]);

        if (!serverPlatosRes.error && (serverPlatosRes.data?.length ?? 0) > 0) {
          platosData = serverPlatosRes.data ?? [];
          categoriasData = serverCategoriesRes.data ?? [];
        }
      }
 
      if (cancelled) return;
 
      const availablePlatos = (platosData as Plato[]).filter(p => p.disponible);
      setPlatos(availablePlatos);
      setMenuCategories(categoriasData as MenuCategoryRow[]);
 
      const configArray = generateMesasConfig(cantidadMesas);
      let currentMesas: MesaBasic[] = configArray.map((config) => ({
        id: config.id.toString(),
        numero: config.numero,
        estado: 'libre',
        fusionada: false,
        fusion_padre_id: null,
        fusion_hijos: [],
        deuda_pendiente: 0,
        items_pendientes: 0,
      }));

      const deudaPorNumero = new Map<number, { deuda: number; items: number }>();
      for (const row of consumosData) {
        const mn = row.mesa_numero ?? 0;
        if (mn <= 0) continue;
        const cur = deudaPorNumero.get(mn) ?? { deuda: 0, items: 0 };
        cur.deuda += Number(row.subtotal);
        cur.items += 1;
        deudaPorNumero.set(mn, cur);
      }

      if (estadosData && estadosData.length > 0) {
        // Crear mapa de estados por ID
        const estadosMap = new Map<number, any>();
        for (const e of estadosData) {
          estadosMap.set(e.id, e);
        }

        // La ocupacion se deriva de consumos pendientes; mesas_estado conserva fusion/layout.
        currentMesas = currentMesas.map((m) => {
          const estadoDB = estadosMap.get(parseInt(m.id));
          const agg = deudaPorNumero.get(m.numero);
          if (estadoDB) {
            return {
              ...m,
              estado: agg && agg.items > 0 ? 'ocupada' : 'libre',
              deuda_pendiente: agg?.deuda ?? 0,
              items_pendientes: agg?.items ?? 0,
            };
          }
          return {
            ...m,
            estado: agg && agg.items > 0 ? 'ocupada' : 'libre',
            deuda_pendiente: agg?.deuda ?? 0,
            items_pendientes: agg?.items ?? 0,
          };
        });
      } else if (deudaPorNumero.size > 0) {
        currentMesas = currentMesas.map((m) => {
          const agg = deudaPorNumero.get(m.numero);
          return {
            ...m,
            estado: agg && agg.items > 0 ? 'ocupada' : 'libre',
            deuda_pendiente: agg?.deuda ?? 0,
            items_pendientes: agg?.items ?? 0,
          };
        });
      }
      
      setMesas(currentMesas);
      setMenuLoading(false);
    };

    load().catch((error) => {
      console.error(error);
      if (!cancelled) {
        setMenuLoadError(true);
        setMenuLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [authLoading, tenantId, activeSucursalId, sucursalLoading]);

  // Once per navigation: loading the account updates `mesas`, which must not select (and clear) it again.
  const handledNavigationRef = useRef<string | null>(null);
  useEffect(() => {
    const mesaNumero = (location.state as { selectMesaNumero?: number } | null)?.selectMesaNumero;
    if (!mesaNumero || handledNavigationRef.current === location.key) return;
    const mesaToSelect = mesas.find((m) => m.numero === mesaNumero);
    if (!mesaToSelect) return;
    handledNavigationRef.current = location.key;
    setSelectedMesa(mesaToSelect);
  }, [mesas, location.state, location.key]);

  // "Cobrar" in Pedidos opens Venta with the accepted order ready to charge.
  useEffect(() => {
    const orderId = (location.state as { chargeDigitalOrderId?: string } | null)?.chargeDigitalOrderId;
    if (!orderId || !tenantId || !activeSucursalId || menuLoading) return;
    if (handledNavigationRef.current === location.key) return;
    handledNavigationRef.current = location.key;
    void loadOrderToCharge(orderId, tenantId, activeSucursalId)
      .then((result) => {
        if (!result.ok) {
          toast.error(result.message);
          return;
        }
        setSelectedMesa(null);
        setMesaConsumos([]);
        setIsTakeout(true);
        setOrderToCharge(result.order);
        setCart(buildCartFromOrder(result.order.items, platos));
      })
      .catch((error) => toast.error(mapAcceptOrderError(error)))
      // A page reload must not bring back an order that was already handled.
      .finally(() => navigate(location.pathname, { replace: true, state: null }));
  }, [location.state, location.key, location.pathname, tenantId, activeSucursalId, menuLoading, platos, navigate]);

  function leaveOrderToCharge() {
    setOrderToCharge(null);
    setCart([]);
    setIsTakeout(false);
  }

  const categoryOrder = menuCategories.map((category) => category.nombre);
  const categoryColorMap = useMemo(
    () => new Map(menuCategories.map((category) => [category.nombre, category.color])),
    [menuCategories]
  );
  const categories = buildPosCategoryTabs(categoryOrder, platos.map((p) => p.categoria));

  const getCatColor = useCallback(
    (cat: string) => categoryColorMap.get(cat) ?? suggestCategoryColor(cat),
    [categoryColorMap]
  );

  const cartSearchNorm = cartSearchQuery.trim().toLowerCase();

  /** Sin búsqueda: respeta la categoría. Con búsqueda: toda la carta (evita choque categoría vs texto). */
  const filteredPlatosForGrid = useMemo(() => {
    const byCategory =
      activeCategory === "Todos"
        ? platos
        : platos.filter((p) => p.categoria === activeCategory);
    if (!cartSearchNorm) return byCategory;
    return platos.filter((p) => {
      const n = p.nombre.toLowerCase();
      const c = p.categoria.toLowerCase();
      return n.includes(cartSearchNorm) || c.includes(cartSearchNorm);
    });
  }, [platos, activeCategory, cartSearchNorm]);

  const cartSubtotal = getCartSubtotal(cart);
  const billItbisRate = cartItbisEnabled ? ITBIS : 0;
  const { total: cartTotal } = calculateInvoiceTotals({
    subtotal: cartSubtotal,
    itbisRate: billItbisRate,
    propinaEnabled: cartPropinaEnabled,
    itbisIncluded,
  });

  const cuentaSubtotal = mesaConsumos.reduce((s, c) => s + Number(c.subtotal), 0);
  const hasCuentaEnMesa = Boolean(selectedMesa && mesaConsumos.length > 0);
  const panelBillSubtotal = hasCuentaEnMesa ? cuentaSubtotal : cartSubtotal;
  const { itbis: _panelBillItbis, propina: _panelBillPropina, total: _panelBillTotal } = calculateInvoiceTotals({
    subtotal: panelBillSubtotal,
    itbisRate: billItbisRate,
    propinaEnabled: cartPropinaEnabled,
    itbisIncluded,
  });

  const hasCartItems = cart.length > 0;
  const canSendCartToMesa = Boolean(selectedMesa && hasCartItems);

  const showEmptyHint =
    !hasCartItems &&
    (!selectedMesa || mesaAccountLoading || mesaConsumos.length === 0);

  const showOrderFooter =
    hasCartItems || hasCuentaEnMesa;

  function handleDishTap(plato: Plato) {
    if (orderToCharge) {
      toast("Cobra o quita el pedido digital antes de agregar otros platos.");
      return;
    }
    const action = resolveDishTapAction(plato, groupsForDish(plato.id));
    if (action.type === "open_picker") {
      setPickerTarget({
        mode: "add",
        plato: action.plato,
        groups: action.groups,
      });
      return;
    }
    setCart((prev) => addCartLine(prev, { plato: action.plato }));
  }

  function handleEditCartLine(item: CartItem) {
    const groups = groupsForDish(item.plato.id);
    if (groups.length === 0) return;
    setPickerTarget({
      mode: "edit",
      plato: item.plato,
      groups,
      line: item,
    });
  }

  function handlePickerConfirm(payload: ModifierPickerConfirmPayload) {
    if (!pickerTarget) return;
    if (pickerTarget.mode === "edit" && pickerTarget.line) {
      const targetLineId = pickerTarget.line.lineId;
      setCart((prev) =>
        updateCartLine(prev, targetLineId, {
          opciones: payload.opciones,
          unitPrice: payload.unitPrice,
          cantidad: payload.cantidad,
          nota: payload.nota,
        }),
      );
    } else {
      setCart((prev) =>
        addCartLine(prev, {
          plato: pickerTarget.plato,
          opciones: payload.opciones,
          unitPrice: payload.unitPrice,
          cantidad: payload.cantidad,
          nota: payload.nota,
        }),
      );
    }
    setPickerTarget(null);
  }

  function changeQty(lineId: string, delta: number) {
    setCart((prev) => changeCartLineQty(prev, lineId, delta));
  }

  function removeItem(lineId: string) {
    setCart((prev) => removeCartLine(prev, lineId));
  }

  async function syncMesaStateFromOpenAccount(mesaId: string, mesaNumero: number) {
    if (!tenantId || !activeSucursalId) return;
    const rows = await readLocalConsumos(tenantId, {
      sucursalId: activeSucursalId,
      mesaNumero,
      unpaidOnly: true,
    });
    const deuda_pendiente = rows.reduce((s, r) => s + Number(r.subtotal ?? 0), 0);
    const items_pendientes = rows.length;
    const estado = items_pendientes > 0 ? "ocupada" : "libre";
    setMesas((prev) =>
      prev.map((m) =>
        m.id === mesaId ? { ...m, estado, deuda_pendiente, items_pendientes } : m
      )
    );

    const mesaEstadoRow = {
      id: parseInt(mesaId, 10),
      estado,
      tenant_id: tenantId,
      sucursal_id: activeSucursalId,
      updated_at: new Date().toISOString(),
    };
    await writePosMutationLocalFirst({
      tenantId,
      tableName: "mesas_estado",
      rowId: String(mesaEstadoRow.id),
      op: "upsert",
      payload: mesaEstadoRow,
      authUserId: user?.id ?? null,
      deviceId: await getDeviceId(),
    });

    setMesas((prev) =>
      prev.map((m) =>
        m.id === mesaId ? { ...m, estado, deuda_pendiente, items_pendientes } : m
      )
    );
  }

  // Cargar consumos de una mesa (cuenta abierta en POS)
  const loadTableConsumption = useCallback(
    async (mesaNumero: number, { throwOnError = false } = {}): Promise<Consumo[]> => {
      if (!tenantId || !activeSucursalId) return [];
      try {
        const localRows = await readLocalConsumos(tenantId, {
          sucursalId: activeSucursalId,
          mesaNumero,
          unpaidOnly: true,
          throwOnError,
        });
        if (localRows && (localRows.length > 0 || isDesktopRuntime())) {
          return localRows
            .filter((row) => Number(row.mesa_numero) === mesaNumero && (!row.sucursal_id || row.sucursal_id === activeSucursalId || row.sucursal_id === "main-process-default"))
            .filter((row) => row.estado !== "pagado")
            .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at))) as unknown as Consumo[];
        }
      } catch (err) {
        if (throwOnError) throw err;
        console.warn("[Dashboard] Error leyendo consumos locales:", err);
      }
      const { data, error } = await supabase
         .from("consumos")
         .select("*")
         .eq("tenant_id", tenantId)
         .or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`)
         .eq("mesa_numero", mesaNumero)
         .neq("estado", "pagado")
         .order("created_at", { ascending: true });

      if (error && throwOnError) throw error;
      if (error || !data) return [];
      return data as Consumo[];
    },
    [tenantId, activeSucursalId]
  );

  // What a waiter or another register adds, removes or charges shows up here without reopening the table.
  const selectedMesaRef = useRef(selectedMesa);
  useLayoutEffect(() => {
    selectedMesaRef.current = selectedMesa;
  }, [selectedMesa]);
  const liveRequest = useRef(0);
  const refreshLiveAccounts = async () => {
    if (!tenantId || !activeSucursalId) return;
    const request = ++liveRequest.current;
    const mesa = selectedMesaRef.current;
    try {
      // One read serves every table button and the open account.
      const openRows = await readLocalConsumos(tenantId, { sucursalId: activeSucursalId, unpaidOnly: true, throwOnError: true });
      let accountRows = mesa ? (openRows.filter((row) => Number(row.mesa_numero) === mesa.numero) as unknown as Consumo[]) : null;
      // Old dishes without a branch are only found by the table's own read.
      if (mesa && accountRows?.length === 0) accountRows = await loadTableConsumption(mesa.numero, { throwOnError: true });
      if (request !== liveRequest.current) return;
      setMesas((prev) => applyOpenAccounts(prev, openRows));
      if (accountRows && selectedMesaRef.current?.id === mesa?.id) setMesaConsumos(accountRows);
    } catch (err) {
      // Keep what is on screen: an unreadable account is not an empty one.
      console.warn("[Dashboard] No se pudo actualizar la cuenta en vivo:", err);
    }
  };
  useLiveTables(tenantId, LIVE_ACCOUNT_TABLES, () => void refreshLiveAccounts());

  useEffect(() => {
    if (!selectedMesa) {
      setMesaConsumos([]);
      setMesaAccountLoading(false);
      return;
    }
    let cancelled = false;
    setMesaConsumos([]);
    setMesaAccountLoading(true);
    void loadTableConsumption(selectedMesa.numero).then((rows) => {
      if (!cancelled) {
        setMesaConsumos(rows);
        const deuda_pendiente = rows.reduce((sum, row) => sum + Number(row.subtotal), 0);
        const items_pendientes = rows.length;
        setMesas((prev) =>
          prev.map((mesa) =>
            mesa.id === selectedMesa.id
              ? {
                  ...mesa,
                  estado: items_pendientes > 0 ? "ocupada" : "libre",
                  deuda_pendiente,
                  items_pendientes,
                }
              : mesa
          )
        );
        setMesaAccountLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedMesa?.id, selectedMesa?.numero, loadTableConsumption]);

  async function refreshMesaDebt(mesaId: string, mesaNumero: number) {
    await syncMesaStateFromOpenAccount(mesaId, mesaNumero);
  }

  async function deleteConsumo(consumoId: string) {
    if (!tenantId || !selectedMesa || !activeSucursalId) return;
    const consumo = mesaConsumos.find((c) => c.id === consumoId);
    if (!consumo) return;

    if (!canDeleteOpenConsumo(rol, salesAccessGranted, user?.id, consumo)) {
      setDeleteConfirm({
        open: true,
        title: "Sin Permiso",
        message: "No tienes permiso para eliminar este consumo o ya fue facturado.",
        variant: "primary",
        onConfirm: () => setDeleteConfirm(s => ({ ...s, open: false })),
      });
      return;
    }

    setDeleteConfirm({
      open: true,
      title: "Eliminar Consumo",
      message: `¿Eliminar "${consumo.cantidad}× ${consumo.nombre}" de la cuenta?\n\nEsta acción no se puede deshacer.`,
      onConfirm: async () => {
        setDeleteConfirm(s => ({ ...s, open: false }));
        setDeletingConsumoId(consumoId);

        try {
          // SQLite-local-first delete + outbox, so the item leaves the panel's
          // SQLite read immediately instead of reappearing until the next pull.
          await deleteLocalConsumo(tenantId!, consumoId);
        } catch (error) {
          const message = error instanceof Error ? error.message : "Error desconocido";
          console.error("Error al eliminar consumo:", error);
          setDeleteConfirm({
            open: true,
            title: "Error",
            message: `Error al eliminar: ${message}`,
            variant: "primary",
            onConfirm: () => setDeleteConfirm(s => ({ ...s, open: false })),
          });
          setDeletingConsumoId(null);
          return;
        }

        // Update local state
        setMesaConsumos((prev) => prev.filter((c) => c.id !== consumoId));
        if (selectedMesa) {
          await refreshMesaDebt(selectedMesa.id, selectedMesa.numero);
        }
        setDeletingConsumoId(null);
      },
    });
  }

  /** Totales del modal "para llevar" (sin mesa). */
  function calculateTakeoutTotals() {
    const subtotal = getCartSubtotal(cart);
    const rate = cartItbisEnabled ? ITBIS : 0;
    return calculateInvoiceTotals({ subtotal, itbisRate: rate, propinaEnabled: cartPropinaEnabled, itbisIncluded });
  }

  function parseOptionalCashReceived(total: number, isFiado: boolean = false): { amount: number | null; change: number | null } | null {
    const raw = cashReceivedInput.trim();
    if (raw === "") return { amount: null, change: null };

    const amount = Number(raw.replace(",", "."));
    if (!Number.isFinite(amount) || amount < 0) {
      alert("El dinero recibido debe ser un monto válido.");
      return null;
    }
    if (!isFiado && amount < total) {
      alert("El dinero recibido no puede ser menor al total.");
      return null;
    }
    if (isFiado && amount >= total) {
      alert("Si el monto cubre o supera el total, por favor seleccioná Efectivo u otro medio de pago.");
      return null;
    }

    return { amount, change: Math.max(0, amount - total) };
  }

  async function sendToKitchen() {
    if (!selectedMesa || cart.length === 0 || !activeSucursalId) return;
    if (!tenantId) {
      alert("No se pudo enviar: sesión sin negocio asignado.");
      return;
    }
    const tid = tenantId;
    setSending(true);
    setKitchenClosed(false);

    const blocked = await tableOrderBlockedReason(tid, activeSucursalId);
    if (blocked) {
      toast.error(blocked);
      setSending(false);
      return;
    }

    // Separar items: cocina vs directo
    const { kitchenItems } = splitCartByDestination(cart, kitchenEnabled);

    // Guardia de cocina cerrada (necesita red/estado): se queda en el componente.
    if (kitchenItems.length > 0) {
      let cocinaActiva = true;
      try {
        if (!navigator.onLine) {
          const localCocina = await readLocalMirror<{ activa?: boolean; sucursal_id?: string | null }>(tid, "cocina_estado");
          cocinaActiva = localCocina.find(r => r.sucursal_id === activeSucursalId)?.activa !== false;
        } else {
          const { data: estadoData } = await supabase
            .from("cocina_estado")
            .select("activa")
            .eq("tenant_id", tid)
            .eq("sucursal_id", activeSucursalId)
            .limit(1);
          cocinaActiva = estadoData?.[0]?.activa !== false;
        }
      } catch {
        const localCocina = await readLocalMirror<{ activa?: boolean; sucursal_id?: string | null }>(tid, "cocina_estado").catch(() => []);
        cocinaActiva = localCocina.find(r => r.sucursal_id === activeSucursalId)?.activa !== false;
      }

      if (!cocinaActiva) {
        setKitchenClosed(true);
        setSending(false);
        return;
      }
    }

    // Construir y persistir la orden por el camino SQLite local-first (write +
    // outbox en una transacción). La comanda se imprime DESPUÉS del refresco del
    // panel para que los items salgan en naranja al instante, sin esperar la red
    // ni la impresora. Toda la lógica de armado está cubierta por orderWrites.test.
    const orderWrites = buildOrderWrites(cart, {
      tenantId: tid,
      sucursalId: activeSucursalId,
      mesaNumero: selectedMesa.numero,
      userId: user?.id ?? null,
      notes: orderNotes,
      kitchenEnabled,
    });
    try {
      await persistOrderWrites(
        { saveComanda: saveLocalComanda, saveConsumos: saveLocalConsumos },
        tid,
        orderWrites,
      );
    } catch (error) {
      // The cart stays: nothing is printed or shown as sent unless the account has it.
      toast.error(error instanceof Error ? error.message : "No se pudo enviar la orden.");
      setSending(false);
      return;
    }
    const comandaToPrint = orderWrites.comanda;

    // Limpiar SOLO el carrito (todo fue enviado)
    setCart([]);
    setOrderNotes("");
    setSentOk(true);
    setTimeout(() => setSentOk(false), 3000);
    setSending(false);

    // Reflejar la cuenta en el panel de inmediato (lectura local SQLite).
    const consumosActualizados = await loadTableConsumption(selectedMesa.numero);
    setMesaConsumos(consumosActualizados);

    // Imprimir la comanda o el papelito de despacho y refrescar la deuda de la mesa en segundo plano:
    // ni la red (encabezado del negocio) ni la enumeración de impresoras de Windows
    // deben demorar la aparición del pedido en la cuenta.
    if (comandaToPrint) {
      void printKitchenComanda(tid, comandaToPrint);
    } else if (!kitchenEnabled) {
      void printDispatchSlip(tid, {
        mesa_numero: selectedMesa.numero,
        items: cart.map((i) => ({
          nombre: i.plato.nombre,
          categoria: i.plato.categoria || "General",
          cantidad: i.cantidad,
          ...(i.opciones.length > 0 ? { opciones: i.opciones } : {}),
          ...(i.nota?.trim() ? { notas: i.nota.trim() } : {}),
        })),
        notas: orderNotes.trim() || null,
        created_at: new Date().toISOString(),
      });
    }
    void refreshMesaDebt(selectedMesa.id, selectedMesa.numero);
  }

  async function openPaymentModal() {
    // Verificar que exista un ciclo operativo abierto antes de permitir cualquier cobro
    if (!tenantId) {
      alert("No hay negocio activo.");
      return;
    }
    const cycleOpen = await hasOpenCycle(tenantId, activeSucursalId);
    if (!cycleOpen) {
      alert("No hay un ciclo operativo abierto. Inicie un ciclo antes de cobrar.");
      return;
    }

    if (selectedMesa) {
      setShowPaymentModal(true);
      return;
    }

    if (isTakeout) {
      if (cart.length === 0) {
        alert("No hay items en el carrito para cobrar.");
        return;
      }
      setTakeoutCustomer(null);
      setTakeoutCustomerName(orderToCharge?.customerName ?? "");
      setCashReceivedInput("");
      setMesaConsumos([]);
      resetSkipFiscal();
      setShowPaymentModal(true);
      return;
    }

    alert("⚠️ No hay ninguna mesa seleccionada.\n\n• Seleccioná una mesa, o\n• Activá 'Para llevar' para cobrar sin mesa");
  }

  async function imprimirPrecuentaTakeout() {
    if (!tenantId || cart.length === 0) return;
    setCharging(true);

    try {
      let tenantPrintData: any = null;
      if (!navigator.onLine || await isDesktopCloudUnavailable()) {
        const localTenants = await readLocalMirror<any>(tenantId, "tenants").catch(() => []);
        tenantPrintData = localTenants.find((t) => t.id === tenantId) ?? null;
      } else {
        const { data: t, error } = await supabase.from("tenants").select("nombre_negocio, rnc, direccion, telefono, logo_url, menu_url, ecf_environment, logo_size_px, logo_offset_x, logo_offset_y, moneda").eq("id", tenantId).maybeSingle();
        if (!error && t) {
          tenantPrintData = t;
        }
      }
      if (!tenantPrintData) {
        tenantPrintData = { nombre_negocio: "Pre-cuenta" };
      }

      const consumosToBill = cart.map((item) => ({
        plato_id: item.plato.id,
        nombre: item.plato.nombre,
        categoria: item.plato.categoria || "General",
        cantidad: item.cantidad,
        precio_unitario: item.unitPrice,
        subtotal: (Math.round(item.unitPrice * 100) * item.cantidad) / 100,
        opciones: item.opciones.length > 0 ? item.opciones : null,
      }));

      const facturaItems = groupConsumosForFactura(consumosToBill);
      const grossSubtotal = consumosToBill.reduce((sum, c) => sum + Number(c.subtotal), 0);
      const rate = cartItbisEnabled ? ITBIS : 0;
      const { subtotal, itbis, propina, total } = calculateInvoiceTotals({ subtotal: grossSubtotal, itbisRate: rate, propinaEnabled: cartPropinaEnabled, itbisIncluded });

      const precuentaFactura = {
        items: facturaItems,
        subtotal,
        itbis,
        propina,
        total,
        metodo_pago: "N/A",
        mesa_numero: 0,
        notas: "PRE-CUENTA - PARA LLEVAR",
        estado: "pendiente",
        created_at: new Date().toISOString()
      };

      const paperWidthMm = getThermalPrintSettings().paperWidthMm;
      const html = await buildFacturaReceiptHtml(
        {
          nombre_negocio: tenantPrintData.nombre_negocio,
          rnc: tenantPrintData.rnc,
          direccion: tenantPrintData.direccion,
          telefono: tenantPrintData.telefono,
          logo_url: tenantPrintData.logo_url,
          ecf_environment: tenantPrintData.ecf_environment ?? "certification",
          menu_url: tenantPrintData.menu_url,
          moneda: tenantPrintData.moneda || "DOP",
          logo_size_px: tenantPrintData.logo_size_px,
          logo_offset_x: tenantPrintData.logo_offset_x,
          logo_offset_y: tenantPrintData.logo_offset_y,
        },
        precuentaFactura as unknown as Parameters<typeof buildFacturaReceiptHtml>[1],
        0,
        paperWidthMm
      );

      const res = await printThermalHtml(html, { printType: "sales" });
      if (!res.ok && res.error) {
        alert("Error imprimiendo pre-cuenta: " + res.error);
      }
    } catch (err: any) {
      alert("Error generando pre-cuenta: " + err.message);
    } finally {
      setCharging(false);
    }
  }

  async function chargeSale() {
    if (chargedCartRef.current === cart) return;
    try {
      await runCharge(createInvoice);
    } catch (err) {
      console.error("Error al cobrar la venta:", err);
      alert(err instanceof Error ? err.message : "No se pudo completar el cobro.");
      setCharging(false);
    }
  }

  async function createInvoice() {
    if (cart.length === 0) {
      alert("No hay items para cobrar");
      return;
    }
    if (!tenantId) {
      alert("No hay negocio activo.");
      return;
    }
    if (fiscalCustomerIssue) {
      return;
    }
    if (paymentMethod === "fiado" && !takeoutCustomer) {
      alert("Debes seleccionar un cliente para registrar una venta a crédito.");
      return;
    }
    const cycleOpen = await hasOpenCycle(tenantId, activeSucursalId);
    if (!cycleOpen) {
      alert("No hay un ciclo operativo abierto. Inicie un ciclo antes de cobrar.");
      return;
    }

    const consumosToBill = cart.map((item) => ({
      id: crypto.randomUUID(),
      mesa_numero: 0,
      comanda_id: null,
      plato_id: item.plato.id,
      nombre: item.plato.nombre,
      categoria: item.plato.categoria || "General",
      cantidad: item.cantidad,
      precio_unitario: item.unitPrice,
      subtotal: (Math.round(item.unitPrice * 100) * item.cantidad) / 100,
      opciones: item.opciones.length > 0 ? item.opciones : null,
      tipo: item.plato.va_a_cocina !== false ? "cocina" : "directo",
      estado: "pagado" as const,
      factura_id: null,
      tenant_id: tenantId,
      sucursal_id: activeSucursalId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }));

    setCharging(true);
    try { await ensureAuthSessionFresh(); } catch { /* offline: session remains valid */ }

    const facturaItems = groupConsumosForFactura(consumosToBill);

    const grossSubtotal = consumosToBill.reduce((sum, c) => sum + Number(c.subtotal), 0);
    const rate = cartItbisEnabled ? ITBIS : 0;
    const { subtotal, itbis, propina, total } = calculateInvoiceTotals({ subtotal: grossSubtotal, itbisRate: rate, propinaEnabled: cartPropinaEnabled, itbisIncluded });
    const isFiado = paymentMethod === "fiado";
    const cashReceived =
      paymentMethod === "efectivo" || isFiado
        ? parseOptionalCashReceived(total, isFiado)
        : { amount: null, change: null };
    if (!cashReceived) {
      setCharging(false);
      return;
    }

    const saleKind = orderToCharge ? orderChargeNote(orderToCharge) : null;
    const typedNote = orderNotes.trim();
    const saleNote = saleKind
      ? [typedNote, saleKind].filter(Boolean).join(" · ")
      : typedNote
        ? `${typedNote} (Para llevar)`
        : "Para llevar";
    const localFacturaId = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    let numeroFactura: number;
    try {
      numeroFactura = await getNextFacturaNumber(tenantId);
    } catch (error) {
      alert(error instanceof Error ? error.message : "No se pudo reservar el número de factura.");
      setCharging(false);
      return;
    }

    let ncfPart: Awaited<ReturnType<typeof runFiscalEngine>> = null;
    const defaultFiscalCode = DEFAULT_CHECKOUT_ECF_TYPE;
    const canEmitDefaultConsumo = isNcfTypeActive(ncfTiposActivos, defaultFiscalCode);
    const shouldRunFiscal = shouldRunCheckoutFiscal({
      skipFiscal,
      fiscalMode,
      solicitaComprobante,
      canEmitDefaultConsumo,
      tenantId,
    });

    if (shouldRunFiscal) {
      const targetNcfType = solicitaComprobante ? selectedNcfType : defaultFiscalCode;
      try {
        ncfPart = await runFiscalEngine({
          tenantId,
          activeMode: fiscalMode,
          certificateId,
          facturaId: localFacturaId,
          numeroFactura,
          clientRnc: takeoutCustomer?.document_id?.trim() || "",
          preferredNcfType: targetNcfType,
          deviceId: await getDeviceId(),
        });
      } catch (err) {
        alert(err instanceof Error ? err.message : "No se pudo procesar la facturación fiscal. No se emitió la factura.");
        setCharging(false);
        return;
      }
    }

    const ecfDocumentId = ncfPart?.ecfType ? crypto.randomUUID() : null;
    const facturaData: Record<string, unknown> = {
      id: localFacturaId,
      tenant_id: tenantId,
      sucursal_id: activeSucursalId,
      numero_factura: numeroFactura,
      metodo_pago: paymentMethod,
      estado: isFiado ? ("pendiente" as const) : ("pagada" as const),
      subtotal,
      itbis,
      propina,
      total,
      items: facturaItems,
      monto_recibido: isFiado ? null : cashReceived.amount,
      cambio_devuelto: isFiado ? null : cashReceived.change,
      created_at: nowIso,
      pagada_at: isFiado ? null : nowIso,
      fiscal_mode: ncfPart ? fiscalMode : "internal_receipt",
      fiscal_status: ncfPart?.ecfType ? "pending_offline" : null,
      fiscal_document_id: ecfDocumentId,
      mesa_numero: 0,
      notas: saleNote,
      ...(orderToCharge ? { digital_order_id: orderToCharge.id } : {}),
    };
    if (ncfPart) {
      facturaData.ncf = ncfPart.ncf;
      facturaData.ncf_tipo = ncfPart.ncf_tipo;
      if (ncfPart.reservationSource === "local_mirror") {
        facturaData[LOCAL_NCF_RESERVED_PAYLOAD_FLAG] = true;
      }
    }
    const customerName = resolveInvoiceCustomerName(takeoutCustomer, takeoutCustomerName);
    if (customerName) {
      facturaData.cliente_nombre = customerName;
    }
    if (takeoutCustomer) {
      facturaData.customer_id = takeoutCustomer.id;
      if (takeoutCustomer.document_id?.trim()) {
        facturaData.cliente_rnc = takeoutCustomer.document_id.trim();
      }
    }

    const deviceId = await getDeviceId();
    const checkoutWrites: LocalFirstWrite[] = [{
        tenantId,
        tableName: "facturas",
        rowId: localFacturaId,
        op: "insert",
        payload: facturaData,
        deviceId,
      }];
    const kitchenPrints: Array<{ id: string; label: string; print: () => ReturnType<typeof printThermalHtml> }> = [];

      if (isFiado && takeoutCustomer) {
        const cxcId = crypto.randomUUID();
        const dueDate = new Date();
        dueDate.setDate(dueDate.getDate() + 30);
        checkoutWrites.push({
          tenantId,
          tableName: "cuentas_cobrar",
          rowId: cxcId,
          op: "insert",
          payload: {
            id: cxcId,
            tenant_id: tenantId,
            sucursal_id: activeSucursalId,
            factura_id: localFacturaId,
            customer_id: takeoutCustomer.id,
            monto_total: total,
            monto_pagado: cashReceived.amount ?? 0.00,
            fecha_emision: nowIso,
            fecha_vencimiento: dueDate.toISOString(),
            estado: "pendiente",
            observacion: `Registrada automáticamente desde POS (Para llevar, Factura #${numeroFactura})`,
            created_at: nowIso,
            updated_at: nowIso,
          },
          deviceId,
        });
      }

      if (ncfPart?.ecfType) {
        checkoutWrites.push(...await buildEcfDocumentWrites({
          tenantId,
          facturaId: localFacturaId,
          certificateId: ncfPart.certificateId ?? null,
          ecfType: ncfPart.ecfType,
          deviceId,
          ecfDocumentId: ecfDocumentId!,
        }));
      }


    // Checkout must not wait for a cloud kitchen-status probe. The local mirror is
    // the authoritative operational snapshot; absent data preserves the legacy
    // default of accepting the order.
    if (orderToCharge) {
      // The kitchen already got this order when it was accepted.
    } else if (kitchenEnabled) {
      const kitchenItems = cart.filter((i) => i.plato.va_a_cocina !== false);
      if (kitchenItems.length > 0) {
        const localCocina = await readLocalMirror<{ activa?: boolean; sucursal_id?: string | null }>(tenantId, "cocina_estado").catch(() => []);
        const cocinaActiva = localCocina.find(r => r.sucursal_id === activeSucursalId)?.activa !== false;

        if (cocinaActiva) {
          const items = kitchenItems.map((i) => ({
            nombre: i.plato.nombre,
            categoria: i.plato.categoria || "General",
            cantidad: i.cantidad,
            precio: i.unitPrice,
            ...(i.opciones.length > 0 ? { opciones: i.opciones } : {}),
            ...(i.nota?.trim() ? { notas: i.nota.trim() } : {}),
          }));

          const localComandaId = crypto.randomUUID();
          const comandaPayload = {
            id: localComandaId,
            mesa_numero: 0,
            estado: "pendiente",
            items,
            notas: orderNotes.trim() ? `${orderNotes.trim()} (Para llevar)` : "Para llevar",
            tenant_id: tenantId,
            sucursal_id: activeSucursalId,
            creado_por: user?.id ?? null,
            created_at: nowIso,
            updated_at: nowIso,
          };

          checkoutWrites.push({
            tenantId,
            tableName: "comandas",
            rowId: localComandaId,
            op: "insert",
            payload: comandaPayload,
            authUserId: user?.id ?? null,
            deviceId,
          });

          const paperWidthMm = getThermalPrintSettings().paperWidthMm;
          const localTenants = await readLocalMirror<any>(tenantId, "tenants").catch(() => []);
          const tr = localTenants.find((tenant) => tenant.id === tenantId) ?? { nombre_negocio: "Comanda de cocina", moneda: "DOP" };
          const comandaHtml = buildComandaReceiptHtml(
            {
              nombre_negocio: tr.nombre_negocio,
              rnc: tr.rnc,
              direccion: tr.direccion,
              telefono: tr.telefono,
              logo_url: tr.logo_url,
              moneda: tr.moneda ?? null,
              logo_size_px: tr.logo_size_px,
              logo_offset_x: tr.logo_offset_x,
              logo_offset_y: tr.logo_offset_y,
            },
            comandaPayload as any,
            paperWidthMm
          );

          const printSettings = getThermalPrintSettings();
          if (printSettings.printComandas !== false) {
            kitchenPrints.push({
              id: localComandaId,
              label: `Comanda #${localComandaId}`,
              print: () => printThermalHtml(comandaHtml, { printType: "kitchen" }),
            });
          }
        }
      }
    } else {
      // kitchen_enabled === false: no comanda is created.
      // A dispatch slip prints at the register for whoever hands the order out.
      const printSettings = getThermalPrintSettings();
      if (printSettings.printComandas !== false) {
        const paperWidthMm = printSettings.paperWidthMm;
        const localTenants = await readLocalMirror<any>(tenantId, "tenants").catch(() => []);
        const tr = localTenants.find((tenant) => tenant.id === tenantId) ?? { nombre_negocio: "Pedido", moneda: "DOP" };
        const dispatchSlipHtml = buildDispatchSlipHtml(
          {
            nombre_negocio: tr.nombre_negocio,
            rnc: tr.rnc,
            direccion: tr.direccion,
            telefono: tr.telefono,
            logo_url: tr.logo_url,
            moneda: tr.moneda ?? null,
            logo_size_px: tr.logo_size_px,
            logo_offset_x: tr.logo_offset_x,
            logo_offset_y: tr.logo_offset_y,
          },
          {
            id: localFacturaId,
            numero_pedido: numeroFactura,
            mesa_numero: 0,
            items: cart.map((i) => ({
              nombre: i.plato.nombre,
              categoria: i.plato.categoria || "General",
              cantidad: i.cantidad,
              ...(i.opciones.length > 0 ? { opciones: i.opciones } : {}),
              ...(i.nota?.trim() ? { notas: i.nota.trim() } : {}),
            })),
            notas: orderNotes.trim() ? `${orderNotes.trim()} (Para llevar)` : "Para llevar",
            created_at: nowIso,
          },
          paperWidthMm
        );
        kitchenPrints.push({
          id: `dispatch-slip-${localFacturaId}`,
          label: `Papelito #${numeroFactura}`,
          print: () => printThermalHtml(dispatchSlipHtml, { printType: "sales" }),
        });
      }
    }

    const isEcf = isEcfInvoiceDocument(facturaData);
    if (isEcf) {
      await commitCheckout({
        writes: checkoutWrites,
        prints: kitchenPrints,
      });
      void gateFiscalPrint({
        tenantId,
        factura: facturaData,
        numeroFactura,
      });
    } else {
      await commitCheckout({
        writes: checkoutWrites,
        prints: [
          { id: localFacturaId, label: `Factura #${numeroFactura}`, print: () => printLocalInvoiceReceipt({ tenantId, factura: facturaData, numeroFactura }) },
          ...kitchenPrints,
        ],
      });
    }

    chargedCartRef.current = cart;
    setCart([]);
    if (orderToCharge) {
      setOrderToCharge(null);
      setIsTakeout(false);
    }
    setTakeoutCustomer(null);
    setTakeoutCustomerName("");
    setCashReceivedInput("");
    setOrderNotes("");
    setMesaConsumos([]);
    resetSkipFiscal();
    setChargeOk(true);
    setTimeout(() => setChargeOk(false), 3000);
    setShowPaymentModal(false);
    setCharging(false);
  }

  // Verificar autenticación y tenant (después de todos los hooks)
  if (authLoading) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0e0e0e]">
        <div className="text-[#adaaaa] font-['Space_Grotesk',sans-serif] text-[16px]">
          Cargando...
        </div>
      </div>
    );
  }

  /* Sesión Supabase válida = ya pasó el login; tenant/rol vienen de la misma sesión (estado + caché en useAuth). */
  if (!user) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0e0e0e]">
        <div className="text-center max-w-md px-6">
          <div className="text-[#adaaaa] font-['Space_Grotesk',sans-serif] text-[18px] mb-2">
            No autenticado
          </div>
          <p className="text-[#6b7280] font-['Inter',sans-serif] text-[14px] m-0">
            Iniciá sesión para usar el punto de venta.
          </p>
        </div>
      </div>
    );
  }

  if (!tenantId) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0e0e0e]">
        <div className="text-center max-w-md px-6 text-[#adaaaa] font-['Inter',sans-serif] text-[14px]">
          Preparando tu sesión…
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      {/* LEFT: Menu */}
      <div className="flex min-w-0 flex-col gap-4 sm:gap-[24px] p-3 sm:p-5 lg:p-[32px] lg:flex-1 lg:overflow-auto">
        {/* Categories */}
        <div className="flex gap-2 sm:gap-[12px] pb-1 shrink-0 overflow-x-auto lg:flex-wrap">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className="px-4 sm:px-[24px] py-2 sm:py-[10px] rounded-[12px] shrink-0 font-['Space_Grotesk',sans-serif] font-bold text-[12px] sm:text-[14px] tracking-[1px] sm:tracking-[1.2px] uppercase border-none cursor-pointer transition-all"
               style={{
                backgroundColor:
                  activeCategory === cat
                    ? getCatColor(cat) === "#a1a1aa"
                      ? "#ff906d"
                      : getCatColor(cat)
                    : isDark ? "#1a1a1a" : "#ffffff",
                color:
                  activeCategory === cat
                    ? "#000000"
                    : isDark ? "#a1a1aa" : "#4b5563",
                boxShadow:
                  activeCategory === cat
                    ? `0 0 20px ${getCatColor(cat)}40`
                    : undefined,
                border: activeCategory === cat ? "none" : `1px solid ${isDark ? "rgba(255,255,255,0.05)" : "rgba(15,23,42,0.08)"}`
              }}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Items grid */}
        {menuLoading || sucursalLoading ? (
          <div className="flex items-center justify-center py-[40px]">
            <span className="font-['Space_Grotesk',sans-serif] text-[#6b7280] text-[14px]">
              Cargando carta...
            </span>
          </div>
        ) : menuLoadError ? (
          <div className="flex items-center justify-center py-[40px] px-4">
            <span className="font-['Space_Grotesk',sans-serif] text-[#6b7280] text-[14px] text-center">
              No se pudo cargar la carta. Intentá nuevamente.
            </span>
          </div>
        ) : !activeSucursalId ? (
          <div className="flex items-center justify-center py-[40px] px-4">
            <span className="font-['Space_Grotesk',sans-serif] text-[#6b7280] text-[14px] text-center">
              No tenés sucursal configurada todavía.
            </span>
          </div>
        ) : platos.length === 0 ? (
          <div className="flex items-center justify-center py-[40px] px-4">
            <span className="font-['Space_Grotesk',sans-serif] text-[#6b7280] text-[14px] text-center">
              No tenés menú agregado todavía.
            </span>
          </div>
        ) : filteredPlatosForGrid.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-[40px] gap-[8px] px-4">
            <span className="font-['Space_Grotesk',sans-serif] text-[#6b7280] text-[14px] text-center">
              {cartSearchNorm
                ? "Ningún plato coincide con la búsqueda en la carta."
                : "No hay platos en esta categoría."}
            </span>
            {cartSearchNorm ? (
              <span className="font-['Inter',sans-serif] text-[#adaaaa] text-[12px] text-center">
                La búsqueda del encabezado recorre toda la carta; borrá el texto para volver al filtro por
                categoría.
              </span>
            ) : null}
          </div>
        ) : (
          <div className="grid gap-3 sm:gap-[16px]" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(145px, 100%), 1fr))" }}>
            {filteredPlatosForGrid.map((plato) => {
              const qtyInCart = getDishCountInCart(cart, plato.id);
              const hasOptions = groupsForDish(plato.id).length > 0;
              const cc = getCatColor(plato.categoria);
              return (
                <div
                  key={plato.id}
                  className="bg-card rounded-[16px] flex flex-col overflow-hidden border border-black/10 dark:border-[rgba(255,255,255,0.05)] transition-all cursor-pointer group hover:scale-[1.02] active:scale-[0.98]"
                  style={{ 
                    borderTop: `3px solid ${cc}`,
                    boxShadow: `0 4px 20px -10px ${cc}40, 0 0 15px -5px ${cc}20`
                  }}
                  onClick={() => handleDishTap(plato)}
                >
                  {/* Color header */}
                  <div
                    className="h-[6px] w-full shrink-0"
                    style={{ backgroundColor: `${cc}20` }}
                  />
                  <div className="flex flex-col gap-[8px] p-3 sm:p-[16px] flex-1">
                    {/* Category badge */}
                    <div
                      className="rounded-[4px] px-[6px] py-[2.5px] w-fit"
                      style={{
                        backgroundColor: `${cc}25`,
                        border: `1px solid ${cc}50`,
                      }}
                    >
                      <span
                        className="font-['Inter',sans-serif] font-extrabold text-[9px] tracking-[1px] uppercase"
                        style={{ color: cc, textShadow: `0 0 8px ${cc}40` }}
                      >
                        {plato.categoria}
                      </span>
                    </div>
 
                    {/* Name */}
                    <span className="font-['Space_Grotesk',sans-serif] font-bold text-foreground text-[12.5px] sm:text-[14.5px] uppercase leading-tight tracking-tight">
                      {plato.nombre}
                    </span>
 
                    {/* Price */}
                    <div className="flex items-baseline gap-1.5 mt-auto flex-wrap">
                      <span
                        className="font-['Space_Grotesk',sans-serif] font-bold text-[15px] sm:text-[17px]"
                        style={{ color: cc, textShadow: `0 0 10px ${cc}30` }}
                      >
                        {formatMoney(plato.precio)}
                      </span>
                      {hasOptions ? (
                        <span className="font-['Inter',sans-serif] text-[10px] text-muted-foreground">
                          · con opciones
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {/* Add button */}
                  <div
                    className="flex items-center justify-center py-[10px] transition-colors"
                    style={{
                      backgroundColor: qtyInCart > 0 ? `${cc}20` : isDark ? "rgba(38,38,38,0.6)" : "rgba(15,23,42,0.04)",
                    }}
                  >
                    {qtyInCart > 0 ? (
                      <span
                        className="font-['Inter',sans-serif] font-bold text-[11px] tracking-[0.5px] uppercase"
                        style={{ color: cc }}
                      >
                        {qtyInCart} en carrito
                      </span>
                    ) : (
                      <span className="font-['Inter',sans-serif] font-bold text-[11px] tracking-[0.5px] uppercase text-muted-foreground group-hover:text-foreground transition-colors">
                        + Agregar
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* RIGHT: Order Panel */}
      <div className="w-full shrink-0 bg-card border-t lg:border-t-0 lg:border-l border-black/10 dark:bg-[#0e0e0e] dark:border-[rgba(72,72,71,0.3)] flex flex-col lg:h-full lg:w-[380px] lg:rounded-none shadow-2xl relative">
        {/* Header */}
        <div className="relative z-20 border-b border-black/10 dark:border-[rgba(72,72,71,0.2)] px-4 sm:px-[24px] pt-4 sm:pt-[20px] pb-4 sm:pb-[20px] shrink-0">
          {/* Título */}
          <div className="text-center">
            <span className="font-['Space_Grotesk',sans-serif] font-bold text-foreground text-[18px] uppercase">
              Pedido Actual
            </span>
          </div>

          {orderToCharge && (
            <div className="mt-3 flex items-center gap-3 rounded-xl border border-primary/40 bg-primary/10 px-3 py-2">
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-bold text-foreground">{orderChargeNote(orderToCharge)}</p>
                <p className="truncate text-muted-foreground">
                  {orderToCharge.customerName} · ya está en cocina
                </p>
              </div>
              <button
                type="button"
                onClick={leaveOrderToCharge}
                disabled={charging}
                className="min-h-11 shrink-0 cursor-pointer rounded-lg border border-border bg-muted px-3 text-sm font-semibold text-foreground disabled:opacity-50"
              >
                Dejar para después
              </button>
            </div>
          )}

          {/* Botones */}
          <div className={`${orderToCharge ? "hidden" : "flex"} flex-wrap items-center justify-center gap-2 sm:gap-[12px] mt-3 sm:mt-[16px]`}>
            {/* Mesa selector */}
            <div className="relative">
              <button
                onClick={() => setShowMesaDropdown((v) => !v)}
                className="flex items-center gap-[6px] rounded-[6px] px-[10px] py-[4px] border-none cursor-pointer transition-all"
                style={{ backgroundColor: selectedMesa ? "#ff784d" : isDark ? "rgba(72,72,71,0.3)" : "rgba(15,23,42,0.06)" }}
              >
                <span
                  className="font-['Inter',sans-serif] font-bold text-[11px] uppercase"
                  style={{ color: selectedMesa ? "#460f00" : isDark ? "#adaaaa" : "#4b5563" }}
                >
                  {selectedMesa ? `Mesa ${selectedMesa.numero}` : "Seleccionar mesa"}
                </span>
                <span style={{ color: selectedMesa ? "#460f00" : isDark ? "#adaaaa" : "#4b5563", fontSize: 9 }}>▼</span>
              </button>

              {showMesaDropdown && (
                <div
                  className="absolute top-[calc(100%+6px)] left-0 z-50 bg-popover border border-black/10 dark:bg-[#1a1a1a] dark:border-[rgba(72,72,71,0.4)] rounded-[12px] p-[8px] shadow-xl"
                  style={{ minWidth: 180, maxHeight: 260, overflowY: "auto" }}
                >
                  {/* Opción: sin mesa */}
                    <button
                      onClick={() => { setSelectedMesa(null); setShowMesaDropdown(false); }}
                      className="w-full text-left flex items-center gap-[8px] px-[10px] py-[7px] rounded-[8px] cursor-pointer border-none transition-colors hover:bg-black/5 dark:hover:bg-[rgba(72,72,71,0.3)]"
                    style={{ backgroundColor: !selectedMesa ? "rgba(89,238,80,0.08)" : "transparent" }}
                  >
                    <span className="font-['Inter',sans-serif] text-[12px]" style={{ color: !selectedMesa ? "#59ee50" : isDark ? "#adaaaa" : "#4b5563" }}>
                      Sin mesa
                    </span>
                  </button>

                  <div className="h-px bg-black/10 dark:bg-[rgba(72,72,71,0.3)] my-[6px]" />

                  {/* Lista de mesas */}
                  <div className="grid grid-cols-4 gap-[4px]">
                    {mesas
                      .filter((m) => !m.fusionada)
                      .sort((a, b) => a.numero - b.numero)
                      .map((mesa) => {
                        const isSelected = selectedMesa?.id === mesa.id;
                        const bgColor =
                          isSelected
                            ? "#ff784d"
                            : mesa.estado === "ocupada"
                              ? "rgba(255,113,108,0.15)"
                              : mesa.estado === "limpieza"
                                ? "rgba(255,144,109,0.15)"
                                : isDark ? "rgba(38,38,38,0.8)" : "rgba(15,23,42,0.06)";
                        const textColor =
                          isSelected
                            ? "#460f00"
                            : mesa.estado === "ocupada"
                              ? "#ff716c"
                              : mesa.estado === "limpieza"
                                ? "#ff906d"
                                : isDark ? "#adaaaa" : "#4b5563";
                        return (
                          <button
                            key={mesa.id}
                            onClick={async () => {
                              setShowMesaDropdown(false);
                              setIsTakeout(false);
                              if (selectedMesa?.id === mesa.id) return;
                              setMesaConsumos([]);
                              setMesaAccountLoading(true);
                              setSelectedMesa(mesa);
                              // Keep cart and notes when reassigning the in-progress order context.
                              // Occupation now handled after order is sent; removed premature marking
                            }}
                            className="flex flex-col items-center justify-center py-[8px] rounded-[8px] cursor-pointer border-none transition-all"
                            style={{ backgroundColor: bgColor }}
                          >
                            <span
                              className="font-['Space_Grotesk',sans-serif] font-bold text-[13px]"
                              style={{ color: textColor }}
                            >
                              {String(mesa.numero).padStart(2, "0")}
                            </span>
                          </button>
                        );
                      })}
                  </div>

                  {/* Leyenda */}
                  <div className="flex gap-[10px] mt-[8px] px-[4px]">
                    <div className="flex items-center gap-[4px]">
                      <div className="size-[6px] rounded-full bg-[#59ee50]" />
                      <span className="font-['Inter',sans-serif] text-[9px] text-muted-foreground">Libre</span>
                    </div>
                    <div className="flex items-center gap-[4px]">
                      <div className="size-[6px] rounded-full bg-[#ff716c]" />
                      <span className="font-['Inter',sans-serif] text-[9px] text-muted-foreground">Ocupada</span>
                    </div>
                    <div className="flex items-center gap-[4px]">
                      <div className="size-[6px] rounded-full bg-[#ff906d]" />
                      <span className="font-['Inter',sans-serif] text-[9px] text-muted-foreground">Limpieza</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Para llevar toggle */}
            <button
              onClick={() => {
                setIsTakeout(!isTakeout);
                if (selectedMesa && !isTakeout) {
                  // Si está activando takeoff y hay mesa seleccionada, deseleccionar
                  setSelectedMesa(null);
                }
              }}
              className={`flex items-center gap-[8px] rounded-[6px] px-[10px] py-[4px] cursor-pointer border-none transition-all ${isTakeout ? "bg-[#59ee50]" : "bg-black/5 dark:bg-[rgba(72,72,71,0.3)]"
                }`}
            >
              <svg className="w-[14px] h-[14px]" fill="none" viewBox="0 0 15 13.5">
                <path
                  d={svgPaths.p18098d80}
                  fill={isTakeout ? "#0e0e0e" : isDark ? "#adaaaa" : "#4b5563"}
                />
              </svg>
              <span
                className={`font-['Inter',sans-serif] font-bold text-[10px] uppercase ${isTakeout ? "text-[#0e0e0e]" : "text-muted-foreground"
                  }`}
              >
                Para llevar
              </span>
            </button>
          </div>

          {kitchenClosed && (
            <div className="mt-[8px] bg-[rgba(255,113,108,0.08)] border border-[rgba(255,113,108,0.2)] rounded-[8px] px-[10px] py-[6px]">
              <span className="font-['Inter',sans-serif] text-[#ff716c] text-[11px]">
                La cocina está cerrada.
              </span>
            </div>
          )}
          {sentOk && (
            <div className="mt-[8px] bg-[rgba(89,238,80,0.08)] border border-[rgba(89,238,80,0.2)] rounded-[8px] px-[10px] py-[6px]">
              <span className="font-['Inter',sans-serif] text-[#59ee50] text-[11px]">
                Comanda enviada a cocina.
              </span>
            </div>
          )}
          {chargeOk && (
            <div className="mt-[8px] bg-[rgba(89,238,80,0.08)] border border-[rgba(89,238,80,0.2)] rounded-[8px] px-[10px] py-[6px]">
              <span className="font-['Inter',sans-serif] text-[#59ee50] text-[11px]">
                Factura generada correctamente.
              </span>
            </div>
          )}
        </div>

        {/* Cuenta en mesa + carrito nuevo */}
        <div className="flex-1 overflow-y-auto p-[20px] flex flex-col gap-[16px] min-h-0">
          {selectedMesa && mesaConsumos.length > 0 && (
            <div className="flex flex-col gap-[12px]">
              <span className="font-['Inter',sans-serif] text-[#ff906d] text-[10px] tracking-[0.6px] uppercase font-bold">
                En mesa (cuenta abierta)
              </span>
              {mesaConsumos.map((c) => (
                <div
                  key={c.id}
                  className="flex gap-[12px]"
                  style={{
                    opacity: deletingConsumoId === c.id ? 0.4 : 1,
                    transition: "opacity 0.2s ease",
                  }}
                >
                  <div
                    className="w-[4px] rounded-full shrink-0"
                    style={{ backgroundColor: "rgba(255,144,109,0.45)" }}
                  />
                  <div className="flex-1 flex flex-col gap-[4px] min-w-0">
                    <div className="flex items-start justify-between gap-[8px]">
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-foreground text-[13px] uppercase leading-tight">
                        {c.cantidad}× {c.nombre}
                      </span>
                      <div className="flex items-center gap-[6px] shrink-0">
                        <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#ff906d] text-[13px] tabular-nums">
                          {formatMoney(Number(c.subtotal))}
                        </span>
                        {canDeleteOpenConsumo(rol, salesAccessGranted, user?.id, c) && (
                          <button
                            onClick={() => void deleteConsumo(c.id)}
                            disabled={deletingConsumoId === c.id}
                            title="Eliminar de la cuenta"
                            className="bg-transparent border-none cursor-pointer p-[2px] transition-opacity hover:opacity-100 disabled:cursor-wait"
                            style={{ opacity: 0.5 }}
                          >
                            <svg fill="none" viewBox="0 0 8.16667 8.16667" className="size-[10px]">
                              <path d={svgPaths.p2317cf00} fill="#FF716C" />
                            </svg>
                          </button>
                        )}
                      </div>
                    </div>
                    <CartLineOptionsSummary
                      opciones={parseOptionSnapshot(c.opciones)}
                      className="pl-0"
                    />
                    <span className="font-['Inter',sans-serif] text-[#6b7280] text-[9px] uppercase tracking-wide">
                      {c.tipo === "cocina" ? "Cocina" : "Directo"} · {c.estado.replace(/_/g, " ")}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {showEmptyHint && (
            <div className="flex flex-col items-center justify-center py-[24px] gap-[8px]">
              <span className="font-['Inter',sans-serif] text-[#6b7280] text-[12px] text-center px-2">
                {!selectedMesa
                  ? "Seleccioná una mesa y hacé clic en los platos para agregarlos."
                  : mesaAccountLoading
                    ? "Cargando cuenta de la mesa…"
                    : "No hay consumos en esta mesa todavía. Agregá platos y enviá a cocina."}
              </span>
            </div>
          )}

          {cart.length > 0 && selectedMesa && (
            <span className="font-['Inter',sans-serif] text-[#59ee50] text-[10px] tracking-[0.6px] uppercase font-bold -mb-2">
              Nuevo pedido (carrito)
            </span>
          )}

          {cart.map((item) => {
            const cc = getCatColor(item.plato.categoria);
            const canEditOptions = !orderToCharge && groupsForDish(item.plato.id).length > 0;
            return (
              <div key={item.lineId} className="flex gap-[12px]">
                {/* Category color indicator */}
                <div
                  className="w-[4px] rounded-full shrink-0"
                  style={{ backgroundColor: cc }}
                />
                <div className="flex-1 flex flex-col gap-[4px] min-w-0">
                  <div className="flex items-start justify-between gap-[8px]">
                    {canEditOptions ? (
                      <button
                        type="button"
                        onClick={() => handleEditCartLine(item)}
                        className="flex flex-col gap-[2px] text-left bg-transparent border-none p-0 cursor-pointer hover:opacity-85 min-w-0 flex-1"
                      >
                        <span className="font-['Space_Grotesk',sans-serif] font-bold text-foreground text-[13px] uppercase leading-tight">
                          {item.cantidad} × {item.plato.nombre}
                        </span>
                        <CartLineOptionsSummary
                          opciones={item.opciones}
                          nota={item.nota}
                          className="pl-2"
                        />
                        {item.plato.va_a_cocina === false && (
                          <span className="font-['Inter',sans-serif] text-[#59ee50] text-[9px] tracking-[0.5px] uppercase">
                            ⚡ Directo
                          </span>
                        )}
                      </button>
                    ) : (
                      <div className="flex flex-col gap-[2px] min-w-0 flex-1">
                        <span className="font-['Space_Grotesk',sans-serif] font-bold text-foreground text-[13px] uppercase leading-tight">
                          {item.cantidad} × {item.plato.nombre}
                        </span>
                        <CartLineOptionsSummary
                          opciones={item.opciones}
                          nota={item.nota}
                          className="pl-2"
                        />
                        {item.plato.va_a_cocina === false && (
                          <span className="font-['Inter',sans-serif] text-[#59ee50] text-[9px] tracking-[0.5px] uppercase">
                            ⚡ Directo
                          </span>
                        )}
                      </div>
                    )}
                    {!orderToCharge && <button
                      type="button"
                      onClick={() => removeItem(item.lineId)}
                      aria-label={`Eliminar ${item.plato.nombre}`}
                      className="shrink-0 mt-[2px] bg-transparent border-none cursor-pointer"
                    >
                      <svg fill="none" viewBox="0 0 8.16667 8.16667" className="size-[8px]">
                        <path d={svgPaths.p2317cf00} fill="#FF716C" fillOpacity="0.6" />
                      </svg>
                    </button>}
                  </div>
                  <div className="flex items-center justify-between pt-[4px]">
                    {/* Quantity control: the quantities of a digital order are the ones the customer asked for */}
                    <div className={`${orderToCharge ? "invisible" : ""} bg-background dark:bg-[#131313] flex gap-[10px] items-center px-[10px] py-[5px] rounded-[6px] border border-black/10 dark:border-[rgba(72,72,71,0.3)]`}>
                      <button
                        type="button"
                        onClick={() => changeQty(item.lineId, -1)}
                        className="bg-transparent border-none cursor-pointer p-0 w-[12px] h-[12px] flex items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        −
                      </button>
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-foreground text-[12px] min-w-[16px] text-center">
                        {String(item.cantidad).padStart(2, "0")}
                      </span>
                      <button
                        type="button"
                        onClick={() => changeQty(item.lineId, 1)}
                        className="bg-transparent border-none cursor-pointer p-0 w-[12px] h-[12px] flex items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        +
                      </button>
                    </div>
                    <span
                      className="font-['Space_Grotesk',sans-serif] font-bold text-[14px]"
                      style={{ color: cc }}
                    >
                      {formatMoney(item.unitPrice * item.cantidad)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Totals & Actions */}
        {showOrderFooter && (
          <div className="backdrop-blur-[6px] bg-muted/70 border-t border-black/10 dark:bg-[rgba(38,38,38,0.8)] dark:border-[rgba(72,72,71,0.2)] rounded-b-[16px] px-[20px] py-[20px] flex flex-col gap-[16px] shrink-0">
            {mesaAccountLoading && (
              <span className="font-['Inter',sans-serif] text-muted-foreground text-[11px] text-center">
                Actualizando total…
              </span>
            )}
            {cartSubtotal > 0 && hasCuentaEnMesa && (
              <div className="bg-[rgba(89,238,80,0.06)] border border-[rgba(89,238,80,0.15)] rounded-[8px] px-[10px] py-[8px]">
                <span className="font-['Inter',sans-serif] text-muted-foreground text-[10px] leading-snug">
                  Carrito sin enviar: <span className="text-[#59ee50] font-semibold">{formatMoney(cartTotal)}</span>
                  . Tocá <span className="text-foreground font-semibold">Cocina</span> para sumarlo a la cuenta de la mesa antes de cobrar todo junto.
                </span>
              </div>
            )}
            {/* Totals (mesa abierta o solo carrito / para llevar) */}
            <div className="flex flex-col gap-[6px]">
              <div className="flex flex-col gap-2 mt-1">
                <label htmlFor="order-notes" className="font-['Inter',sans-serif] text-foreground text-[12px] font-semibold leading-tight">
                  Notas de la orden
                </label>
                <textarea
                  id="order-notes"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Instrucciones para cocina..."
                  className="w-full rounded-[10px] border border-black/10 bg-background px-[12px] py-[8px] font-['Inter',sans-serif] text-[12px] text-foreground outline-none resize-none h-[60px] dark:border-[rgba(72,72,71,0.28)] dark:bg-[#131313] focus:border-[#ff906d]/50 transition-colors"
                />
              </div>
            </div>

            {canSendCartToMesa && (
              <div className="grid grid-cols-1 gap-[10px]">
                <button
                  onClick={sendToKitchen}
                  disabled={sending}
                  className="flex gap-[6px] items-center justify-center py-[12px] rounded-[12px] border-2 bg-transparent cursor-pointer transition-colors disabled:opacity-50"
                  style={{
                    borderColor: "#59ee50",
                    color: "#59ee50",
                  }}
                >
                  <span className="font-['Space_Grotesk',sans-serif] font-bold text-[11px] tracking-[1px] uppercase">
                    {sending ? "Agregando..." : "+ Agregar"}
                  </span>
                </button>
              </div>
            )}

            <button
              onClick={openPaymentModal}
              disabled={
                sending ||
                !billingReady ||
                (selectedMesa
                  ? mesaAccountLoading || mesaConsumos.length === 0
                  : cart.length === 0)
              }
              className="w-full flex gap-[10px] items-center justify-center py-[14px] rounded-[12px] bg-[#ff906d] border-none cursor-pointer transition-opacity hover:bg-[#ff784d] disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#5b1600] text-[14px] tracking-[2px] uppercase">
                Cobrar
              </span>
              <svg className="size-[14px]" fill="none" viewBox="0 0 16 16">
                <path d={svgPaths.p1a406200} fill="#5B1600" />
              </svg>
            </button>
          </div>
        )}

        {cart.length === 0 && !hasCuentaEnMesa && !mesaAccountLoading && (
          <div className="px-[20px] pb-[20px] shrink-0">
            <div className="bg-muted rounded-[12px] p-[16px] text-center dark:bg-[#131313]">
              <span className="font-['Inter',sans-serif] text-[#6b7280] text-[11px] tracking-[0.5px] uppercase">
                Carrito vacío
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Cobro mesa — mismo modal que en Venta (facturación) */}
      {showPaymentModal && selectedMesa && (
        <MesaCloseAccountModal
          open
          tenantId={tenantId}
          mesaNumero={selectedMesa.numero}
          itbisRate={billItbisRate}
          propinaEnabled={cartPropinaEnabled}
          itbisIncluded={itbisIncluded}
          onItbisChange={setCartItbisEnabled}
          onPropinaChange={setCartPropinaEnabled}
          onClose={() => setShowPaymentModal(false)}
          onSettled={async (remaining) => {
            setMesaConsumos(remaining as Consumo[]);
            await refreshMesaDebt(selectedMesa.id, selectedMesa.numero);
          }}
          onPaidFull={async () => {
            setChargeOk(true);
            setTimeout(() => setChargeOk(false), 3000);
            if (!tenantId || !selectedMesa) return;
            const freeMesaRow = {
              id: parseInt(selectedMesa.id, 10),
              estado: "libre",
              tenant_id: tenantId,
              sucursal_id: activeSucursalId,
              updated_at: new Date().toISOString(),
            };
            if (window.electronAPI?.saveMesaEstado) {
              await window.electronAPI.saveMesaEstado({
                ...freeMesaRow,
                table_number: selectedMesa.numero,
                state: "free",
              });
            }
            await writePosMutationLocalFirst({
              tenantId,
              tableName: "mesas_estado",
              rowId: String(freeMesaRow.id),
              op: "upsert",
              payload: freeMesaRow,
              authUserId: user?.id ?? null,
              deviceId: await getDeviceId(),
            });
            setMesas((prev) =>
              prev.map((m) =>
                m.id === selectedMesa.id
                  ? { ...m, estado: "libre", deuda_pendiente: 0, items_pendientes: 0 }
                  : m
              )
            );
              setSelectedMesa(null);
              setMesaConsumos([]);
              setCart([]);
              setOrderNotes("");
          }}
        />
      )}

      {/* Cobro para llevar (carrito) */}
      {showPaymentModal && !selectedMesa && isTakeout && cart.length > 0 && (() => {
        const { subtotal: calcSubtotal, itbis: calcItbis, propina: calcPropina, total: calcTotal } =
          calculateTakeoutTotals();
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm transition-all duration-300"
            onClick={(e) => {
                if (e.target === e.currentTarget) {
                  setTakeoutCustomer(null);
                  setTakeoutCustomerName("");
                  setCashReceivedInput("");
                  setOrderNotes("");
                  resetSkipFiscal();
                  setShowPaymentModal(false);
                }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="takeout-close-title"
              aria-describedby="takeout-close-description"
              className="bg-[#000000] border border-white/10 rounded-[24px] shadow-[0px_0px_50px_rgba(0,0,0,0.5)] w-full max-w-6xl max-h-[96vh] md:max-h-[90vh] flex flex-col overflow-hidden relative"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-5 border-b border-white/20 shrink-0 relative z-10">
                <div>
                  <h2 id="takeout-close-title" className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[22px] tracking-[0.5px] flex items-center gap-2">
                    <span className="text-[#ff906d]">●</span> Cobrar para llevar
                  </h2>
                </div>
                <button
                  type="button"
                onClick={() => {
                  setTakeoutCustomer(null);
                  setTakeoutCustomerName("");
                  setCashReceivedInput("");
                  setOrderNotes("");
                  resetSkipFiscal();
                  setShowPaymentModal(false);
                }}
                aria-label="Cerrar modal de cobro para llevar"
                  className="text-zinc-500 bg-transparent border-none cursor-pointer text-[26px] hover:text-white transition-colors leading-none w-10 h-10 flex items-center justify-center rounded-full hover:bg-white/5"
                >
                  ×
                </button>
              </div>

              {/* Modal Body */}
              <div className="flex-1 overflow-y-auto md:overflow-hidden p-6 md:p-7 relative z-10 grid grid-cols-1 md:grid-cols-12 gap-7 min-h-0">
                
                {/* Left Column: Items and Totals */}
                <div className="md:col-span-6 flex flex-col gap-4 md:overflow-hidden h-full">
                  <div className="flex-1 flex flex-col min-h-0">
                    <span className="text-white font-['Space_Grotesk',sans-serif] font-bold text-[11px] uppercase tracking-[1px] mb-3 px-1">
                      Detalle de la Orden
                    </span>
                    <div className="flex-1 overflow-y-auto pr-2 flex flex-col gap-2 custom-scrollbar">
                      {cart.map((line) => (
                        <div
                          key={line.lineId}
                          className="rounded-xl p-3.5 bg-[#0a0a0a] border border-white/20 flex items-center justify-between transition-colors hover:bg-[#111]"
                        >
                          <div className="flex items-start gap-3.5">
                            <div className="min-w-[28px] h-[28px] rounded-lg bg-[#1a1a1a] border border-white/20 flex items-center justify-center font-['Space_Grotesk',sans-serif] font-bold text-white text-[13px]">
                              {line.cantidad}
                            </div>
                            <div>
                              <div className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[14px]">
                                {line.plato.nombre}
                              </div>
                              <CartLineOptionsSummary
                                opciones={line.opciones}
                                nota={line.nota}
                                className="pl-0 mt-0.5"
                              />
                              <div className="text-zinc-300 text-[12px] font-['Inter',sans-serif] mt-0.5">
                                {`${currencySymbol} ${Number(line.unitPrice).toFixed(2)} c/u`}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <span className="text-white font-['Space_Grotesk',sans-serif] font-bold text-[14px]">
                              {`${currencySymbol} ${(line.unitPrice * line.cantidad).toFixed(2)}`}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Charge Config Toggles */}
                  <div className="flex flex-col gap-2 shrink-0 pt-2">
                    <div className="flex items-center justify-between gap-[10px] rounded-[14px] border border-white/20 bg-[#0a0a0a] px-4 py-3">
                      <div className="flex flex-col min-w-0">
                        <span className="font-['Inter',sans-serif] text-zinc-300 text-[13px] font-medium leading-tight">
                          Sin comprobante
                        </span>
                        <span className="font-['Inter',sans-serif] text-zinc-500 text-[11px] leading-tight mt-0.5">
                          Recibo interno, no se envía a la DGII
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        id="takeout-skip-fiscal-toggle"
                        aria-checked={skipFiscal}
                        onClick={toggleSkipFiscal}
                        aria-label={skipFiscal ? "Desactivar modo sin comprobante" : "Activar modo sin comprobante"}
                        className={`relative h-[28px] w-[50px] shrink-0 rounded-full border-none cursor-pointer transition-colors ${skipFiscal ? "bg-[#ff906d]" : "bg-[#222]"}`}
                      >
                        <span
                          className={`absolute top-[4px] left-[4px] block size-[20px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${skipFiscal ? "translate-x-[22px]" : "translate-x-0"}`}
                        />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-[10px] rounded-[14px] border border-white/20 bg-[#0a0a0a] px-4 py-3">
                      <div className="flex flex-col min-w-0">
                        <span className="font-['Inter',sans-serif] text-zinc-300 text-[13px] font-medium leading-tight">
                          ITBIS 18%
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={cartItbisEnabled}
                        onClick={() => setCartItbisEnabled((v) => !v)}
                        aria-label={cartItbisEnabled ? "Desactivar ITBIS en el total" : "Activar ITBIS 18% en el total"}
                        className={`relative h-[28px] w-[50px] shrink-0 rounded-full border-none cursor-pointer transition-colors ${cartItbisEnabled ? "bg-[#59ee50]" : "bg-[#222]"
                          }`}
                      >
                        <span
                          className={`absolute top-[4px] left-[4px] block size-[20px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${cartItbisEnabled ? "translate-x-[22px]" : "translate-x-0"
                            }`}
                        />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-[10px] rounded-[14px] border border-white/20 bg-[#0a0a0a] px-4 py-3">
                      <div className="flex flex-col min-w-0">
                        <span className="font-['Inter',sans-serif] text-zinc-300 text-[13px] font-medium leading-tight">
                          Propina legal 10%
                        </span>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={cartPropinaEnabled}
                        onClick={() => setCartPropinaEnabled((v) => !v)}
                        aria-label={cartPropinaEnabled ? "Desactivar propina legal 10%" : "Activar propina legal 10%"}
                        className={`relative h-[28px] w-[50px] shrink-0 rounded-full border-none cursor-pointer transition-colors ${cartPropinaEnabled ? "bg-[#59ee50]" : "bg-[#222]"
                          }`}
                      >
                        <span
                          className={`absolute top-[4px] left-[4px] block size-[20px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${cartPropinaEnabled ? "translate-x-[22px]" : "translate-x-0"
                            }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Main Totals Card */}
                  <div className="bg-[#0a0a0a] border border-white/20 rounded-[20px] p-6 flex flex-col gap-3.5 shrink-0 relative overflow-hidden mt-2">
                    <div className="flex justify-between items-center relative z-10">
                      <span className="font-['Inter',sans-serif] text-zinc-500 text-[13px]">Subtotal</span>
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-300 text-[14px]">{formatMoney(calcSubtotal)}</span>
                    </div>
                    <div className="flex justify-between items-center relative z-10">
                      <span className="font-['Inter',sans-serif] text-zinc-500 text-[13px]">
                        {cartItbisEnabled ? (itbisIncluded ? "ITBIS 18% (incluido)" : "ITBIS (18%)") : "ITBIS (no incluido)"}
                      </span>
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-300 text-[14px]">{formatMoney(calcItbis)}</span>
                    </div>
                    <div className="flex justify-between items-center relative z-10">
                      <span className="font-['Inter',sans-serif] text-zinc-500 text-[13px]">
                        {cartPropinaEnabled ? "Propina legal (10%)" : "Propina legal (no incluida)"}
                      </span>
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-300 text-[14px]">{formatMoney(calcPropina)}</span>
                    </div>
                    <div className="h-[1px] bg-zinc-900 my-1 relative z-10" />
                    <div className="flex justify-between items-end relative z-10">
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-400 text-[14px]">
                        TOTAL COBRAR
                      </span>
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#ff906d] text-[24px] leading-none tracking-tight">
                        {formatMoney(calcTotal)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right Column: customer, NCF, payment, confirm */}
                <div className="md:col-span-6 flex flex-col gap-5 md:overflow-y-auto pr-1 h-full custom-scrollbar md:border-l md:border-zinc-900 md:pl-7">
                  
                  {/* Customer Selector Card */}
                  <div className="flex flex-col gap-2 shrink-0">
                    <span className="text-white font-['Space_Grotesk',sans-serif] font-bold text-[12px] uppercase tracking-[1px] px-1">
                      Cliente
                    </span>
                    <div className="bg-zinc-900/30 border border-white/20 rounded-2xl p-3">
                      <CustomerSelect
                        tenantId={tenantId}
                        value={takeoutCustomer}
                        onChange={(customer) => {
                          setTakeoutCustomer(customer);
                          setTakeoutCustomerName(customer?.name ?? orderToCharge?.customerName ?? "");
                        }}
                        onQueryChange={(query) => setTakeoutCustomerName(query || (orderToCharge?.customerName ?? ""))}
                        compact
                      />
                    </div>
                    {fiscalCustomerIssue && (
                      <div className="rounded-[12px] border border-[#59ee50]/30 bg-[#59ee50]/10 px-[14px] py-[10px] text-[#d7ffd4] text-[12px] leading-relaxed">
                        {fiscalCustomerIssue}
                      </div>
                    )}
                    <p className="px-1 text-[11px] font-['Inter',sans-serif] text-zinc-500">
                      {orderToCharge && !takeoutCustomer
                        ? `La factura sale a nombre de ${takeoutCustomerName}. Elige un cliente solo si quieres cambiarlo.`
                        : "Si no seleccionás un cliente, el nombre escrito se imprimirá sin crear un registro nuevo."}
                    </p>
                  </div>

                  {/* NCF Selection Cards */}
                  {tenantNcfFiscalActive && !skipFiscal && (
                    <div className="flex flex-col gap-3 shrink-0 bg-zinc-900/20 border border-white/20 rounded-2xl p-4">
                      <div className="flex items-center justify-between gap-[10px] rounded-[14px] border border-white/20 bg-[#0a0a0a] px-4 py-3">
                        <div className="flex flex-col min-w-0">
                          <span className="font-['Inter',sans-serif] text-zinc-200 text-[13px] font-medium leading-tight">
                            Solicita comprobante fiscal
                          </span>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          id="solicita-comprobante-toggle"
                          aria-checked={solicitaComprobante}
                          onClick={() => {
                            const next = !solicitaComprobante;
                            setSolicitaComprobante(next);
                            const target = pickCheckoutNcfType(checkoutNcfOptions, next);
                            if (target) setSelectedNcfType(target);
                          }}
                          className={`relative h-[28px] w-[50px] shrink-0 rounded-full border-none cursor-pointer transition-colors ${solicitaComprobante ? "bg-[#ff906d]" : "bg-[#222]"}`}
                        >
                          <span className={`absolute top-[4px] left-[4px] block size-[20px] rounded-full bg-white shadow-sm transition-transform duration-200 ease-out ${solicitaComprobante ? "translate-x-[22px]" : "translate-x-0"}`} />
                        </button>
                      </div>

                      {solicitaComprobante && (
                        <div className="flex flex-col gap-2 pt-1 border-t border-white/20 mt-1">
                          <label htmlFor="ncf-select" className="text-zinc-400 font-['Space_Grotesk',sans-serif] font-bold text-[11px] uppercase tracking-[1px] px-1">
                            Tipo NCF
                          </label>
                          <Select
                            value={selectedNcfType}
                            onValueChange={(val) => {
                              if (checkoutNcfOptions.some((o) => o.codigo === val)) {
                                setSelectedNcfType(val as NcfTypeCode);
                              }
                            }}
                          >
                            <SelectTrigger className="w-full rounded-[14px] border border-white/20 bg-[#0a0a0a] px-4 py-3.5 font-['Inter',sans-serif] text-zinc-200 text-[13px] outline-none focus:border-[#ff906d]/50 transition-colors cursor-pointer h-auto shadow-sm">
                              <SelectValue placeholder="Tipo NCF" />
                            </SelectTrigger>
                            <SelectContent className="rounded-xl bg-[#111] border-white/10 text-zinc-200">
                              {checkoutNcfOptions.map((opcion) => (
                                <SelectItem key={opcion.codigo} value={opcion.codigo}>
                                  {opcion.codigo} - {opcion.descripcion.replace(`${opcion.codigo} - `, "")}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}

                    </div>
                  )}

                  {/* Payment Method Section */}
                  <div className="flex flex-col gap-2 shrink-0">
                    <span className="text-white font-['Space_Grotesk',sans-serif] font-bold text-[12px] uppercase tracking-[1px] px-1">
                      Método de pago
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { value: "efectivo" as const, label: "Efectivo", icon: "💵" },
                          { value: "tarjeta" as const, label: "Tarjeta", icon: "💳" },
                          { value: "digital" as const, label: "Digital", icon: "📱" },
                          { value: "transferencia" as const, label: "Transf.", icon: "🏦" },
                          { value: "fiado" as const, label: "A crédito", icon: "🤝" },
                        ] as const
                      ).map((method) => {
                        const active = paymentMethod === method.value;
                        const isFiadoLocked = method.value === "fiado" && !canUseFeature(plan, "accounts_receivable");
                        return (
                          <button
                            type="button"
                            key={method.value}
                            onClick={() => {
                              if (isFiadoLocked) {
                                setDeleteConfirm({
                                  open: true,
                                  title: "Función Premium",
                                  message: "🔒 El pago 'A crédito' (Cuentas por Cobrar) es una función del Plan Profesional.\n\n¿Deseas solicitar la actualización de tu plan por WhatsApp?",
                                  variant: "primary",
                                  onConfirm: () => {
                                    setDeleteConfirm(s => ({ ...s, open: false }));
                                    window.open("https://wa.me/18096041078?text=Hola%20Cyberbistro%2C%20quiero%20actualizar%20mi%20plan%20para%20usar%20Cuentas%20por%20Cobrar", "_blank", "noopener,noreferrer");
                                  }
                                });
                                return;
                              }
                              setPaymentMethod(method.value);
                            }}
                            className={`flex items-center gap-3 px-4 py-3.5 rounded-xl cursor-pointer border transition-all active:scale-95 justify-start ${
                              active
                                  ? "bg-[#ff906d] border-[#ff906d] text-[#5b1600] shadow-[0_4px_12px_rgba(255,144,109,0.2)] font-bold"
                                  : "bg-zinc-900/50 border-white/20 text-zinc-300 hover:bg-zinc-800 hover:border-white/40"
                            } ${isFiadoLocked ? "opacity-60" : ""}`}
                          >
                            <span className="text-[18px]">{method.icon}</span>
                            <span className="font-['Space_Grotesk',sans-serif] text-[12px] uppercase tracking-[0.5px] flex items-center gap-1.5">
                              {method.label} {isFiadoLocked && <span>🔒</span>}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Cash Calculator Section */}
                  {(paymentMethod === "efectivo" || paymentMethod === "fiado") && (
                    <div className="flex flex-col gap-2 shrink-0 bg-zinc-900/20 border border-white/20 rounded-2xl p-4">
                      <label htmlFor="cash-received-input" className="text-white font-['Space_Grotesk',sans-serif] font-bold text-[12px] uppercase tracking-[1px]">
                        {paymentMethod === "fiado" ? "Abono inicial (opcional)" : "Dinero recibido (opcional)"}
                      </label>
                      <div className="relative">
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500 font-['Space_Grotesk',sans-serif] font-bold text-[14px]">RD$</span>
                        <input
                          id="cash-received-input"
                          type="number"
                          min="0"
                          step="0.01"
                          inputMode="decimal"
                          value={cashReceivedInput}
                          onChange={(e) => setCashReceivedInput(e.target.value)}
                          placeholder="Ej: 1000"
                          className="w-full rounded-xl border border-white/20 bg-zinc-950 pl-12 pr-4 py-3 font-['Space_Grotesk',sans-serif] font-bold text-white text-[15px] outline-none focus:border-[#ff906d]/50 transition-colors"
                        />
                      </div>
                      {cashReceivedInput.trim() !== "" && (
                        <div className="flex justify-between items-center px-1 py-0.5">
                          <span className="text-zinc-500 text-[12px] font-['Inter',sans-serif]">
                            {paymentMethod === "fiado" ? "Balance pendiente:" : "Cambio devuelto:"}
                          </span>
                          <span className={`font-['Space_Grotesk',sans-serif] font-bold ${paymentMethod === "fiado" ? "text-[#ff906d]" : "text-[#59ee50]"} text-[14px]`}>
                            {formatMoney(
                              paymentMethod === "fiado"
                                ? Math.max(0, calcTotal - Number(cashReceivedInput.replace(",", ".")))
                                : Math.max(0, Number(cashReceivedInput.replace(",", ".")) - calcTotal || 0)
                            )}
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Action Buttons Section */}
                  <div className="flex gap-3 mt-2 pb-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setTakeoutCustomer(null);
                          setTakeoutCustomerName("");
                          setCashReceivedInput("");
                          setOrderNotes("");
                          resetSkipFiscal();
                          setShowPaymentModal(false);
                        }}
                        className="flex-1 bg-zinc-900 border border-white/20 rounded-xl py-3.5 font-['Space_Grotesk',sans-serif] font-bold text-zinc-400 text-[12px] tracking-[0.5px] uppercase cursor-pointer hover:border-white/40 hover:text-white transition-all active:scale-95"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => void imprimirPrecuentaTakeout()}
                        disabled={charging}
                        className="flex-1 bg-blue-600/20 border border-blue-500/50 rounded-xl py-3.5 font-['Space_Grotesk',sans-serif] font-bold text-blue-400 text-[12px] tracking-[0.5px] uppercase cursor-pointer hover:bg-blue-600/30 hover:text-blue-300 transition-all active:scale-95 disabled:opacity-50"
                      >
                        Pre-cuenta
                      </button>
                    <button
                      type="button"
                      onClick={() => void chargeSale()}
                      disabled={charging || !billingReady || Boolean(fiscalCustomerIssue)}
                      className="flex-1 bg-[#59ee50] rounded-xl py-3.5 font-['Space_Grotesk',sans-serif] font-bold text-[#0e0e0e] text-[12px] tracking-[0.5px] uppercase cursor-pointer border-none disabled:opacity-50 hover:bg-[#4cd444] transition-all shadow-[0_4px_12px_rgba(89,238,80,0.2)] active:scale-95"
                    >
                      {charging ? "Procesando..." : "Confirmar Pago"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}



      {/* CONSUMOS MODAL */}
      {showConsumosModal && selectedMesa && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          style={{ backgroundColor: "rgba(0,0,0,0.7)" }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowConsumosModal(false);
          }}
        >
          <div className="bg-[#1a1a1a] border border-[rgba(72,72,71,0.3)] rounded-[20px] p-[28px] w-[500px] max-h-[80vh] overflow-y-auto flex flex-col gap-[20px] shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[20px]">
                  Consumos Mesa {selectedMesa.numero}
                </span>
                {mesaConsumos.length > 0 && (
                  <div className="text-[#adaaaa] text-[12px] mt-1">
                    {`Total pendiente: ${currencySymbol} ${mesaConsumos
                      .reduce((sum, c) => sum + Number(c.subtotal), 0)
                      .toFixed(2)}`}
                  </div>
                )}
              </div>
              <button
                onClick={() => setShowConsumosModal(false)}
                className="text-[#6b7280] bg-transparent border-none cursor-pointer text-[20px] hover:text-white transition-colors leading-none"
              >
                ×
              </button>
            </div>

            {mesaConsumos.length === 0 ? (
              <div className="text-center py-[40px] text-[#adaaaa]">
                No hay consumos pendientes
              </div>
            ) : (
              <div className="flex flex-col gap-[8px]">
                {mesaConsumos.map((consumo) => (
                  <div
                    key={consumo.id}
                    className="bg-[#262626] rounded-[12px] p-[12px] flex items-center justify-between"
                  >
                    <div className="flex-1">
                      <div className="flex items-center gap-[8px]">
                        <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[14px]">
                          {consumo.cantidad}× {consumo.nombre}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded ${consumo.tipo === "cocina"
                            ? "bg-[#ff906d]/20 text-[#ff906d]"
                            : "bg-[#59ee50]/20 text-[#59ee50]"
                            }`}
                        >
                          {consumo.tipo === "cocina" ? "🍳 Cocina" : "🥤 Directo"}
                        </span>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded ${consumo.estado === "pagado"
                            ? "bg-green-500/20 text-green-500"
                            : consumo.estado === "entregado"
                              ? "bg-blue-500/20 text-blue-500"
                              : "bg-yellow-500/20 text-yellow-500"
                            }`}
                        >
                          {consumo.estado}
                        </span>
                      </div>
                      <div className="text-[#adaaaa] text-[12px] mt-1">
                        {new Date(consumo.created_at).toLocaleTimeString("es-DO", {
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: true,
                        })}
                      </div>
                      <CartLineOptionsSummary
                        opciones={parseOptionSnapshot(consumo.opciones)}
                        className="pl-0 mt-1"
                      />
                    </div>
                    <div className="text-right">
                      <div className="font-['Space_Grotesk',sans-serif] font-bold text-[#ff906d] text-[16px]">
                        {`${currencySymbol} ${Number(consumo.subtotal).toFixed(2)}`}
                      </div>
                      <div className="text-[#adaaaa] text-[11px]">
                        {`${currencySymbol} ${Number(consumo.precio_unitario).toFixed(2)} c/u`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex gap-[10px] pt-[10px] border-t border-[rgba(72,72,71,0.3)]">
              <button
                onClick={() => setShowConsumosModal(false)}
                className="flex-1 bg-[#262626] border border-[rgba(72,72,71,0.3)] rounded-[12px] py-[12px] font-['Space_Grotesk',sans-serif] font-bold text-[#adaaaa] text-[12px] tracking-[0.5px] uppercase cursor-pointer hover:border-[rgba(255,144,109,0.3)] hover:text-white transition-colors"
              >
                Cerrar
              </button>
              {mesaConsumos.length > 0 && (
                <button
                  onClick={openPaymentModal}
                  disabled={!billingReady}
                  className="flex-1 bg-[#ff906d] rounded-[12px] py-[12px] font-['Space_Grotesk',sans-serif] font-bold text-[#5b1600] text-[12px] tracking-[0.5px] uppercase cursor-pointer border-none hover:bg-[#ff784d] transition-colors"
                >
                  Cobrar
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={deleteConfirm.open}
        title={deleteConfirm.title}
        message={deleteConfirm.message}
        onConfirm={deleteConfirm.onConfirm}
        onCancel={() => setDeleteConfirm(s => ({ ...s, open: false }))}
        variant={deleteConfirm.variant}
      />

      {pickerTarget && (
        <ModifierPickerDialog
          open={true}
          mode={pickerTarget.mode}
          platoName={pickerTarget.plato.nombre}
          basePrice={pickerTarget.plato.precio}
          groups={pickerTarget.groups}
          initialOptions={pickerTarget.line?.opciones}
          initialQuantity={pickerTarget.line?.cantidad}
          initialNote={pickerTarget.line?.nota}
          formatMoney={formatMoney}
          onClose={() => setPickerTarget(null)}
          onConfirm={handlePickerConfirm}
        />
      )}
    </div>
  );
}
