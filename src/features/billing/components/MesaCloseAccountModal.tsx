import { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import { toast } from "sonner";
import { useLiveTables } from "../../../shared/hooks/useLiveTables";
import { supabase } from "../../../shared/lib/supabase";
import { useAuth, ensureAuthSessionFresh } from "../../../shared/hooks/useAuth";
import { buildFacturaReceiptHtml } from "../../../shared/lib/receiptTemplates";
import { getThermalPrintSettings } from "../../../shared/lib/thermalStorage";
import { printThermalHtml, type PrintThermalResult } from "../../../shared/lib/thermalPrint";
import { printLocalInvoiceReceipt } from "../../../shared/lib/localInvoiceReceipt";
import { gateFiscalPrint, isEcfInvoiceDocument } from "../../../shared/lib/fiscalPrintGate";
import {
  DEFAULT_CHECKOUT_ECF_TYPE,
  getCheckoutNcfTypeOptions,
  isNcfTypeActive,
  pickCheckoutNcfType,
  type NcfTypeCode,
} from "../../../shared/lib/ncf";
import { getFiscalCustomerIssue } from "../lib/fiscalCustomerRequirement";
import { loadTenantBillingSettings } from "../../../shared/lib/tenantBillingSettings";
import { calculateInvoiceTotals } from "../../../shared/lib/billingTotals";
import { type FiscalMode } from "../../../shared/lib/fiscalTypes";
import { resolveActiveFiscalMode, runFiscalEngine, buildEcfDocumentWrites } from "../../../shared/lib/fiscalEngine";
import { resolveInitialSkipFiscal, resolveTogglesAfterSkipChange, shouldRunCheckoutFiscal } from "../../../shared/lib/checkoutFiscalSkip";
import { getDeviceId, getLocalFirstStatusSnapshot, LOCAL_NCF_RESERVED_PAYLOAD_FLAG, readLocalMirror, type LocalFirstWrite } from "../../../shared/lib/localFirst";
import { getNextFacturaNumber, getNextFacturaNumbers } from "../../../shared/lib/invoiceNumber";
import { CheckoutError, commitCheckout } from "../../../shared/lib/checkoutCommit";
import { createSingleFlight } from "../../../shared/lib/singleFlight";
import { readLocalConsumos } from "../../../shared/lib/ordersLocal";
import { isDesktopCloudUnavailable, isDesktopRuntime } from "../../../shared/lib/cloudAvailability";
import { useSucursal } from "../../../app/context/SucursalContext";
import { CustomerSelect } from "../../clientes/components/CustomerSelect";
import type { Customer } from "../../clientes/lib/customers";
import { readLocalCierres } from "../../cierre/lib/cierresLocal";
import { parseOptionSnapshot } from "../../menu/lib/modifiers";
import { groupConsumosForFactura as groupFacturaConsumos } from "../lib/groupConsumosForFactura";
import { CartLineOptionsSummary } from "../../pos/components/CartLineOptionsSummary";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";

const ITBIS = 0.18;

// Checks if there is an open operational cycle for the tenant and sucursal
async function hasOpenCycle(tenantId: string, sucursalId: string | null): Promise<boolean> {
  if (!sucursalId) return false;
  try {
    const cycles = await readLocalCierres(tenantId, { sucursalId });
    if (cycles.length > 0) {
      return cycles.some(c => !c.closed_at && (c.sucursal_id === sucursalId || !c.sucursal_id || c.sucursal_id === "main-process-default"));
    }
  } catch { /* fall through */ }
  try {
    const snapshot = await getLocalFirstStatusSnapshot(tenantId);
    const localMode = snapshot.status === "history_complete" || snapshot.status === "ready_history_syncing";
    if (localMode) {
      const cycles = await readLocalMirror<{ id: string; closed_at: string | null; sucursal_id?: string | null }>(tenantId, "cierres_operativos");
      return cycles.some(c => !c.closed_at && (c.sucursal_id === sucursalId || !c.sucursal_id || c.sucursal_id === "main-process-default"));
    }
  } catch { /* fall through to online */ }
  const { data, error } = await supabase
    .from("cierres_operativos")
    .select("id, sucursal_id")
    .eq("tenant_id", tenantId)
    .is("closed_at", null);
  if (error) {
    console.warn("Error checking open cycle:", error);
    return false;
  }
  return (data && (data as any[]).some(c => c.sucursal_id === sucursalId || !c.sucursal_id || c.sucursal_id === "main-process-default"));
}


const RD = (n: number) =>
  "RD$ " + n.toLocaleString("es-DO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

export interface MesaConsumoRow {
  id: string;
  mesa_numero: number | null;
  comanda_id: string | null;
  plato_id: number;
  nombre: string;
  categoria?: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  tipo: "cocina" | "directo";
  estado: "pedido" | "enviado_cocina" | "listo" | "entregado" | "pagado";
  factura_id: string | null;
  created_at: string;
  updated_at?: string;
  sucursal_id?: string | null;
  opciones?: unknown;
}

export interface MesaCloseAccountModalProps {
  open: boolean;
  onClose: () => void;
  tenantId: string | null;
  mesaNumero: number;
  /** Por defecto 18% (`ITBIS`). Pasá `0` para facturar sin ITBIS (p. ej. desde Venta con ITBIS apagado). */
  itbisRate?: number;
  /** Cobra 10% de propina legal sobre el subtotal para este cobro. */
  propinaEnabled?: boolean;
  /** Los precios del menú ya incluyen ITBIS (base = precio / 1.18). */
  itbisIncluded?: boolean;
  onItbisChange?: (enabled: boolean) => void;
  onPropinaChange?: (enabled: boolean) => void;
  onSettled?: (remaining: MesaConsumoRow[]) => void | Promise<void>;
  /** Solo cuando la mesa queda sin consumos pendientes tras un cobro completo. */
  onPaidFull?: () => void;
}

const LIVE_TABLES = ["consumos"] as const;

function accountKey(rows: readonly MesaConsumoRow[]): string {
  return rows.map((row) => `${row.id}:${row.cantidad}:${Number(row.subtotal)}`).sort().join("|");
}

async function loadTableConsumption(
  tenantId: string,
  mesaNumero: number,
  sucursalId: string | null,
  { throwOnError = false } = {}
): Promise<MesaConsumoRow[]> {
  if (!sucursalId) return [];
  try {
    const snapshot = await getLocalFirstStatusSnapshot(tenantId);
    const shouldTrustLocal =
      snapshot.status === "history_complete" ||
      snapshot.status === "ready_history_syncing" ||
      (typeof navigator !== "undefined" && !navigator.onLine) ||
      (await isDesktopCloudUnavailable());

    if (isDesktopRuntime() || shouldTrustLocal) {
      const localRows = (await readLocalConsumos(tenantId, { sucursalId, mesaNumero, unpaidOnly: true, throwOnError })) as unknown as MesaConsumoRow[];
      if (localRows && (localRows.length > 0 || isDesktopRuntime())) {
        return localRows
          .filter((row) => Number(row.mesa_numero) === mesaNumero && (!row.sucursal_id || row.sucursal_id === sucursalId || row.sucursal_id === "main-process-default"))
          .filter((row) => row.estado !== "pagado")
          .sort((a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime());
      }
    }
  } catch (err) {
    if (throwOnError) throw err;
    if (typeof navigator !== "undefined" && !navigator.onLine) return [];
  }

  const { data, error } = await supabase
    .from("consumos")
    .select("*")
    .eq("tenant_id", tenantId)
    .or(`sucursal_id.eq.${sucursalId},sucursal_id.is.null`)
    .eq("mesa_numero", mesaNumero)
    .neq("estado", "pagado")
    .order("created_at", { ascending: true });

  if (error && throwOnError) throw error;
  if (error || !data) return [];
  return data as MesaConsumoRow[];
}

async function groupConsumosForFactura(
  tenantId: string,
  consumos: MesaConsumoRow[],
  itbisRate: number,
  propinaEnabled: boolean,
  sucursalId: string | null,
  itbisIncluded = false
) {
  const plateIds = [...new Set(consumos.map((consumo) => consumo.plato_id))];
  const categoriaPorPlato = new Map<number, string>();

  if (plateIds.length > 0) {
    const localPlates = await (async () => {
      if (!(await isDesktopCloudUnavailable())) return null;
      return readLocalMirror<{ id: number; categoria?: string | null; sucursal_id?: string | null }>(tenantId, "platos")
        .then(rows => rows.filter(r => r.sucursal_id === sucursalId))
        .catch(() => []);
    })();

    const data = localPlates ?? (await supabase
      .from("platos")
      .select("id, categoria")
      .eq("tenant_id", tenantId)
      .eq("sucursal_id", sucursalId)
      .in("id", plateIds)).data;

    for (const plate of (data as Array<{ id: number; categoria?: string | null }>) ?? []) {
      categoriaPorPlato.set(plate.id, plate.categoria?.trim() || "General");
    }
  }

  const facturaItems = groupFacturaConsumos(consumos, categoriaPorPlato);
  const grossSubtotal = consumos.reduce((sum, c) => sum + Number(c.subtotal), 0);
  const { subtotal, itbis, propina, total } = calculateInvoiceTotals({ subtotal: grossSubtotal, itbisRate, propinaEnabled, itbisIncluded });
  return { facturaItems, subtotal, itbis, propina, total };
}

export function MesaCloseAccountModal({
  open,
  onClose,
  tenantId,
  mesaNumero,
  itbisRate = ITBIS,
  propinaEnabled = false,
  itbisIncluded = false,
  onItbisChange,
  onPropinaChange,
  onSettled,
  onPaidFull,
}: MesaCloseAccountModalProps) {
  const { activeSucursalId } = useSucursal();
  const { rol } = useAuth();
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const [mesaConsumos, setMesaConsumos] = useState<MesaConsumoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [charging, setCharging] = useState(false);
  const [runCharge] = useState(createSingleFlight);
  const [paymentMethod, setPaymentMethod] = useState<
    "efectivo" | "tarjeta" | "digital" | "transferencia" | "fiado"
  >("efectivo");
  const [ncfFiscalActive, setNcfFiscalActive] = useState(false);
  const [solicitaComprobante, setSolicitaComprobante] = useState(false);
  const [skipFiscal, setSkipFiscal] = useState(false);
  const [selectedNcfType, setSelectedNcfType] = useState<NcfTypeCode>(DEFAULT_CHECKOUT_ECF_TYPE);
  const [ncfTiposActivos, setNcfTiposActivos] = useState<Record<string, boolean>>({});
  const [ecfAuthorizedTypes, setEcfAuthorizedTypes] = useState<string[] | null>(null);
  const [fiscalMode, setFiscalMode] = useState<FiscalMode>("internal_receipt");
  const [certificateId, setCertificateId] = useState<string | null>(null);

  // Business setting "Sin comprobante por defecto": the switch returns to this value after every payment.
  const [skipFiscalDefault, setSkipFiscalDefault] = useState(false);
  // Until the settings arrive the sale would go out without a receipt, and they would undo any switch
  // the cashier had just moved. Nothing can be changed or charged before that.
  const [settingsReady, setSettingsReady] = useState(false);

  const toggleSkipFiscal = () => {
    const next = !skipFiscal;
    setSkipFiscal(next);
    const effects = resolveTogglesAfterSkipChange(next);
    onItbisChange?.(effects.itbisEnabled);
    if (effects.clearSolicitaComprobante) {
      setSolicitaComprobante(false);
    }
  };

  const resetSkipFiscal = () => {
    setSkipFiscal(skipFiscalDefault);
    setSolicitaComprobante(false);
    if (skipFiscalDefault) onItbisChange?.(false);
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

  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [cashReceivedInput, setCashReceivedInput] = useState("");
  const [splitMode, setSplitMode] = useState(false);
  /** En modo dividir: cada línea de consumo va a una persona 1..splitParts (ítem completo, no se parte el monto). */
  const [personByConsumoId, setPersonByConsumoId] = useState<Record<string, number>>({});
  const [splitParts, setSplitParts] = useState(2);

  const fiscalCustomerIssue = getFiscalCustomerIssue({
    fiscalActive: ncfFiscalActive,
    solicitaComprobante,
    ncfType: selectedNcfType,
    customer: selectedCustomer,
  });

  useEffect(() => {
    if (!open) {
      setSplitMode(false);
      setPersonByConsumoId({});
      setPaymentMethod("efectivo");
      setSelectedCustomer(null);
      setCashReceivedInput("");
      setSolicitaComprobante(false);
      setSkipFiscal(skipFiscalDefault);
      return;
    }
    if (!tenantId) return;
    let cancelled = false;
    setLoading(true);
    void loadTableConsumption(tenantId, mesaNumero, activeSucursalId).then((rows) => {
      if (!cancelled) {
        setMesaConsumos(rows);
        setLoading(false);
      }
    }).catch(() => {
      if (cancelled) return;
      setLoading(false);
      toast.error("No se pudo cargar la cuenta. Cerrá y volvé a abrir el cobro.");
    });
    return () => {
      cancelled = true;
    };
  }, [open, tenantId, mesaNumero, activeSucursalId]);

  // Somebody added or charged something while the cashier was collecting: never collect an old total.
  const chargingRef = useRef(charging);
  const accountRef = useRef(mesaConsumos);
  useLayoutEffect(() => {
    chargingRef.current = charging;
    accountRef.current = mesaConsumos;
  }, [charging, mesaConsumos]);
  const refreshLiveAccount = async () => {
    if (!tenantId || chargingRef.current) return;
    const shown = accountRef.current;
    const rows = await loadTableConsumption(tenantId, mesaNumero, activeSucursalId, { throwOnError: true }).catch(() => null);
    // A charge that started meanwhile, or any newer list, wins over this reading.
    if (!rows || chargingRef.current || accountRef.current !== shown) return;
    if (accountKey(rows) === accountKey(shown)) return;
    setMesaConsumos(rows);
    toast.info(`La cuenta de la mesa ${mesaNumero} cambió. Revisá el total.`);
  };
  useLiveTables(tenantId, LIVE_TABLES, () => void refreshLiveAccount(), { enabled: open && !loading });

  useEffect(() => {
    if (!open) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !splitMode || mesaConsumos.length === 0) return;
    setPersonByConsumoId((prev) => {
      const next = { ...prev };
      const allowed = new Set(mesaConsumos.map((c) => c.id));
      for (const k of Object.keys(next)) {
        if (!allowed.has(k)) delete next[k];
      }
      for (const c of mesaConsumos) {
        let p = next[c.id];
        if (p == null || !Number.isFinite(p)) p = 1;
        next[c.id] = Math.min(Math.max(1, Math.floor(p)), splitParts);
      }
      return next;
    });
  }, [open, splitMode, mesaConsumos, splitParts]);

  useEffect(() => {
    if (!open || !tenantId) return;

    let cancelled = false;
    setSettingsReady(false);

    void loadTenantBillingSettings(tenantId).then(async (settings) => {
      if (cancelled) return;

      const isOnline = navigator.onLine;
      const { mode, certificateId: certId } = await resolveActiveFiscalMode(tenantId, settings, isOnline, rol);
      if (cancelled) return;
      setFiscalMode(mode);
      setCertificateId(certId);
      setNcfFiscalActive(mode !== "internal_receipt");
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

      // "Sin comprobante por defecto" starts the switch ON, which also keeps ITBIS off (still toggleable).
      const skipByDefault = resolveInitialSkipFiscal(settings?.sinComprobantePorDefecto);
      setSkipFiscalDefault(skipByDefault);
      setSkipFiscal(skipByDefault);
      if (skipByDefault) onItbisChange?.(false);
    }).finally(() => {
      if (!cancelled) setSettingsReady(true);
    });

    return () => {
      cancelled = true;
    };
  }, [open, tenantId, rol]);

  function collectPersonGroups(): Map<number, MesaConsumoRow[]> {
    const m = new Map<number, MesaConsumoRow[]>();
    for (let p = 1; p <= splitParts; p++) m.set(p, []);
    for (const c of mesaConsumos) {
      const raw = personByConsumoId[c.id];
      const p = Math.min(
        Math.max(1, raw == null || !Number.isFinite(raw) ? 1 : Math.floor(raw)),
        splitParts
      );
      m.get(p)!.push(c);
    }
    return m;
  }

  function assignRoundRobinByItems() {
    if (mesaConsumos.length === 0) return;
    const next: Record<string, number> = { ...personByConsumoId };
    mesaConsumos.forEach((c, i) => {
      next[c.id] = (i % splitParts) + 1;
    });
    setPersonByConsumoId(next);
  }

  function assignAllToPerson(person: number) {
    const p = Math.min(Math.max(1, person), splitParts);
    const next: Record<string, number> = {};
    for (const c of mesaConsumos) next[c.id] = p;
    setPersonByConsumoId(next);
  }

  function calculateTotals() {
    const subtotal = mesaConsumos.reduce((sum, c) => sum + Number(c.subtotal), 0);
    return calculateInvoiceTotals({ subtotal, itbisRate, propinaEnabled, itbisIncluded });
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

  /**
   * Emite una factura por grupo de persona. Cada factura obtiene su propio NCF (secuencia +1 por factura).
   * `mode === "all"`: todas las personas con ítems. `mode === n`: solo persona n.
   */
  /** Reports a rejected sale and, when the account changed elsewhere, shows its current items. */
  function runCheckout(charge: () => Promise<void>) {
    return runCharge(() => chargeTable(charge));
  }

  async function chargeTable(charge: () => Promise<void>) {
    try {
      await charge();
    } catch (err) {
      console.error("Error al cobrar la mesa:", err);
      alert(err instanceof Error ? err.message : "No se pudo completar el cobro.");
      if (err instanceof CheckoutError && tenantId) {
        const rows = await loadTableConsumption(tenantId, mesaNumero, activeSucursalId).catch(() => null);
        if (rows) {
          setMesaConsumos(rows);
          void onSettled?.(rows);
        }
      }
    } finally {
      setCharging(false);
    }
  }

  async function createSplitInvoices(mode: "all" | number) {
    if (!tenantId) return;
    if (paymentMethod === "fiado" && !selectedCustomer) {
      alert("Para registrar una venta a crédito, es obligatorio seleccionar un cliente.");
      return;
    }
    // Ensure there is an open operational cycle before creating invoices
    const cycleOpen = await hasOpenCycle(tenantId, activeSucursalId);
    if (!cycleOpen) {
      alert("No hay un ciclo operativo abierto. Inicie un ciclo antes de cobrar.");
      return;
    }

    const groups = collectPersonGroups();
    const personsWithItems = Array.from({ length: splitParts }, (_, i) => i + 1).filter(
      (p) => (groups.get(p)?.length ?? 0) > 0
    );

    const order =
      mode === "all"
        ? personsWithItems
        : typeof mode === "number" && mode >= 1 && mode <= splitParts
          ? (groups.get(mode)?.length ?? 0) > 0
            ? [mode]
            : []
          : [];

    if (order.length === 0) {
      alert(
        mode === "all"
          ? "No hay ítems asignados a ninguna persona."
          : `La persona ${mode} no tiene ítems asignados.`
      );
      return;
    }

    if (fiscalCustomerIssue) {
      return;
    }

    setCharging(true);
    await ensureAuthSessionFresh();

    const paidConsumoIds = new Set<string>();
    const facturasToPrint: Array<{ factura: Record<string, unknown>; numero: number }> = [];
    const checkoutWrites: LocalFirstWrite[] = [];
    const deviceId = await getDeviceId();
    try {
      const reservedFacturaNumbers = await getNextFacturaNumbers(tenantId, order.length);

      const localFacturaIds = new Map<number, string>();
      const numeroFacturas = new Map<number, number>();
      for (const [reservationIndex, personIndex] of order.entries()) {
        localFacturaIds.set(personIndex, crypto.randomUUID());
        numeroFacturas.set(personIndex, reservedFacturaNumbers[reservationIndex]);
      }

      const reservedFiscalByPerson = new Map<number, Awaited<ReturnType<typeof runFiscalEngine>>>();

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
        for (const personIndex of order) {
          const facturaId = localFacturaIds.get(personIndex)!;
          const numFactura = numeroFacturas.get(personIndex)!;
          let ncfPart: Awaited<ReturnType<typeof runFiscalEngine>> = null;
          try {
            ncfPart = await runFiscalEngine({
              tenantId,
              activeMode: fiscalMode,
              certificateId,
              facturaId,
              numeroFactura: numFactura,
              clientRnc: selectedCustomer?.document_id?.trim() || "",
              preferredNcfType: targetNcfType,
              deviceId,
            });
          } catch (err) {
            alert(err instanceof Error ? err.message : "No se pudo procesar la facturación fiscal. No se emitió la factura.");
            return;
          }
          reservedFiscalByPerson.set(personIndex, ncfPart);
        }
      }

      for (const personIndex of order) {
        const consumosToInvoice = groups.get(personIndex)!;
        if (consumosToInvoice.length === 0) continue;

        const { facturaItems, subtotal, itbis, propina, total } = await groupConsumosForFactura(
          tenantId,
          consumosToInvoice,
          itbisRate,
          propinaEnabled,
          activeSucursalId,
          itbisIncluded
        );

        const ncfPart = reservedFiscalByPerson.get(personIndex) ?? null;
        const localFacturaId = localFacturaIds.get(personIndex)!;
        const numFactura = numeroFacturas.get(personIndex)!;

        const ecfDocumentId = ncfPart?.ecfType ? crypto.randomUUID() : null;
        const now = new Date().toISOString();
        const insertRow: Record<string, unknown> = {
          id: localFacturaId,
          tenant_id: tenantId,
          sucursal_id: activeSucursalId,
          numero_factura: numFactura,
          mesa_numero: mesaNumero,
          estado: paymentMethod === "fiado" ? "pendiente" : "pagada",
          metodo_pago: paymentMethod,
          subtotal,
          itbis,
          propina,
          total,
          items: facturaItems,
          notas: `Mesa ${mesaNumero} — Persona ${personIndex} de ${splitParts} (${consumosToInvoice.length} líneas)`,
          pagada_at: paymentMethod === "fiado" ? null : now,
          monto_recibido: null,
          cambio_devuelto: null,
          fiscal_mode: ncfPart ? fiscalMode : "internal_receipt",
          fiscal_status: ncfPart?.ecfType ? "pending_offline" : null,
          fiscal_document_id: ecfDocumentId,
          created_at: now,
          updated_at: now,
        };
        if (ncfPart) {
          insertRow.ncf = ncfPart.ncf;
          insertRow.ncf_tipo = ncfPart.ncf_tipo;
          if (ncfPart.reservationSource === "local_mirror") {
            insertRow[LOCAL_NCF_RESERVED_PAYLOAD_FLAG] = true;
          }
        }
        if (selectedCustomer) {
          insertRow.customer_id = selectedCustomer.id;
          insertRow.cliente_nombre = selectedCustomer.name;
          if (selectedCustomer.document_id?.trim()) {
            insertRow.cliente_rnc = selectedCustomer.document_id.trim();
          }
        }

        checkoutWrites.push({
          tenantId,
          tableName: "facturas",
          rowId: localFacturaId,
          op: "insert",
          payload: insertRow,
          deviceId,
        });

        if (paymentMethod === "fiado" && selectedCustomer) {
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
              customer_id: selectedCustomer.id,
              monto_total: total,
              monto_pagado: 0.00,
              fecha_emision: now,
              fecha_vencimiento: dueDate.toISOString(),
              estado: "pendiente",
              observacion: `Venta fiada parcial POS (Mesa ${mesaNumero}, Persona ${personIndex})`,
              created_at: now,
              updated_at: now,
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

        for (const consumo of consumosToInvoice) {
          checkoutWrites.push({
            tenantId,
            tableName: "consumos",
            rowId: consumo.id,
            op: "update",
            payload: {
              ...consumo,
              mesa_numero: consumo.mesa_numero ?? mesaNumero,
              estado: "pagado",
              factura_id: localFacturaId,
              updated_at: new Date().toISOString(),
            },
            deviceId,
          });
          paidConsumoIds.add(consumo.id);
        }
        facturasToPrint.push({ factura: insertRow, numero: numFactura });
      }
    } finally {
      setCharging(false);
    }

    const updatedConsumos = mesaConsumos.filter((consumo) => !paidConsumoIds.has(consumo.id));
    if (updatedConsumos.length === 0) {
      for (const comandaId of new Set(mesaConsumos.map((consumo) => consumo.comanda_id).filter(Boolean))) {
        checkoutWrites.push({ tenantId, tableName: "comandas", rowId: comandaId!, op: "delete", deviceId });
      }
    }
    const ecfFacturas: Array<{ factura: Record<string, unknown>; numero: number }> = [];
    const nonEcfPrints: Array<{ id: string; label: string; print: () => Promise<PrintThermalResult> }> = [];
    for (const item of facturasToPrint) {
      if (isEcfInvoiceDocument(item.factura)) {
        ecfFacturas.push(item);
      } else {
        nonEcfPrints.push({
          id: String(item.factura.id),
          label: `Factura #${item.numero}`,
          print: () => printLocalInvoiceReceipt({ tenantId, factura: item.factura, numeroFactura: item.numero }),
        });
      }
    }
    await commitCheckout({
      writes: checkoutWrites,
      prints: nonEcfPrints,
    });
    for (const item of ecfFacturas) {
      void gateFiscalPrint({
        tenantId,
        factura: item.factura,
        numeroFactura: item.numero,
      });
    }
    setMesaConsumos(updatedConsumos);
    void onSettled?.(updatedConsumos);
    resetSkipFiscal();

    if (updatedConsumos.length === 0) {
      if (mode === "all" && order.length > 1) {
        alert(`✅ Se emitieron ${order.length} facturas (cada una con su NCF si está activo).`);
      }
      setSplitMode(false);
      setPersonByConsumoId({});
      onPaidFull?.();
      onClose();
    } else {
      const partsDone = mode === "all" ? order.length : 1;
      alert(
        `✅ Factura(s) emitida(s): ${partsDone}.\n\nQuedan ${updatedConsumos.length} línea(s) pendiente(s) en la mesa.`
      );
    }
  }

  async function imprimirPrecuenta() {
    if (!tenantId || mesaConsumos.length === 0) return;
    setCharging(true);

    try {
      let tenantPrintData: any = null;
      if (!navigator.onLine || (await isDesktopCloudUnavailable())) {
        const localTenants = await readLocalMirror<any>(tenantId, "tenants").catch(() => []);
        tenantPrintData = localTenants.find((t) => t.id === tenantId) ?? null;
      } else {
        const { data: t, error } = await supabase
          .from("tenants")
          .select("nombre_negocio, rnc, direccion, telefono, logo_url, menu_url, ecf_environment, logo_size_px, logo_offset_x, logo_offset_y, moneda")
          .eq("id", tenantId)
          .maybeSingle();
        if (!error && t) {
          tenantPrintData = t;
        }
      }
      if (!tenantPrintData) {
        tenantPrintData = { nombre_negocio: "Pre-cuenta" };
      }

      const { facturaItems, subtotal, itbis, propina, total } = await groupConsumosForFactura(
        tenantId,
        mesaConsumos,
        itbisRate,
        propinaEnabled,
        activeSucursalId,
        itbisIncluded
      );

      const precuentaFactura = {
        items: facturaItems,
        subtotal,
        itbis,
        propina,
        total,
        metodo_pago: "N/A",
        mesa_numero: mesaNumero,
        notas: "PRE-CUENTA",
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
        0, // numeroFactura = 0 significa pre-cuenta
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

  async function createInvoice() {
    if (!tenantId) return;
    if (paymentMethod === "fiado" && !selectedCustomer) {
      alert("Para registrar una venta a crédito, es obligatorio seleccionar un cliente.");
      return;
    }
    const cycleOpen = await hasOpenCycle(tenantId, activeSucursalId);
    if (!cycleOpen) {
      alert("No hay un ciclo operativo abierto. Inicie un ciclo antes de cobrar.");
      return;
    }
    if (mesaConsumos.length === 0) {
      alert("No hay consumos pendientes para cobrar");
      return;
    }

    if (fiscalCustomerIssue) {
      return;
    }

    setCharging(true);
    await ensureAuthSessionFresh();

    const deviceId = await getDeviceId();
    const nextFacturaNumber = await getNextFacturaNumber(tenantId);

    const consumosToBill = mesaConsumos;
    const { facturaItems, subtotal, itbis, propina, total } = await groupConsumosForFactura(
      tenantId,
      consumosToBill,
      itbisRate,
      propinaEnabled,
      activeSucursalId,
      itbisIncluded
    );
    const isFiado = paymentMethod === "fiado";
    const cashReceived =
      paymentMethod === "efectivo" || isFiado
        ? parseOptionalCashReceived(total, isFiado)
        : { amount: null, change: null };
    if (!cashReceived) {
      setCharging(false);
      return;
    }

    const localFacturaId = crypto.randomUUID();
    const now = new Date().toISOString();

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
          numeroFactura: nextFacturaNumber,
          clientRnc: selectedCustomer?.document_id?.trim() || "",
          preferredNcfType: targetNcfType,
          deviceId,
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
      numero_factura: nextFacturaNumber,
      metodo_pago: paymentMethod,
      estado: paymentMethod === "fiado" ? "pendiente" : "pagada",
      subtotal,
      itbis,
      propina,
      total,
      items: facturaItems,
      monto_recibido: cashReceived.amount,
      cambio_devuelto: cashReceived.change,
      pagada_at: paymentMethod === "fiado" ? null : now,
      fiscal_mode: ncfPart ? fiscalMode : "internal_receipt",
      fiscal_status: ncfPart?.ecfType ? "pending_offline" : null,
      fiscal_document_id: ecfDocumentId,
      created_at: now,
      updated_at: now,
      mesa_numero: mesaNumero,
      notas: `Mesa ${mesaNumero}`,
    };
    if (ncfPart) {
      facturaData.ncf = ncfPart.ncf;
      facturaData.ncf_tipo = ncfPart.ncf_tipo;
      if (ncfPart.reservationSource === "local_mirror") {
        facturaData[LOCAL_NCF_RESERVED_PAYLOAD_FLAG] = true;
      }
    }
    if (selectedCustomer) {
      facturaData.customer_id = selectedCustomer.id;
      facturaData.cliente_nombre = selectedCustomer.name;
      if (selectedCustomer.document_id?.trim()) {
        facturaData.cliente_rnc = selectedCustomer.document_id.trim();
      }
    }

    const checkoutWrites: LocalFirstWrite[] = [{
      tenantId,
      tableName: "facturas",
      rowId: localFacturaId,
      op: "insert",
      payload: facturaData,
      deviceId,
    }];

    if (paymentMethod === "fiado" && selectedCustomer) {
      const cxcId = crypto.randomUUID();
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 30); // 30 days default
      const initialCash = Number(cashReceived.amount ?? 0);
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
          customer_id: selectedCustomer.id,
          monto_total: total,
          monto_pagado: initialCash,
          fecha_emision: now,
          fecha_vencimiento: dueDate.toISOString(),
          estado: "pendiente",
          observacion: `Registrada automáticamente desde POS (Mesa ${mesaNumero}, Factura #${nextFacturaNumber})`,
          created_at: now,
          updated_at: now,
        },
        deviceId,
      });
      // Record the fiado down-payment as a cxc_pago so the debt balance is a
      // complete ledger. The cloud trigger recomputes monto_pagado from the SUM
      // of cxc_pagos, so without this row a later collection would drop the
      // down-payment from the balance. cycle_id is NULL on purpose: this cash is
      // already part of the invoice, and the cierre attributes cash to a cycle by
      // cxc_pagos.cycle_id — a cycle id here would double-count it in the drawer.
      if (initialCash > 0) {
        const initialPagoId = crypto.randomUUID();
        checkoutWrites.push({
          tenantId,
          tableName: "cxc_pagos",
          rowId: initialPagoId,
          op: "insert",
          payload: {
            id: initialPagoId,
            tenant_id: tenantId,
            sucursal_id: activeSucursalId,
            cuenta_cobrar_id: cxcId,
            monto: initialCash,
            metodo_pago: "efectivo",
            fecha_pago: now,
            cycle_id: null,
            created_by_auth_user_id: null,
            notas: "Adelanto inicial recibido con la factura",
            created_at: now,
          },
          deviceId,
        });
      }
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

    for (const consumo of consumosToBill) {
      checkoutWrites.push({
        tenantId,
        tableName: "consumos",
        rowId: consumo.id,
        op: "update",
        payload: {
          ...consumo,
          mesa_numero: consumo.mesa_numero ?? mesaNumero,
          estado: "pagado",
          factura_id: localFacturaId,
          updated_at: new Date().toISOString(),
        },
        deviceId,
      });
    }
    for (const comandaId of new Set(consumosToBill.map((consumo) => consumo.comanda_id).filter(Boolean))) {
      checkoutWrites.push({ tenantId, tableName: "comandas", rowId: comandaId!, op: "delete", deviceId });
    }
    const isEcf = isEcfInvoiceDocument(facturaData);
    if (isEcf) {
      await commitCheckout({
        writes: checkoutWrites,
        prints: [],
      });
      void gateFiscalPrint({
        tenantId,
        factura: facturaData,
        numeroFactura: nextFacturaNumber,
      });
    } else {
      await commitCheckout({
        writes: checkoutWrites,
        prints: [{ id: localFacturaId, label: `Factura #${nextFacturaNumber}`, print: () => printLocalInvoiceReceipt({ tenantId, factura: facturaData, numeroFactura: nextFacturaNumber }) }],
      });
    }

    const paidConsumoIds = new Set(consumosToBill.map((consumo) => consumo.id));
    const restantes = mesaConsumos.filter((consumo) => !paidConsumoIds.has(consumo.id));
    setMesaConsumos(restantes);
    void onSettled?.(restantes);

    setCharging(false);
    setSplitMode(false);
    setPersonByConsumoId({});
    setCashReceivedInput("");
    resetSkipFiscal();

    if (restantes.length === 0) {
      onPaidFull?.();
      onClose();
    } else {
      alert(
        `La factura se generó pero quedan ${restantes.length} consumo(s) sin marcar como pagado. Revisá la base de datos o intentá de nuevo.`
      );
    }
  }

  if (!open) return null;

  const { subtotal: calcSubtotal, itbis: calcItbis, propina: calcPropina, total: calcTotal } = calculateTotals();
  const splitGroups = splitMode && mesaConsumos.length > 0 ? collectPersonGroups() : null;
  const personsWithItems =
    splitGroups != null
      ? Array.from({ length: splitParts }, (_, i) => i + 1).filter(
          (p) => (splitGroups.get(p)?.length ?? 0) > 0
        )
      : [];

  function personIndexForConsumo(c: MesaConsumoRow): number {
    const raw = personByConsumoId[c.id];
    return Math.min(
      Math.max(1, raw == null || !Number.isFinite(raw) ? 1 : Math.floor(raw)),
      splitParts
    );
  }

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm transition-all duration-300"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="mesa-close-title"
        aria-describedby="mesa-close-description"
        className="bg-black border border-zinc-800/80 rounded-[24px] shadow-[0px_0px_50px_rgba(255,144,109,0.15)] w-full max-w-5xl max-h-[95vh] md:max-h-[85vh] flex flex-col overflow-hidden relative"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-zinc-900 shrink-0 relative z-10">
          <div>
            <h2 id="mesa-close-title" className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[22px] tracking-[0.5px] flex items-center gap-2">
              <span className="text-[#ff906d]">●</span> Cobrar Mesa {mesaNumero}
            </h2>
            {loading ? (
              <p id="mesa-close-description" className="text-zinc-500 text-[13px] mt-0.5 font-['Inter',sans-serif]">Cargando cuenta…</p>
            ) : mesaConsumos.length > 0 ? (
              <p id="mesa-close-description" className="text-zinc-400 text-[13px] mt-0.5 font-['Inter',sans-serif] flex items-center gap-1.5">
                <span className="px-2 py-0.5 text-[11px] font-bold bg-zinc-800 text-zinc-300 rounded-full">{mesaConsumos.length}</span>
                items pendientes
              </p>
            ) : (
              <p id="mesa-close-description" className="text-zinc-500 text-[13px] mt-0.5 font-['Inter',sans-serif]">Sin líneas pendientes</p>
            )}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal de cobro de mesa"
            className="text-zinc-400 bg-transparent border-none cursor-pointer text-[26px] hover:text-white transition-colors leading-none w-10 h-10 flex items-center justify-center rounded-full hover:bg-zinc-900"
          >
            ×
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto md:overflow-hidden p-6 relative z-10 grid grid-cols-1 md:grid-cols-12 gap-6 min-h-0">
          
          {/* Left Column: Items, Split breakdown, and Totals */}
          <div className="md:col-span-7 flex flex-col gap-4 md:overflow-y-auto custom-scrollbar h-full">
            {/* Split Account Switcher */}
            {mesaConsumos.length > 1 && (
              <div className="flex items-center justify-between bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 transition-all hover:border-zinc-800 shrink-0">
                <div className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <span className="text-base">🔄</span>
                    <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[15px]">Dividir cuenta</span>
                  </div>
                  <span className="text-zinc-500 text-[11px] font-['Inter',sans-serif]">
                    Asigná consumos a diferentes personas (facturas independientes)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSplitMode(!splitMode);
                    if (!splitMode) setPersonByConsumoId({});
                  }}
                  className={`px-5 py-2.5 rounded-xl font-['Space_Grotesk',sans-serif] font-bold text-[13px] tracking-wide transition-all shadow-md active:scale-95 ${
                    splitMode 
                      ? "bg-[#ff906d] text-[#5b1600] hover:bg-[#ff8059]" 
                      : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-white"
                  }`}
                >
                  {splitMode ? "Activado" : "Activar"}
                </button>
              </div>
            )}

            {/* Split controls if splitMode is active */}
            {splitMode && mesaConsumos.length > 0 && (
              <div className="bg-zinc-900/40 border border-zinc-800/50 rounded-2xl p-4 flex flex-col gap-4 shrink-0">
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-400 text-[13px] font-medium font-['Inter',sans-serif]">Personas:</span>
                    <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 rounded-xl p-1">
                      <button
                        type="button"
                        onClick={() => setSplitParts((p) => Math.max(2, p - 1))}
                        aria-label="Reducir número de personas"
                        className="w-[30px] h-[30px] bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg flex items-center justify-center font-bold text-[16px] transition-colors active:scale-90"
                      >
                        −
                      </button>
                      <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[16px] min-w-[36px] text-center">
                        {splitParts}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSplitParts((p) => Math.min(12, p + 1))}
                        aria-label="Aumentar número de personas"
                        className="w-[30px] h-[30px] bg-zinc-800 hover:bg-zinc-700 text-white rounded-lg flex items-center justify-center font-bold text-[16px] transition-colors active:scale-90"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={assignRoundRobinByItems}
                      className="px-3.5 py-2 bg-[#59ee50]/10 border border-[#59ee50]/30 hover:bg-[#59ee50]/20 text-[#59ee50] text-[12px] font-bold rounded-xl transition-all active:scale-95"
                    >
                      Repartir en ronda
                    </button>
                    <button
                      type="button"
                      onClick={() => assignAllToPerson(1)}
                      className="px-3.5 py-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[12px] font-bold rounded-xl transition-all active:scale-95"
                    >
                      Todo a P1
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Items List Wrapper */}
            {/* Al dividir, la lista conserva su alto y la columna se desplaza: ahí se elige quién paga cada plato. */}
            <div className={`flex-1 flex flex-col ${splitMode ? "min-h-[230px]" : "min-h-0"}`}>
              <span className="text-white font-['Space_Grotesk',sans-serif] font-bold text-[11px] uppercase tracking-[1px] mb-3 px-1">
                Detalle del Consumo
              </span>
              <div className="flex-1 overflow-y-auto pr-2 flex flex-col gap-2 custom-scrollbar">
                {mesaConsumos.map((consumo) => {
                  const activePerson = personIndexForConsumo(consumo);
                  return (
                    <div
                      key={consumo.id}
                      className={`rounded-xl p-3.5 bg-[#0a0a0a] border transition-colors hover:bg-[#111] ${
                        splitMode 
                          ? "border-white/10 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between" 
                          : "border-white/20 flex items-center justify-between"
                      }`}
                    >
                      <div className="flex items-start gap-3.5">
                        <div className="min-w-[28px] h-[28px] rounded-lg bg-[#1a1a1a] border border-white/20 flex items-center justify-center font-['Space_Grotesk',sans-serif] font-bold text-white text-[13px]">
                          {consumo.cantidad}
                        </div>
                        <div>
                          <div className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[14px]">
                            {consumo.nombre}
                          </div>
                          <CartLineOptionsSummary
                            opciones={parseOptionSnapshot(consumo.opciones)}
                            className="pl-0 mt-0.5"
                          />
                          <div className="text-zinc-400 text-[12px] font-['Inter',sans-serif] mt-0.5">
                            RD$ {Number(consumo.precio_unitario).toFixed(2)} c/u
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between lg:justify-end gap-4">
                        <div className="text-right shrink-0">
                          <span className="text-[#ff906d] font-['Space_Grotesk',sans-serif] font-bold text-[14px]">
                            RD$ {Number(consumo.subtotal).toFixed(2)}
                          </span>
                        </div>

                        {splitMode && (
                          <div className="flex items-center gap-1.5 shrink-0 bg-zinc-950 p-1 rounded-xl border border-zinc-800/60">
                            {Array.from({ length: splitParts }, (_, i) => {
                              const pn = i + 1;
                              const on = pn === activePerson;
                              return (
                                <button
                                  key={pn}
                                  type="button"
                                  onClick={() =>
                                    setPersonByConsumoId((prev) => ({
                                      ...prev,
                                      [consumo.id]: pn,
                                    }))
                                  }
                                  className={`w-[28px] h-[28px] rounded-lg font-['Space_Grotesk',sans-serif] font-bold text-[12px] border-none cursor-pointer transition-all active:scale-90 ${
                                    on
                                      ? "bg-[#ff906d] text-[#5b1600] shadow-[0_0_8px_rgba(255,144,109,0.3)]"
                                      : "bg-zinc-800/60 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                                  }`}
                                >
                                  P{pn}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Split billing summary per person */}
            {splitMode && splitGroups != null && (
              <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-4 flex flex-col gap-2 shrink-0">
                <span className="text-zinc-500 font-['Space_Grotesk',sans-serif] font-bold text-[11px] uppercase tracking-[1px] mb-1">
                  Resumen de División
                </span>
                <div className="flex flex-col gap-2 max-h-[120px] overflow-y-auto pr-0.5 custom-scrollbar">
                  {Array.from({ length: splitParts }, (_, i) => i + 1).map((p) => {
                    const rows = splitGroups.get(p) ?? [];
                    if (rows.length === 0) return null;
                    const st = rows.reduce((s, c) => s + Number(c.subtotal), 0);
                    const { total } = calculateInvoiceTotals({ subtotal: st, itbisRate, propinaEnabled, itbisIncluded });
                    return (
                      <div key={p} className="flex justify-between items-center gap-4 bg-zinc-900/30 rounded-lg p-2 border border-zinc-900/50">
                        <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-300 text-[12px]">
                          Persona {p} <span className="text-zinc-500 font-normal">({rows.length} items)</span>
                        </span>
                        <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#59ee50] text-[13px] text-right">
                          {RD(total)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Charge Config Toggles */}
            <div className="flex flex-col gap-2 shrink-0">
              <div className="flex items-center justify-between gap-[10px] rounded-[10px] border border-black/10 bg-background px-[12px] py-[10px] dark:border-[rgba(72,72,71,0.28)] dark:bg-zinc-950">
                <div className="flex flex-col min-w-0">
                  <span className="font-['Inter',sans-serif] text-zinc-300 text-[12px] font-semibold leading-tight">
                    Sin comprobante
                  </span>
                  <span className="font-['Inter',sans-serif] text-zinc-500 text-[11px] leading-tight mt-0.5">
                    Recibo interno, no se envía a la DGII
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={!settingsReady}
                  id="mesa-skip-fiscal-toggle"
                  aria-checked={skipFiscal}
                  onClick={toggleSkipFiscal}
                  aria-label={skipFiscal ? "Desactivar modo sin comprobante" : "Activar modo sin comprobante"}
                  className={`relative h-[30px] w-[54px] shrink-0 rounded-full border-none cursor-pointer transition-colors ${skipFiscal ? "bg-[#ff906d]" : "bg-zinc-800"}`}
                >
                  <span
                    className={`absolute top-[5px] left-[5px] block size-[20px] rounded-full bg-white shadow transition-transform duration-200 ease-out ${skipFiscal ? "translate-x-[24px]" : "translate-x-0"}`}
                  />
                </button>
              </div>
              <div className="flex items-center justify-between gap-[10px] rounded-[10px] border border-black/10 bg-background px-[12px] py-[10px] dark:border-[rgba(72,72,71,0.28)] dark:bg-zinc-950">
                <div className="flex flex-col min-w-0">
                  <span className="font-['Inter',sans-serif] text-zinc-300 text-[12px] font-semibold leading-tight">
                    ITBIS 18%
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={!settingsReady}
                  aria-checked={itbisRate > 0}
                  onClick={() => onItbisChange?.(itbisRate === 0)}
                  aria-label={itbisRate > 0 ? "Desactivar ITBIS en el total" : "Activar ITBIS 18% en el total"}
                  className={`relative h-[30px] w-[54px] shrink-0 rounded-full border-none cursor-pointer transition-colors ${itbisRate > 0 ? "bg-[#59ee50]" : "bg-zinc-800"
                    }`}
                >
                  <span
                    className={`absolute top-[5px] left-[5px] block size-[20px] rounded-full bg-white shadow transition-transform duration-200 ease-out ${itbisRate > 0 ? "translate-x-[24px]" : "translate-x-0"
                      }`}
                  />
                </button>
              </div>
              <div className="flex items-center justify-between gap-[10px] rounded-[10px] border border-black/10 bg-background px-[12px] py-[10px] dark:border-[rgba(72,72,71,0.28)] dark:bg-zinc-950">
                <div className="flex flex-col min-w-0">
                  <span className="font-['Inter',sans-serif] text-zinc-300 text-[12px] font-semibold leading-tight">
                    Propina legal 10%
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  disabled={!settingsReady}
                  aria-checked={propinaEnabled}
                  onClick={() => onPropinaChange?.(!propinaEnabled)}
                  aria-label={propinaEnabled ? "Desactivar propina legal 10%" : "Activar propina legal 10%"}
                  className={`relative h-[30px] w-[54px] shrink-0 rounded-full border-none cursor-pointer transition-colors ${propinaEnabled ? "bg-[#59ee50]" : "bg-zinc-800"
                    }`}
                >
                  <span
                    className={`absolute top-[5px] left-[5px] block size-[20px] rounded-full bg-white shadow transition-transform duration-200 ease-out ${propinaEnabled ? "translate-x-[24px]" : "translate-x-0"
                      }`}
                  />
                </button>
              </div>
            </div>

            {/* Main Totals Card */}
            <div className="bg-zinc-950 border border-zinc-900 rounded-2xl p-5 flex flex-col gap-3 shrink-0 relative overflow-hidden">
              <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_left,rgba(255,144,109,0.03),transparent)] pointer-events-none" />
              <div className="flex justify-between items-center relative z-10">
                <span className="font-['Inter',sans-serif] text-zinc-500 text-[13px]">Subtotal</span>
                <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-300 text-[14px]">{RD(calcSubtotal)}</span>
              </div>
              <div className="flex justify-between items-center relative z-10">
                <span className="font-['Inter',sans-serif] text-zinc-500 text-[13px]">
                  {itbisRate > 0 ? (itbisIncluded ? "ITBIS 18% (incluido)" : "ITBIS (18%)") : "ITBIS (no incluido)"}
                </span>
                <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-300 text-[14px]">{RD(calcItbis)}</span>
              </div>
              <div className="flex justify-between items-center relative z-10">
                <span className="font-['Inter',sans-serif] text-zinc-500 text-[13px]">
                  {propinaEnabled ? "Propina legal (10%)" : "Propina legal (no incluida)"}
                </span>
                <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-300 text-[14px]">{RD(calcPropina)}</span>
              </div>
              <div className="h-[1px] bg-zinc-900 my-1 relative z-10" />
              <div className="flex justify-between items-end relative z-10">
                <span className="font-['Space_Grotesk',sans-serif] font-bold text-zinc-400 text-[14px]">
                  {splitMode ? "TOTAL MESA" : "TOTAL COBRAR"}
                </span>
                <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#ff906d] text-[24px] leading-none tracking-tight">
                  {RD(calcTotal)}
                </span>
              </div>
            </div>
          </div>

          {/* Right Column: Customer, NCF, Payment Methods, Received and Actions */}
          <div className="md:col-span-5 flex flex-col gap-5 md:overflow-y-auto pr-1 h-full custom-scrollbar md:border-l md:border-white/20 md:pl-6">
            
            {/* Customer Selector Card */}
            <div className="flex flex-col gap-2 shrink-0">
              <span className="text-white font-['Space_Grotesk',sans-serif] font-bold text-[11px] uppercase tracking-[1px] px-1">
                Cliente
              </span>
              <div className="bg-[#0a0a0a] border border-white/20 rounded-2xl p-3">
                <CustomerSelect
                  tenantId={tenantId}
                  value={selectedCustomer}
                  onChange={setSelectedCustomer}
                  compact
                />
              </div>
              {fiscalCustomerIssue && (
                <div className="rounded-[12px] border border-[#59ee50]/30 bg-[#59ee50]/10 px-[14px] py-[10px] text-[#d7ffd4] text-[12px] leading-relaxed">
                  {fiscalCustomerIssue}
                </div>
              )}
            </div>

            {/* NCF Selection Cards */}
            {ncfFiscalActive && !skipFiscal && (
              <div className="flex flex-col gap-3 shrink-0">
                <div className="flex items-center justify-between gap-[10px] rounded-[14px] border border-white/20 bg-[#0a0a0a] px-4 py-3">
                  <div className="flex flex-col min-w-0">
                    <span className="font-['Inter',sans-serif] text-zinc-200 text-[13px] font-medium leading-tight">
                      Solicita comprobante fiscal
                    </span>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!settingsReady}
                    id="mesa-solicita-comprobante-toggle"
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
                      <SelectTrigger
                        id="ncf-select"
                        className="w-full rounded-[14px] border border-white/20 bg-[#0a0a0a] px-4 py-3.5 font-['Inter',sans-serif] text-zinc-300 text-[13px] outline-none focus:border-[#ff906d]/50 transition-colors cursor-pointer h-auto shadow-sm"
                      >
                        <SelectValue placeholder="Seleccionar NCF" />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl border border-white/20 bg-[#111] text-zinc-300">
                        {checkoutNcfOptions.map((opcion) => (
                          <SelectItem
                            key={opcion.codigo}
                            value={opcion.codigo}
                            className="focus:bg-[#222] focus:text-white text-zinc-300 cursor-pointer"
                          >
                            {opcion.codigo} - {opcion.descripcion.replace(`${opcion.codigo} - `, "")}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                <span className="font-['Inter',sans-serif] text-zinc-500 text-[11px] leading-relaxed">
                  ※ Si divides la cuenta, todas las facturas de esta ronda usarán este tipo de NCF.
                </span>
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
                  return (
                    <button
                      type="button"
                      key={method.value}
                      onClick={() => setPaymentMethod(method.value)}
                      className={`flex items-center gap-3 px-4 py-3.5 rounded-xl cursor-pointer border transition-all active:scale-95 justify-start ${
                        active
                          ? "bg-[#ff906d] border-[#ff906d] text-[#5b1600] shadow-[0_4px_12px_rgba(255,144,109,0.2)] font-bold"
                          : "bg-zinc-900/50 border-white/20 text-zinc-300 hover:bg-zinc-800 hover:border-white/40"
                      }`}
                    >
                      <span className="text-[18px]">{method.icon}</span>
                      <span className="font-['Space_Grotesk',sans-serif] text-[12px] uppercase tracking-[0.5px]">
                        {method.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cash Calculator Section */}
            {(paymentMethod === "efectivo" || paymentMethod === "fiado") && !splitMode && (
              <div className="flex flex-col gap-2 shrink-0 bg-[#0a0a0a] border border-white/20 rounded-[20px] p-4">
                <label htmlFor="cash-received-input" className="text-white font-['Space_Grotesk',sans-serif] font-bold text-[11px] uppercase tracking-[1px]">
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
                    className="w-full rounded-[14px] border border-white/20 bg-[#111] pl-12 pr-4 py-3.5 font-['Space_Grotesk',sans-serif] font-bold text-white text-[15px] outline-none focus:border-[#ff906d]/50 transition-colors shadow-sm"
                  />
                </div>
                {cashReceivedInput.trim() !== "" && (
                  <div className="flex justify-between items-center px-1 py-1 mt-1">
                    <span className="text-zinc-400 text-[12px] font-['Inter',sans-serif]">
                      {paymentMethod === "fiado" ? "Balance pendiente:" : "Cambio devuelto:"}
                    </span>
                    <span className={`font-['Space_Grotesk',sans-serif] font-bold ${paymentMethod === "fiado" ? "text-[#ff906d]" : "text-[#59ee50]"} text-[15px]`}>
                      {RD(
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
            <div className="flex flex-col gap-3 mt-4 pb-2 shrink-0">
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 bg-[#111] border border-white/20 rounded-xl py-3.5 font-['Space_Grotesk',sans-serif] font-bold text-zinc-400 text-[12px] tracking-[0.5px] uppercase cursor-pointer hover:bg-[#1a1a1a] hover:text-white transition-all active:scale-95 shadow-sm"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  onClick={() => void imprimirPrecuenta()}
                  disabled={charging || loading || !settingsReady || mesaConsumos.length === 0}
                  className="flex-1 bg-white/5 border border-white/10 rounded-xl py-3.5 font-['Space_Grotesk',sans-serif] font-bold text-white text-[12px] tracking-[0.5px] uppercase cursor-pointer hover:bg-white/10 transition-all active:scale-95 disabled:opacity-50 shadow-sm"
                >
                  Pre-cuenta
                </button>

                {splitMode ? (
                  <button
                    type="button"
                    onClick={() => void runCheckout(() => createSplitInvoices("all"))}
                    disabled={charging || loading || !settingsReady || personsWithItems.length === 0 || Boolean(fiscalCustomerIssue)}
                    className="flex-1 bg-[#ff906d] rounded-xl py-3.5 font-['Space_Grotesk',sans-serif] font-bold text-[#0a0a0a] text-[12px] tracking-[0.5px] uppercase cursor-pointer border-none disabled:opacity-50 hover:bg-[#ff8059] transition-all shadow-[0_4px_20px_rgba(255,144,109,0.25)] active:scale-95"
                  >
                    {charging
                      ? "Procesando..."
                      : personsWithItems.length <= 1
                        ? "Emitir factura"
                        : `Emitir ${personsWithItems.length} facturas`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void runCheckout(createInvoice)}
                    disabled={charging || loading || !settingsReady || mesaConsumos.length === 0 || Boolean(fiscalCustomerIssue)}
                    className="flex-1 bg-[#59ee50] rounded-xl py-3.5 font-['Space_Grotesk',sans-serif] font-bold text-[#0a0a0a] text-[12px] tracking-[0.5px] uppercase cursor-pointer border-none disabled:opacity-50 hover:bg-[#4cd444] transition-all shadow-[0_4px_20px_rgba(89,238,80,0.25)] active:scale-95"
                  >
                    {charging ? "Procesando..." : "Confirmar Pago"}
                  </button>
                )}
              </div>

              {/* Individual Person Billing in Split Mode */}
              {splitMode && mesaConsumos.length > 0 && (
                <div className="flex flex-col gap-2 bg-zinc-900/10 border border-zinc-800/30 rounded-xl p-3 mt-1">
                  <span className="text-zinc-500 text-[10px] font-['Space_Grotesk',sans-serif] font-bold uppercase tracking-[1.5px] text-center block mb-1">
                    Cobrar solo una persona (factura individual)
                  </span>
                  <div className="flex flex-wrap gap-1.5 justify-center">
                    {Array.from({ length: splitParts }, (_, i) => i + 1).map((p) => {
                      const n = (splitGroups?.get(p) ?? []).length;
                      return (
                        <button
                          key={p}
                          type="button"
                          onClick={() => void runCheckout(() => createSplitInvoices(p))}
                          disabled={charging || loading || !settingsReady || n === 0 || Boolean(fiscalCustomerIssue)}
                          className="px-3 py-2 bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-zinc-200 text-[11px] font-bold font-['Space_Grotesk',sans-serif] rounded-lg border border-zinc-700/40 cursor-pointer transition-all active:scale-90"
                        >
                          Solo P{p}
                          {n > 0 ? ` (${n})` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );


}
