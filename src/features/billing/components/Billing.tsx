import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { ChevronDown, Eye, Pencil, Printer, Trash2, TrendingUp, DollarSign, RefreshCw, FileText, Activity, Calendar, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useLiveTables } from "../../../shared/hooks/useLiveTables";
import { supabase } from "../../../shared/lib/supabase";
import { useAuth, ensureAuthSessionFresh } from "../../../shared/hooks/useAuth";
import { buildCierreDiaReceiptHtml } from "../../../shared/lib/receiptTemplates";
import { getThermalPrintSettings } from "../../../shared/lib/thermalStorage";
import { printThermalHtml } from "../../../shared/lib/thermalPrint";
import { gateFiscalPrint, getRejectionMessage, isRejectedEcf } from "../../../shared/lib/fiscalPrintGate";
import { buildLocalInvoiceReceiptHtml } from "../../../shared/lib/localInvoiceReceipt";
import { formatPaymentMethodLabel } from "../../../shared/lib/paymentMethodLabel";
import { exportReceiptHtmlToPdf } from "../../../shared/lib/receiptPdf";
import { readLocalMirror, shouldReadLocalFirst } from "../../../shared/lib/localFirst";
import { readLocalInvoices } from "../lib/invoicesLocal";
import { searchInvoicesGlobal } from "../lib/invoicesSearch";
import { INVOICE_SEARCH_LIMIT, filterOnlyWithNcf, normalizeInvoiceQuery } from "../lib/invoiceSearch";
import { EditInvoiceHeaderModal } from "./EditInvoiceHeaderModal";
import { ExportFormato607 } from "./ExportFormato607";
import {
  INVOICE_LIST_WINDOW_MS,
  RECENT_CYCLES_LIMIT,
  fetchCloudInvoicesInRange,
  invoiceLoadStartIso,
  localDayBoundsToIso,
  pickRecentCycles,
} from "../lib/invoicesCloud";
import { readLocalCierres } from "../../cierre/lib/cierresLocal";
import { readLocalCuentasCobrar, readLocalCuentasPagar, readLocalCxcPagos, readLocalCxpPagos } from "../lib/accountsLocal";
import { readLocalExpenses, readLocalExpenseCategories } from "../../gastos/lib/expensesLocal";
import { listCustomers } from "../../clientes/lib/customers";
import { useSucursal } from "../../../app/context/SucursalContext";
import { canUseFeature } from "../../../shared/lib/planFeatures";
import { calculateExpectedCashDrawer, isCashPaymentMethod, sumCashExpenses } from "../../../shared/lib/cycleCash";
import { ECF_DELAY_HINT_TEXT, getEcfStatusDisplay, isEcfDocumentDelayed } from "../lib/ecfStatusDisplay";
import { writeCyclePrinted } from "../../cierre/lib/cierresWrites";
import { isCreditNoteInvoice, isSaleInvoice } from "../../../shared/lib/invoiceKind";
import { deleteSale, ECF_DELETE_BLOCKED_MESSAGE, isEcfInvoice } from "../lib/invoiceDeletion";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";
import { canDeleteInvoices as canDeleteInvoicesForRol, canEditInvoiceHeader, canViewBillingSummaries } from "../../../shared/lib/roleNav";
// useTheme removed
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../../../shared/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";
import { DatePicker } from "../../../shared/ui/date-picker";

type InvoiceStatus = "pagada" | "pendiente" | "cancelada" | "nota_credito";
type BillingView = "facturas" | "ciclos" | "finanzas";

interface InvoiceItem {
  plato_id: number;
  nombre: string;
  categoria?: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
}

interface Invoice {
  id: string;
  tenant_id?: string;
  numero_factura: number;
  mesa_numero: number | null;
  metodo_pago: string;
  estado: InvoiceStatus;
  subtotal: number;
  itbis: number;
  propina: number;
  total: number;
  monto_recibido?: number | null;
  cambio_devuelto?: number | null;
  items: InvoiceItem[];
  created_at: string;
  pagada_at: string | null;
  notas?: string | null;
  ncf?: string | null;
  ncf_tipo?: string | null;
  credit_note_of?: string | null;
  ref_ncf?: string | null;
  ref_fecha_emision?: string | null;
  ref_codigo_modificacion?: number | null;
  ref_razon_modificacion?: string | null;
  cliente_nombre?: string | null;
  cliente_rnc?: string | null;
  fiscal_mode?: string | null;
}

interface CierreOperativoRow {
  id: string;
  business_day: string;
  cycle_number: number;
  opened_at: string;
  closed_at: string | null;
  printed_at: string | null;
  created_at: string;
  efectivo_inicial?: number | null;
}

interface ExpenseCategory {
  id: string;
  nombre: string;
  color?: string | null;
}

interface Expense {
  id: string;
  tenant_id?: string;
  category_id: string | null;
  cycle_id: string | null;
  descripcion: string;
  proveedor: string | null;
  monto: number;
  metodo_pago: string | null;
  fecha_gasto: string;
  notas: string | null;
}

interface CycleMethodSummary {
  method: string;
  label: string;
  count: number;
  total: number;
}

interface CycleSummary {
  cycle: CierreOperativoRow;
  invoices: Invoice[];
  paidInvoices: Invoice[];
  pendingInvoices: Invoice[];
  cancelledInvoices: Invoice[];
  expenses: Expense[];
  cxcPayments: any[];
  totalSold: number;
  totalCxc: number;
  totalCollected: number;
  totalExpenses: number;
  cashSales: number;
  cashCxc: number;
  cashExpenses: number;
  initialCash: number;
  expectedCashDrawer: number;
  netTotal: number;
  subtotalSold: number;
  taxSold: number;
  propinaSold: number;
  avgTicket: number;
  firstSaleAt: string | null;
  lastSaleAt: string | null;
  methodBreakdown: CycleMethodSummary[];
  categoryBreakdown: { category: string; count: number; total: number }[];
  expenseCategoryBreakdown: { category: string; count: number; total: number; color?: string | null }[];
}

const RD = (n: number) =>
  "RD$ " + n.toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function itemCount(inv: Invoice): number {
  const items = inv.items;
  return Array.isArray(items) ? items.length : 0;
}

async function hydrateInvoiceItemCategories(tenantId: string, rawInvoices: Invoice[]): Promise<Invoice[]> {
  const plateIds = [
    ...new Set(
      rawInvoices.flatMap((invoice) =>
        Array.isArray(invoice.items)
          ? invoice.items
              .map((item) => Number(item.plato_id))
              .filter((id) => Number.isSafeInteger(id) && id > 0)
          : []
      )
    ),
  ];

  const categoriaPorPlato = new Map<number, string>();

  if (plateIds.length > 0) {
    let platesData: Array<{ id: number; categoria?: string | null }> = [];
    const useLocal = await shouldReadLocalFirst(tenantId, ["platos"]);
    if (useLocal) {
      try {
        const allLocal = await readLocalMirror<{ id: number; categoria?: string | null }>(tenantId, "platos");
        platesData = allLocal.filter(p => plateIds.includes(p.id));
      } catch {
        platesData = [];
      }
    } else {
      const CHUNK_SIZE = 50;
      for (let i = 0; i < plateIds.length; i += CHUNK_SIZE) {
        const chunk = plateIds.slice(i, i + CHUNK_SIZE);
        try {
          const { data, error } = await supabase
            .from("platos")
            .select("id, categoria")
            .eq("tenant_id", tenantId)
            .in("id", chunk);
          if (!error && Array.isArray(data)) {
            platesData.push(...(data as Array<{ id: number; categoria?: string | null }>));
          }
        } catch (e) {
          console.warn("[Billing] Error fetching plate category chunk:", e);
        }
      }
    }

    for (const plate of platesData) {
      categoriaPorPlato.set(plate.id, plate.categoria?.trim() || "General");
    }
  }

  return rawInvoices.map((invoice) => ({
    ...invoice,
    items: Array.isArray(invoice.items)
      ? invoice.items.map((item) => ({
          ...item,
          categoria:
            item.categoria?.trim() ||
            categoriaPorPlato.get(Number(item.plato_id)) ||
            "General",
        }))
      : [],
  }));
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "Pendiente";
  return new Date(iso).toLocaleString("es-DO", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function getCycleStartIso(cycle: Pick<CierreOperativoRow, "opened_at" | "created_at">): string {
  return new Date(cycle.created_at).getTime() < new Date(cycle.opened_at).getTime()
    ? cycle.created_at
    : cycle.opened_at;
}

function getInvoiceCycleIso(invoice: Pick<Invoice, "estado" | "created_at" | "pagada_at">): string {
  return invoice.estado === "pagada" && invoice.pagada_at ? invoice.pagada_at : invoice.created_at;
}

function getMethodDisplay(method: string): { label: string; pillClass: string } {
  const label = formatPaymentMethodLabel(method);
  switch (method.trim().toLowerCase()) {
    case "efectivo":
      return { label, pillClass: "bg-green-500/10 text-green-500" };
    case "tarjeta":
      return { label, pillClass: "bg-blue-500/10 text-blue-400" };
    case "digital":
      return { label, pillClass: "bg-orange-500/10 text-orange-400" };
    case "transferencia":
      return { label, pillClass: "bg-purple-500/10 text-purple-400" };
    case "fiado":
    case "credito":
    case "crédito":
      return { label, pillClass: "bg-amber-500/10 text-amber-400" };
    default:
      return { label: label || method, pillClass: "bg-muted text-muted-foreground" };
  }
}

function isWithinRange(iso: string, from: string, to: string): boolean {
  const value = new Date(iso).getTime();
  const fromMs = new Date(from + "T00:00:00").getTime();
  const toMs = new Date(to + "T23:59:59").getTime();
  return value >= fromMs && value <= toMs;
}

function businessDayInFilter(businessDay: string, from: string, to: string): boolean {
  if (from && businessDay < from) return false;
  if (to && businessDay > to) return false;
  return true;
}

function ymdToLongLabel(ymd: string): string {
  const normalized = ymd.includes("T") ? ymd.slice(0, 10) : ymd;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized);
  if (!match) return ymd;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat("es-DO", { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(date);
}

const LIVE_TABLES = ["facturas", "gastos", "cierres_operativos"] as const;

export function Billing() {
  const { tenantId, loading: authLoading, rol, salesAccessGranted, plan } = useAuth();
  const { activeSucursalId } = useSucursal();
  // theme was declared but never read
  const [view, setView] = useState<BillingView>("facturas");
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [ecfDocuments, setEcfDocuments] = useState<Map<string, any>>(new Map());
  const [cycles, setCycles] = useState<CierreOperativoRow[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [expenseCategories, setExpenseCategories] = useState<ExpenseCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);
  const [methodFilter, setMethodFilter] = useState<string>("todos");
  const [invoiceModal, setInvoiceModal] = useState<Invoice | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [editInvoice, setEditInvoice] = useState<Invoice | null>(null);
  const [invoiceToDelete, setInvoiceToDelete] = useState<Invoice | null>(null);
  // deletingInvoiceId removed
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  // Free-text invoice search: global lookup that ignores Desde/Hasta and Método.
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [onlyWithNcf, setOnlyWithNcf] = useState(false);
  const [searchRows, setSearchRows] = useState<Invoice[]>([]);
  const [searchCapped, setSearchCapped] = useState(false);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [searchNonce, setSearchNonce] = useState(0);
  const searchRequestId = useRef(0);
  const [expandedCycleId, setExpandedCycleId] = useState<string | null>(null);

  // Cuentas por Cobrar & Pagar Pro States
  const [cuentasCobrar, setCuentasCobrar] = useState<any[]>([]);
  const [cxcPagos, setCxcPagos] = useState<any[]>([]);
  const [cuentasPagar, setCuentasPagar] = useState<any[]>([]);
  const [cxpPagos, setCxpPagos] = useState<any[]>([]);
  const [customers, setCustomers] = useState<any[]>([]);
  const [proveedores, setProveedores] = useState<any[]>([]);

  // A `live` load brings new sales in without the spinner and without moving the page, the
  // filters or the search, so the screen does not reset while in use.
  const billingRequest = useRef(0);
  const billingBusy = useRef(false);
  const loadBillingData = useCallback(async ({ live = false } = {}) => {
    if (live && billingBusy.current) return;
    const request = live ? billingRequest.current : ++billingRequest.current;
    if (!tenantId) {
      setInvoices([]);
      setCycles([]);
      setExpenses([]);
      setExpenseCategories([]);
      setCuentasCobrar([]);
      setCxcPagos([]);
      setCuentasPagar([]);
      setCxpPagos([]);
      setCustomers([]);
      setProveedores([]);
      billingBusy.current = false;
      setLoading(false);
      return;
    }

    if (!live) {
      billingBusy.current = true;
      setLoading(true);
    }

    // Revalidación asíncrona en segundo plano sin bloquear analítica
    void ensureAuthSessionFresh();

    const [
      useLocalInvoices,
      useLocalCycles,
      useLocalExpenses,
      useLocalExpenseCategories,
      useLocalCxc,
      useLocalCxp,
      useLocalCustomers,
      useLocalProveedores,
      useLocalEcf
    ] = await Promise.all([
      shouldReadLocalFirst(tenantId, ["facturas"]),
      shouldReadLocalFirst(tenantId, ["cierres_operativos"]),
      shouldReadLocalFirst(tenantId, ["gastos"]),
      shouldReadLocalFirst(tenantId, ["gasto_categorias"]),
      shouldReadLocalFirst(tenantId, ["cuentas_cobrar", "cxc_pagos"]),
      shouldReadLocalFirst(tenantId, ["cuentas_pagar", "cxp_pagos"]),
      shouldReadLocalFirst(tenantId, ["customers"]),
      shouldReadLocalFirst(tenantId, ["proveedores"]),
      shouldReadLocalFirst(tenantId, ["ecf_documents"]),
    ]);

    // Without a Desde/Hasta range only the most recent cycles are loaded, and
    // invoices back to the start of the oldest of them (so cycle totals are
    // exact) — never the tenant's full history.
    const hasDateRange = Boolean(dateFrom || dateTo);
    const cycleColumns = "id, business_day, cycle_number, opened_at, closed_at, printed_at, created_at, efectivo_inicial";
    const cyclesRes: { data: CierreOperativoRow[] | null; error: unknown } = useLocalCycles
      ? { data: (await readLocalCierres(tenantId, { sucursalId: activeSucursalId || undefined })) as unknown as CierreOperativoRow[], error: null }
      : await (() => {
          let query = supabase.from("cierres_operativos").select(cycleColumns).eq("tenant_id", tenantId);
          if (activeSucursalId) query = query.or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`);
          query = query.order("opened_at", { ascending: false });
          return hasDateRange ? query : query.limit(RECENT_CYCLES_LIMIT);
        })();
    const loadedCycles = hasDateRange ? cyclesRes.data ?? [] : pickRecentCycles(cyclesRes.data ?? []);
    const invoiceRange = hasDateRange
      ? localDayBoundsToIso(dateFrom, dateTo)
      : { fromIso: invoiceLoadStartIso(loadedCycles), toIso: undefined };
    const inInvoiceRange = (inv: Invoice) => {
      const at = new Date(inv.created_at).getTime();
      if (invoiceRange.fromIso && at < new Date(invoiceRange.fromIso).getTime()) return false;
      if (invoiceRange.toIso && at > new Date(invoiceRange.toIso).getTime()) return false;
      return true;
    };

    const [
      invoicesRes,
      expensesRes,
      expenseCategoriesRes,
      cxcRes,
      cxcPagosRes,
      cxpRes,
      cxpPagosRes,
      customersRes,
      proveedoresRes,
      ecfRes
    ] = await Promise.all([
      useLocalInvoices
        ? { data: ((await readLocalInvoices(tenantId, { sucursalId: activeSucursalId || undefined })) as unknown as Invoice[]).filter(inInvoiceRange), error: null }
        : fetchCloudInvoicesInRange<Invoice>(supabase, tenantId, { sucursalId: activeSucursalId || undefined, ...invoiceRange }),
      useLocalExpenses
        ? { data: await readLocalExpenses(tenantId, { sucursalId: activeSucursalId || undefined, limit: 1000 }), error: null }
        : activeSucursalId
          ? supabase.from("gastos").select("*").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`).order("fecha_gasto", { ascending: false })
          : supabase.from("gastos").select("*").eq("tenant_id", tenantId).order("fecha_gasto", { ascending: false }),
      useLocalExpenseCategories
        ? { data: await readLocalExpenseCategories(tenantId, { sucursalId: activeSucursalId || undefined }), error: null }
        : activeSucursalId
          ? supabase.from("gasto_categorias").select("id, nombre, color").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`)
          : supabase.from("gasto_categorias").select("id, nombre, color").eq("tenant_id", tenantId),
      useLocalCxc
        ? { data: await readLocalCuentasCobrar(tenantId, { sucursalId: activeSucursalId || undefined }), error: null }
        : activeSucursalId
          ? supabase.from("cuentas_cobrar").select("*").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`)
          : supabase.from("cuentas_cobrar").select("*").eq("tenant_id", tenantId),
      useLocalCxc
        ? { data: await readLocalCxcPagos(tenantId, { sucursalId: activeSucursalId || undefined }), error: null }
        : activeSucursalId
          ? supabase.from("cxc_pagos").select("*").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`)
          : supabase.from("cxc_pagos").select("*").eq("tenant_id", tenantId),
      useLocalCxp
        ? { data: await readLocalCuentasPagar(tenantId, { sucursalId: activeSucursalId || undefined }), error: null }
        : activeSucursalId
          ? supabase.from("cuentas_pagar").select("*").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`)
          : supabase.from("cuentas_pagar").select("*").eq("tenant_id", tenantId),
      useLocalCxp
        ? { data: await readLocalCxpPagos(tenantId, { sucursalId: activeSucursalId || undefined }), error: null }
        : activeSucursalId
          ? supabase.from("cxp_pagos").select("*").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`)
          : supabase.from("cxp_pagos").select("*").eq("tenant_id", tenantId),
      useLocalCustomers
        ? { data: await listCustomers(tenantId), error: null }
        : supabase.from("customers").select("id, name").eq("tenant_id", tenantId),
      useLocalProveedores
        ? { data: await readLocalMirror<any>(tenantId, "proveedores"), error: null }
        : supabase.from("proveedores").select("id, nombre").eq("tenant_id", tenantId),
      useLocalEcf
        ? { data: await readLocalMirror<any>(tenantId, "ecf_documents"), error: null }
        : supabase.from("ecf_documents").select("*").eq("tenant_id", tenantId),
    ]);

    const hydratedInvoices =
      !invoicesRes.error && invoicesRes.data
        ? await hydrateInvoiceItemCategories(tenantId, invoicesRes.data as Invoice[])
        : null;

    // Somebody changed the filters meanwhile: that newer load decides what is shown.
    if (request !== billingRequest.current) return;
    if (live) {
      const failed = [cyclesRes, invoicesRes, expensesRes, expenseCategoriesRes, cxcRes, cxcPagosRes, cxpRes, cxpPagosRes, customersRes, proveedoresRes, ecfRes].some((res) => res.error);
      if (failed) return;
    }

    if (hydratedInvoices) {
      setInvoices(hydratedInvoices);
    } else {
      setInvoices([]);
    }

    if (!ecfRes.error && ecfRes.data) {
      const ecfMap = new Map<string, any>();
      for (const doc of ecfRes.data as any[]) {
        ecfMap.set(doc.factura_id, doc);
      }
      setEcfDocuments(ecfMap);
    } else {
      setEcfDocuments(new Map());
    }

    setCycles(cyclesRes.error ? [] : loadedCycles);

    if (!expensesRes.error && expensesRes.data) {
      setExpenses(expensesRes.data as Expense[]);
    } else {
      setExpenses([]);
    }

    if (!expenseCategoriesRes.error && expenseCategoriesRes.data) {
      setExpenseCategories(expenseCategoriesRes.data as ExpenseCategory[]);
    } else {
      setExpenseCategories([]);
    }

    setCuentasCobrar(cxcRes.data || []);
    setCxcPagos(cxcPagosRes.data || []);
    setCuentasPagar(cxpRes.data || []);
    setCxpPagos(cxpPagosRes.data || []);
    setCustomers(customersRes.data || []);
    setProveedores(proveedoresRes.data || []);

    if (live) return;
    setCurrentPage(1);
    setSearchNonce((n) => n + 1); // re-run an active search after edits/deletes/refresh
    billingBusy.current = false;
    setLoading(false);
  }, [tenantId, activeSucursalId, dateFrom, dateTo]);

  useEffect(() => {
    if (authLoading) return;
    void loadBillingData();
  }, [authLoading, loadBillingData]);

  useLiveTables(tenantId, LIVE_TABLES, () => void loadBillingData({ live: true }).catch(() => undefined), {
    enabled: !authLoading,
    waitMs: 1000,
    onlineOnly: true,
  });

  useEffect(() => {
    setCurrentPage(1);
  }, [methodFilter, dateFrom, dateTo, view, searchQuery, onlyWithNcf]);

  // Debounce the search box (300ms).
  useEffect(() => {
    const handle = setTimeout(() => setSearchQuery(normalizeInvoiceQuery(searchInput)), 300);
    return () => clearTimeout(handle);
  }, [searchInput]);

  const searchActive = view === "facturas" && searchQuery !== "";

  useEffect(() => {
    const requestId = ++searchRequestId.current;
    if (!tenantId || !searchActive) {
      setSearchRows([]);
      setSearchCapped(false);
      setSearchLoading(false);
      setSearchError(false);
      return;
    }
    setSearchLoading(true);
    setSearchError(false);
    void (async () => {
      try {
        const res = await searchInvoicesGlobal(tenantId, searchQuery, {
          sucursalId: activeSucursalId || undefined,
          onlyWithNcf,
        });
        const hydrated = await hydrateInvoiceItemCategories(tenantId, res.rows as unknown as Invoice[]);
        if (requestId !== searchRequestId.current) return;
        setSearchRows(hydrated);
        setSearchCapped(res.capped);
      } catch (error) {
        if (requestId !== searchRequestId.current) return;
        console.warn("[Billing] Invoice search failed:", error);
        setSearchRows([]);
        setSearchCapped(false);
        setSearchError(true);
      } finally {
        if (requestId === searchRequestId.current) setSearchLoading(false);
      }
    })();
  }, [tenantId, activeSucursalId, searchActive, searchQuery, onlyWithNcf, searchNonce]);

  const filteredInvoices = useMemo(() => {
    // An active search is a global lookup: it replaces the date/method-filtered list.
    if (searchActive) return searchRows;
    let filtered = filterOnlyWithNcf(invoices, onlyWithNcf);
    if (methodFilter !== "todos") {
      filtered = filtered.filter((inv) => inv.metodo_pago === methodFilter);
    }
    if (!dateFrom && !dateTo) {
      // Older loaded invoices only feed the cycle totals; the list shows 24h.
      const since = Date.now() - INVOICE_LIST_WINDOW_MS;
      filtered = filtered.filter((inv) => new Date(inv.created_at).getTime() >= since);
    }
    if (dateFrom) {
      filtered = filtered.filter((inv) => new Date(inv.created_at).getTime() >= new Date(dateFrom + "T00:00:00").getTime());
    }
    if (dateTo) {
      filtered = filtered.filter((inv) => new Date(inv.created_at).getTime() <= new Date(dateTo + "T23:59:59").getTime());
    }
    return filtered;
  }, [invoices, methodFilter, dateFrom, dateTo, searchActive, searchRows, onlyWithNcf]);

  const finanzasData = useMemo(() => {
    const cxcActivas = cuentasCobrar.filter((c) => c.estado !== "pagada");
    const totalDeudaClientes = cxcActivas.reduce((sum, c) => sum + (Number(c.monto_total) - Number(c.monto_pagado)), 0);

    const cxpActivas = cuentasPagar.filter((c) => c.estado !== "pagada");
    const totalDeudaProveedores = cxpActivas.reduce((sum, c) => sum + (Number(c.monto_total) - Number(c.monto_pagado)), 0);

    let cobrosFiltrados = cxcPagos;
    if (dateFrom) {
      cobrosFiltrados = cobrosFiltrados.filter((p) => new Date(p.fecha_pago).getTime() >= new Date(dateFrom + "T00:00:00").getTime());
    }
    if (dateTo) {
      cobrosFiltrados = cobrosFiltrados.filter((p) => new Date(p.fecha_pago).getTime() <= new Date(dateTo + "T23:59:59").getTime());
    }
    const totalCobros = cobrosFiltrados.reduce((sum, p) => sum + Number(p.monto), 0);

    let abonosFiltrados = cxpPagos;
    if (dateFrom) {
      abonosFiltrados = abonosFiltrados.filter((p) => new Date(p.fecha_pago).getTime() >= new Date(dateFrom + "T00:00:00").getTime());
    }
    if (dateTo) {
      abonosFiltrados = abonosFiltrados.filter((p) => new Date(p.fecha_pago).getTime() <= new Date(dateTo + "T23:59:59").getTime());
    }
    const totalAbonos = abonosFiltrados.reduce((sum, p) => sum + Number(p.monto), 0);

    const customerMap = new Map<string, { id: string; name: string; deuda: number }>();
    cxcActivas.forEach((c) => {
      const cust = customers.find((cust) => cust.id === c.customer_id);
      const name = cust ? cust.name : `Cliente #${c.customer_id.substring(0, 5)}`;
      const saldo = Number(c.monto_total) - Number(c.monto_pagado);
      if (saldo > 0) {
        const exist = customerMap.get(c.customer_id) ?? { id: c.customer_id, name, deuda: 0 };
        exist.deuda += saldo;
        customerMap.set(c.customer_id, exist);
      }
    });
    const topDebtors = [...customerMap.values()]
      .sort((a, b) => b.deuda - a.deuda)
      .slice(0, 5);

    const providerMap = new Map<string, { id: string; name: string; deuda: number }>();
    cxpActivas.forEach((c) => {
      const prov = proveedores.find((p) => p.id === c.proveedor_id);
      const name = prov ? prov.nombre : `Proveedor #${c.proveedor_id.substring(0, 5)}`;
      const saldo = Number(c.monto_total) - Number(c.monto_pagado);
      if (saldo > 0) {
        const exist = providerMap.get(c.proveedor_id) ?? { id: c.proveedor_id, name, deuda: 0 };
        exist.deuda += saldo;
        providerMap.set(c.proveedor_id, exist);
      }
    });
    const topCreditors = [...providerMap.values()]
      .sort((a, b) => b.deuda - a.deuda)
      .slice(0, 5);

    const txCobros = cobrosFiltrados.map((p) => {
      const cc = cuentasCobrar.find((c) => c.id === p.cuenta_cobrar_id);
      const cust = cc ? customers.find((cust) => cust.id === cc.customer_id) : null;
      const desc = cust ? `Cobro CxC - ${cust.name}` : "Cobro CxC";
      return {
        id: p.id,
        tipo: "ingreso" as const,
        monto: Number(p.monto),
        fecha: p.fecha_pago,
        metodo: p.metodo_pago,
        descripcion: desc,
        referencia: cc?.factura_id ? `Factura #${cc.factura_id.substring(0, 5)}` : "S/F"
      };
    });

    const txAbonos = abonosFiltrados.map((p) => {
      const cp = cuentasPagar.find((c) => c.id === p.cuenta_pagar_id);
      const prov = cp ? proveedores.find((pr) => pr.id === cp.proveedor_id) : null;
      const desc = prov ? `Abono CxP - ${prov.nombre}` : "Abono CxP";
      return {
        id: p.id,
        tipo: "egreso" as const,
        monto: Number(p.monto),
        fecha: p.fecha_pago,
        metodo: p.metodo_pago,
        descripcion: desc,
        referencia: cp?.compra_id ? `Compra #${cp.compra_id.substring(0, 5)}` : "S/C"
      };
    });

    const transacciones = [...txCobros, ...txAbonos]
      .sort((a, b) => new Date(b.fecha).getTime() - new Date(a.fecha).getTime());

    return {
      totalDeudaClientes,
      totalDeudaProveedores,
      totalCobros,
      totalAbonos,
      topDebtors,
      topCreditors,
      transacciones
    };
  }, [cuentasCobrar, cxcPagos, cuentasPagar, cxpPagos, customers, proveedores, dateFrom, dateTo]);

  const filteredTransacciones = useMemo(() => {
    let txs = finanzasData.transacciones;
    if (methodFilter !== "todos") {
      txs = txs.filter((t) => t.metodo === methodFilter);
    }
    return txs;
  }, [finanzasData.transacciones, methodFilter]);


  const cycleSummaries = useMemo<CycleSummary[]>(() => {
    const expenseCategoryById = new Map(expenseCategories.map((cat) => [cat.id, cat]));

    return cycles.map((cycle) => {
      const cycleStartIso = getCycleStartIso(cycle);
      const cycleEndIso = cycle.closed_at;
      const cycleInvoices = invoices
        .filter((inv) => {
          const invoiceCycleAt = new Date(getInvoiceCycleIso(inv)).getTime();
          if (invoiceCycleAt < new Date(cycleStartIso).getTime()) return false;
          if (cycleEndIso && invoiceCycleAt > new Date(cycleEndIso).getTime()) return false;
          return true;
        })
        .sort((a, b) => new Date(getInvoiceCycleIso(a)).getTime() - new Date(getInvoiceCycleIso(b)).getTime());
      const cycleExpenses = expenses
        .filter((expense) => expense.cycle_id === cycle.id)
        .sort((a, b) => new Date(a.fecha_gasto).getTime() - new Date(b.fecha_gasto).getTime());
      const cycleCxcPayments = cxcPagos
        .filter((payment) => payment.cycle_id === cycle.id)
        .sort((a, b) => new Date(a.fecha_pago || a.created_at || 0).getTime() - new Date(b.fecha_pago || b.created_at || 0).getTime());

      const paidInvoices = cycleInvoices.filter((inv) => inv.estado === "pagada");
      const pendingInvoices = cycleInvoices.filter((inv) => inv.estado === "pendiente");
      const cancelledInvoices = cycleInvoices.filter((inv) => inv.estado === "cancelada");
      const totalSold = paidInvoices.reduce((sum, inv) => sum + inv.total, 0);
      const totalCxc = cycleCxcPayments.reduce((sum, payment) => sum + Number(payment.monto), 0);
      const totalCollected = totalSold + totalCxc;
      const totalExpenses = cycleExpenses.reduce((sum, expense) => sum + Number(expense.monto), 0);
      const cashSales = paidInvoices
        .filter((inv) => isCashPaymentMethod(inv.metodo_pago))
        .reduce((sum, inv) => sum + Number(inv.total), 0);
      const cashCxc = cycleCxcPayments
        .filter((payment) => isCashPaymentMethod(payment.metodo_pago))
        .reduce((sum, payment) => sum + Number(payment.monto), 0);
      const cashExpenses = sumCashExpenses(cycleExpenses);
      const initialCash = Number(cycle.efectivo_inicial ?? 0);
      const expectedCashDrawer = calculateExpectedCashDrawer({
        efectivoInicial: initialCash,
        efectivoVentas: cashSales,
        efectivoCxc: cashCxc,
        efectivoGastos: cashExpenses,
      });
      const subtotalSold = paidInvoices.reduce((sum, inv) => sum + inv.subtotal, 0);
      const taxSold = paidInvoices.reduce((sum, inv) => sum + inv.itbis, 0);
      const propinaSold = paidInvoices.reduce((sum, inv) => sum + Number(inv.propina ?? 0), 0);
      const avgTicket = paidInvoices.length > 0 ? totalSold / paidInvoices.length : 0;

      const methodMap = new Map<string, CycleMethodSummary>();
      const categoryMap = new Map<string, { count: number; total: number }>();
      const expenseCategoryMap = new Map<string, { category: string; count: number; total: number; color?: string | null }>();
      
      for (const inv of paidInvoices) {
        const display = getMethodDisplay(inv.metodo_pago);
        const current = methodMap.get(inv.metodo_pago) ?? {
          method: inv.metodo_pago,
          label: display.label,
          count: 0,
          total: 0,
        };
        current.count += 1;
        current.total += inv.total;
        methodMap.set(inv.metodo_pago, current);

        if (Array.isArray(inv.items)) {
          for (const item of inv.items) {
            const cat = item.categoria || "General";
            const currentCat = categoryMap.get(cat) ?? { count: 0, total: 0 };
            currentCat.count += item.cantidad;
            currentCat.total += Number(item.subtotal || (item.cantidad * item.precio_unitario));
            categoryMap.set(cat, currentCat);
          }
        }
      }

      for (const payment of cycleCxcPayments) {
        const method = payment.metodo_pago || "otro";
        const display = getMethodDisplay(method);
        const current = methodMap.get(method) ?? {
          method,
          label: display.label,
          count: 0,
          total: 0,
        };
        current.count += 1;
        current.total += Number(payment.monto);
        methodMap.set(method, current);
      }

      for (const expense of cycleExpenses) {
        const cat = expense.category_id ? expenseCategoryById.get(expense.category_id) : null;
        const label = cat?.nombre || "Sin categoría";
        const current = expenseCategoryMap.get(label) ?? { category: label, count: 0, total: 0, color: cat?.color };
        current.count += 1;
        current.total += Number(expense.monto);
        expenseCategoryMap.set(label, current);
      }

      return {
        cycle,
        invoices: cycleInvoices,
        paidInvoices,
        pendingInvoices,
        cancelledInvoices,
        expenses: cycleExpenses,
        cxcPayments: cycleCxcPayments,
        totalSold,
        totalCxc,
        totalCollected,
        totalExpenses,
        cashSales,
        cashCxc,
        cashExpenses,
        initialCash,
        expectedCashDrawer,
        netTotal: totalCollected - totalExpenses,
        subtotalSold,
        taxSold,
        propinaSold,
        avgTicket,
        firstSaleAt: cycleInvoices[0]?.created_at ?? null,
        lastSaleAt: cycleInvoices[cycleInvoices.length - 1]?.created_at ?? null,
        methodBreakdown: [...methodMap.values()].sort((a, b) => b.total - a.total),
        categoryBreakdown: [...categoryMap.entries()].map(([category, data]) => ({ category, ...data })).sort((a, b) => b.total - a.total),
        expenseCategoryBreakdown: [...expenseCategoryMap.values()].sort((a, b) => b.total - a.total),
      };
    });
  }, [cycles, invoices, expenses, expenseCategories, cxcPagos]);

  const filteredCycleSummaries = useMemo(() => {
    return cycleSummaries.filter(({ cycle, invoices: cycleInvoices }) => {
      if (dateFrom || dateTo) {
        if (businessDayInFilter(cycle.business_day, dateFrom, dateTo)) {
          return true;
        }

        return cycleInvoices.some((inv) =>
          isWithinRange(
            inv.created_at,
            dateFrom || "1900-01-01",
            dateTo || "2999-12-31"
          )
        );
      }

      return true;
    });
  }, [cycleSummaries, dateFrom, dateTo]);

  const { totalRevenue, recentCount } = useMemo(() => {
    const last24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const recentInvoices = invoices.filter(
      (inv) => isSaleInvoice(inv) && new Date(inv.created_at) > last24h
    );
    return {
      totalRevenue: recentInvoices.reduce((sum, inv) => sum + Number(inv.total || 0), 0),
      recentCount: recentInvoices.length,
    };
  }, [invoices]);

  const cycleKpis = useMemo(() => {
    const now = new Date();
    const last24h = now.getTime() - 24 * 60 * 60 * 1000;
    const latestCycle = cycleSummaries.find((c) => !c.cycle.closed_at) ?? cycleSummaries[0] ?? null;

    const paidInvoices = invoices.filter((inv) => inv.estado === "pagada");
    const salesLast24h = paidInvoices
      .filter((inv) => new Date(inv.created_at).getTime() >= last24h)
      .reduce((sum, inv) => sum + inv.total, 0);
    const expensesLast24h = expenses
      .filter((expense) => new Date(expense.fecha_gasto).getTime() >= last24h)
      .reduce((sum, expense) => sum + Number(expense.monto), 0);
    // Week/month totals would be partial (only recent invoices are loaded), so
    // the KPIs summarize the loaded cycles, whose invoices are complete.
    const loadedCyclesSales = cycleSummaries.reduce((sum, c) => sum + c.totalSold, 0);
    const avgCycleSales = cycleSummaries.length > 0 ? loadedCyclesSales / cycleSummaries.length : 0;

    return {
      latestCycleSales: latestCycle?.totalSold ?? 0,
      latestCycleLabel: latestCycle
        ? `Ciclo #${latestCycle.cycle.cycle_number}`
        : "Sin ciclos",
      netLast24h: salesLast24h - expensesLast24h,
      loadedCyclesSales,
      avgCycleSales,
      loadedCyclesCount: cycleSummaries.length,
    };
  }, [cycleSummaries, invoices, expenses]);

  const canDeleteInvoices = canDeleteInvoicesForRol(rol);
  const canEditInvoices = canEditInvoiceHeader(rol, salesAccessGranted);
  const showSummaries = canViewBillingSummaries(rol);

  const emptyInvoicesMessage = searchActive
    ? searchLoading
      ? "Buscando facturas..."
      : searchError
        ? "No se pudo completar la búsqueda."
        : `No se encontraron facturas para "${searchQuery}"`
    : "No se encontraron facturas.";

  const itemsPerPage = 10;
  const totalPages = useMemo(() => {
    if (view === "facturas") {
      return Math.ceil(filteredInvoices.length / itemsPerPage);
    } else if (view === "finanzas") {
      return Math.ceil(filteredTransacciones.length / itemsPerPage);
    }
    return 1;
  }, [view, filteredInvoices.length, filteredTransacciones.length]);

  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = startIndex + itemsPerPage;
  const pageData = useMemo(
    () => (view === "facturas" ? filteredInvoices.slice(startIndex, endIndex) : []),
    [view, filteredInvoices, startIndex, endIndex]
  );

  const transaccionesPageData = useMemo(
    () => (view === "finanzas" ? filteredTransacciones.slice(startIndex, endIndex) : []),
    [view, filteredTransacciones, startIndex, endIndex]
  );

  const kpiCards = useMemo(() => {
    if (view === "finanzas") {
      return [
        {
          label: "Deuda Clientes",
          value: finanzasData.totalDeudaClientes,
          isMoney: true,
          sub: "Cartera total activa",
          color: "text-amber-600 dark:text-amber-400",
          icon: <Activity size={18} className="text-amber-600 dark:text-amber-400" />,
          bgColor: "bg-amber-500/10 dark:bg-amber-500/20"
        },
        {
          label: "Deuda Proveedores",
          value: finanzasData.totalDeudaProveedores,
          isMoney: true,
          sub: "Cuentas por pagar",
          color: "text-rose-600 dark:text-rose-400",
          icon: <TrendingUp size={18} className="text-rose-600 dark:text-rose-400" />,
          bgColor: "bg-rose-500/10 dark:bg-rose-500/20"
        },
        {
          label: "Cobros",
          value: finanzasData.totalCobros,
          isMoney: true,
          sub: "Cobros en período",
          color: "text-green-600 dark:text-green-400",
          icon: <DollarSign size={18} className="text-green-600 dark:text-green-400" />,
          bgColor: "bg-green-500/10 dark:bg-green-500/20"
        },
        {
          label: "Abonos",
          value: finanzasData.totalAbonos,
          isMoney: true,
          sub: "Abonos en período",
          color: "text-blue-600 dark:text-blue-400",
          icon: <FileText size={18} className="text-blue-500" />,
          bgColor: "bg-blue-500/10 dark:bg-blue-500/20"
        }
      ];
    }
    if (view === "facturas") {
      return [
        {
          label: "Ventas Total",
          value: cycleKpis.latestCycleSales,
          isMoney: true,
          sub: cycleKpis.latestCycleLabel,
          color: "text-green-600 dark:text-green-400",
          icon: <DollarSign size={18} className="text-green-600 dark:text-green-400" />,
          bgColor: "bg-green-500/10 dark:bg-green-500/20"
        },
        {
          label: "Ingreso Total (24h)",
          value: totalRevenue,
          isMoney: true,
          sub: `${recentCount} facturas últimas 24h`,
          color: "text-foreground",
          icon: <Activity size={18} className="text-primary" />,
          bgColor: "bg-primary/10 dark:bg-primary/20"
        },
        {
          label: "Total Facturas",
          value: invoices.length,
          isMoney: false,
          sub: "En el sistema",
          color: "text-foreground",
          icon: <FileText size={18} className="text-blue-500" />,
          bgColor: "bg-blue-500/10 dark:bg-blue-500/20"
        }
      ];
    }
    return [
      {
        label: "Ventas Total",
        value: cycleKpis.latestCycleSales,
        isMoney: true,
        sub: cycleKpis.latestCycleLabel,
        color: "text-green-600 dark:text-green-400",
        icon: <DollarSign size={18} className="text-green-600 dark:text-green-400" />,
        bgColor: "bg-green-500/10 dark:bg-green-500/20"
      },
      {
        label: "Últimas 24 horas",
        value: cycleKpis.netLast24h,
        isMoney: true,
        sub: "Últimas 24 horas",
        color: "text-foreground",
        icon: <Activity size={18} className="text-primary" />,
        bgColor: "bg-primary/10 dark:bg-primary/20"
      },
      {
        label: `Últimos ${cycleKpis.loadedCyclesCount} ciclos`,
        value: cycleKpis.loadedCyclesSales,
        isMoney: true,
        sub: "Vendido en los ciclos cargados",
        color: "text-foreground",
        icon: <TrendingUp size={18} className="text-pink-600 dark:text-pink-400" />,
        bgColor: "bg-pink-500/10 dark:bg-pink-500/20"
      },
      {
        label: "Promedio por ciclo",
        value: cycleKpis.avgCycleSales,
        isMoney: true,
        sub: "Vendido promedio por ciclo",
        color: "text-foreground",
        icon: <FileText size={18} className="text-blue-500" />,
        bgColor: "bg-blue-500/10 dark:bg-blue-500/20"
      }
    ];
  }, [view, finanzasData, totalRevenue, recentCount, cycleKpis, invoices]);

  const filteredStats = useMemo(() => {
    const salesInvoices = filteredInvoices.filter(isSaleInvoice);
    const total = salesInvoices.reduce((sum, inv) => sum + Number(inv.total || 0), 0);
    const count = salesInvoices.length;
    
    const methodCounts: Record<string, number> = {};
    for (const inv of salesInvoices) {
      methodCounts[inv.metodo_pago] = (methodCounts[inv.metodo_pago] || 0) + Number(inv.total || 0);
    }
    
    let mainMethod = "Ninguno";
    let maxTotal = 0;
    for (const [m, totalVal] of Object.entries(methodCounts)) {
      if (totalVal > maxTotal) {
        maxTotal = totalVal;
        mainMethod = m;
      }
    }
    
    const mainMethodLabel = mainMethod !== "Ninguno" ? getMethodDisplay(mainMethod).label : "Ninguno";
    
    return { total, count, mainMethodLabel };
  }, [filteredInvoices]);

  const printInvoice = useCallback(
    async (inv: Invoice) => {
      if (!tenantId) return;
      if (inv.tenant_id != null && inv.tenant_id !== tenantId) return;

      const tid = inv.tenant_id ?? tenantId;
      await gateFiscalPrint({
        tenantId: tid,
        factura: inv as unknown as Record<string, unknown>,
        numeroFactura: inv.numero_factura,
        ecfDocument: (ecfDocuments.get(inv.id) as unknown as Record<string, unknown>) ?? null,
        isReprint: true,
      });
    },
    [tenantId, ecfDocuments]
  );

  const downloadInvoicePdf = useCallback(
    async (inv: Invoice) => {
      if (!tenantId || downloadingPdf) return;
      if (inv.tenant_id != null && inv.tenant_id !== tenantId) return;

      setDownloadingPdf(true);
      try {
        const ecfDoc = (ecfDocuments.get(inv.id) as unknown as Record<string, unknown>) ?? null;
        // Same rule as printing: a rejected e-CF has no fiscal validity and must not be exported.
        if (isRejectedEcf(ecfDoc)) {
          toast.error(getRejectionMessage(ecfDoc));
          return;
        }
        const receipt = await buildLocalInvoiceReceiptHtml({
          tenantId: inv.tenant_id ?? tenantId,
          factura: inv as unknown as Record<string, unknown>,
          numeroFactura: inv.numero_factura,
          ecfDocument: ecfDoc,
        });
        if (!receipt.ok) {
          toast.error(receipt.error);
          return;
        }
        const ncf = inv.ncf?.trim();
        const fileName = `Factura-${ncf || String(inv.numero_factura).padStart(6, "0")}.pdf`;
        const result = await exportReceiptHtmlToPdf(receipt.html, receipt.paperWidthMm, fileName);
        if (!result.ok) toast.error(result.error);
      } catch (err) {
        console.error("Error al generar PDF de factura:", err);
        toast.error("No se pudo generar el PDF de la factura.");
      } finally {
        setDownloadingPdf(false);
      }
    },
    [tenantId, downloadingPdf, ecfDocuments]
  );

  const printCycleReport = useCallback(
    async (entry: CycleSummary) => {
      if (!tenantId || !entry.cycle.closed_at) return;

      let tenant: any = null;
      let tenantError: any = null;
      try {
        if (!navigator.onLine) {
          const localTenants = await readLocalMirror<any>(tenantId, "tenants");
          tenant = localTenants.find(t => t.id === tenantId) ?? null;
        } else {
          const { data, error } = await supabase
            .from("tenants")
            .select("nombre_negocio, rnc, direccion, telefono, logo_url, logo_size_px, logo_offset_x, logo_offset_y")
            .eq("id", tenantId)
            .single();
          if (error) throw error;
          tenant = data;
        }
      } catch (err) {
        const localTenants = await readLocalMirror<any>(tenantId, "tenants").catch(() => []);
        tenant = localTenants.find((t) => t.id === tenantId) ?? null;
      }

      if (!tenant) {
        console.error("Error al cargar datos del negocio para imprimir cierre:", tenantError);
        return;
      }

      const paperWidthMm = getThermalPrintSettings().paperWidthMm;
      const html = buildCierreDiaReceiptHtml(
        tenant as any,
        {
          fechaOperacion: ymdToLongLabel(entry.cycle.business_day),
          cicloNumero: entry.cycle.cycle_number,
          generadoEn: formatDateTime(new Date().toISOString()),
          generadoAtIso: new Date().toISOString(),
          abiertoAtIso: getCycleStartIso(entry.cycle),
          cerradoAtIso: entry.cycle.closed_at,
          facturasPagadas: entry.paidInvoices.length + entry.pendingInvoices.length,
          facturasPendientes: entry.pendingInvoices.length,
          totalPagado: entry.totalCollected,
          subtotalPagado: entry.subtotalSold,
          itbisPagado: entry.taxSold,
          propinaPagado: entry.propinaSold,
          totalCredito: entry.pendingInvoices.reduce((sum, inv) => sum + Number(inv.total), 0),
          efectivoInicial: entry.initialCash,
          cajaEsperada: entry.expectedCashDrawer,
          gastosTotal: entry.totalExpenses,
          gastosCantidad: entry.expenses.length,
          netoOperativo: entry.netTotal,
          porMetodo: entry.methodBreakdown.map((method) => ({
            etiqueta: method.label,
            cantidad: method.count,
            total: method.total,
          })),
          ticketPromedioPagado: entry.avgTicket,
        },
        paperWidthMm
      );

      const res = await printThermalHtml(html, { printType: "sales" });
      if (res.ok) {
        // Single-engine cycle write: SQLite on desktop (which also pushes to
        // cloud), IndexedDB on web. A direct enqueueLocalWrite here wrote
        // printed_at to IndexedDB, but desktop excludes cierres from the
        // IndexedDB push, so the printed state never reached the cloud.
        await writeCyclePrinted({
          tenantId,
          cycleId: entry.cycle.id,
          printedAtIso: new Date().toISOString(),
        });
        await loadBillingData();
      } else if (res.error) {
        console.warn("Impresion cierre:", res.error);
      }
    },
    [tenantId, loadBillingData]
  );

  const deleteInvoiceAndTraces = useCallback(
    async (inv: Invoice) => {
      if (!tenantId) return;
      if (!canDeleteInvoices) return;
      if (inv.tenant_id != null && inv.tenant_id !== tenantId) return;
      if (isEcfInvoice(inv, ecfDocuments.has(inv.id))) {
        toast.error(ECF_DELETE_BLOCKED_MESSAGE);
        return;
      }

      try {
        await deleteSale(tenantId, inv.id);

        setInvoiceModal((open) => (open?.id === inv.id ? null : open));
        await loadBillingData();
      } catch (err: any) {
        console.error("Error al eliminar la factura:", err);
        toast.error(`No se pudo eliminar la factura. ${err.message}`);
        await loadBillingData();
      }
    },
    [tenantId, canDeleteInvoices, ecfDocuments, loadBillingData]
  );

  if (authLoading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <span className="font-['Space_Grotesk',sans-serif] text-muted-foreground text-[16px]">
          Cargando sesion...
        </span>
      </div>
    );
  }

  if (!tenantId) {
    return (
      <div className="flex-1 flex items-center justify-center p-6 text-center">
        <p className="font-['Inter',sans-serif] text-muted-foreground text-[14px] max-w-md">
          Tu usuario no esta vinculado a un negocio.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <span className="font-['Space_Grotesk',sans-serif] text-muted-foreground text-[16px]">
          Cargando datos...
        </span>
      </div>
    );
  }

  // Define grid columns once to avoid duplication and syntax issues
  const gridColsClass = "grid grid-cols-[90px_130px_1fr_130px_130px_110px]";
  return (
    <div className="flex-1 p-4 sm:p-6 lg:p-8 flex flex-col gap-6 w-full max-w-[1600px] mx-auto bg-background transition-colors duration-300">
      {/* Header Section */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-black/5 dark:border-white/5 pb-5">
        <h1 className="font-['Space_Grotesk',sans-serif] text-foreground text-[26px] sm:text-[34px] font-bold leading-none tracking-tight">
          {showSummaries ? "Facturas y ciclos" : "Facturas"}
        </h1>
        {showSummaries && (
        <div className="bg-muted p-1 rounded-xl border border-black/5 dark:border-white/5 flex items-center gap-1 w-full sm:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setView("facturas")}
            className={`flex-1 sm:flex-none rounded-lg px-5 py-2.5 font-['Inter',sans-serif] text-[13px] font-bold transition-all cursor-pointer ${
              view === "facturas" ? "bg-green-600 text-white shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Facturas
          </button>
          <button
            type="button"
            onClick={() => setView("ciclos")}
            className={`flex-1 sm:flex-none rounded-lg px-5 py-2.5 font-['Inter',sans-serif] text-[13px] font-bold transition-all cursor-pointer ${
              view === "ciclos" ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Ciclos
          </button>
          {canUseFeature(plan, "finance_reports") && (
            <button
              type="button"
              onClick={() => setView("finanzas")}
              className={`flex-1 sm:flex-none rounded-lg px-5 py-2.5 font-['Inter',sans-serif] text-[13px] font-bold transition-all cursor-pointer ${
                view === "finanzas" ? "bg-blue-600 text-white shadow-sm" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              Finanzas Pro
            </button>
          )}
        </div>
        )}
      </div>

      {/* KPI Cards Grid */}
      {showSummaries && (
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${view === "facturas" ? "xl:grid-cols-3" : "xl:grid-cols-4"} gap-4`}>
        {kpiCards.map((kpi, i) => (
          <div key={i} className="bg-card rounded-[20px] border border-black/10 dark:border-white/5 p-5 flex justify-between items-start shadow-sm transition-all hover:shadow-md hover:border-black/15 dark:hover:border-white/10">
            <div className="flex flex-col gap-2 flex-1 min-w-0 pr-2">
              <span className="font-['Inter',sans-serif] text-muted-foreground text-[10px] sm:text-[11px] tracking-wider uppercase font-semibold leading-tight">{kpi.label}</span>
              <div className={`font-['Space_Grotesk',sans-serif] font-bold text-[20px] sm:text-[26px] tabular-nums leading-none break-words ${kpi.color}`}>
                {kpi.isMoney ? RD(kpi.value as number) : kpi.value}
              </div>
              <span className="font-['Inter',sans-serif] text-muted-foreground text-[10px] sm:text-[11px] font-medium">{kpi.sub}</span>
            </div>
            <div className={`size-10 rounded-xl flex items-center justify-center shrink-0 shadow-inner ${kpi.bgColor}`}>
              {kpi.icon}
            </div>
          </div>
        ))}
      </div>
      )}

      {/* Main Content */}
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-6">
          {showSummaries && (
          <div className="bg-card rounded-[20px] border border-black/10 dark:border-white/5 p-5 shadow-sm">
            <div className="flex items-center gap-2 pb-4 border-b border-black/5 dark:border-white/5">
              <TrendingUp size={16} className="text-green-600 dark:text-green-400" />
              <span className="font-['Space_Grotesk',sans-serif] font-bold text-[13px] uppercase tracking-wider text-foreground">
                {view === "facturas" ? "Resumen Filtrado" : view === "finanzas" ? "Resumen Financiero" : "Resumen de Ciclos"}
              </span>
            </div>

            {view === "facturas" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
                <div><span className="text-[11px] text-muted-foreground font-medium block">Total Facturado</span><span className="font-['Space_Grotesk',sans-serif] font-bold text-[18px] text-green-600 dark:text-green-400">{RD(filteredStats.total)}</span></div>
                <div><span className="text-[11px] text-muted-foreground font-medium block">Cantidad</span><span className="font-['Space_Grotesk',sans-serif] font-bold text-[18px] text-foreground">{filteredStats.count} facturas</span></div>
                <div><span className="text-[11px] text-muted-foreground font-medium block">Método Principal</span><span className="font-['Space_Grotesk',sans-serif] font-bold text-[18px] text-primary">{filteredStats.mainMethodLabel}</span></div>
              </div>
            )}

            {view === "finanzas" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4">
                <div><span className="text-[11px] text-muted-foreground font-medium block">Total Cobros</span><span className="font-['Space_Grotesk',sans-serif] font-bold text-[18px] text-green-600 dark:text-green-400">{RD(finanzasData.totalCobros)}</span></div>
                <div><span className="text-[11px] text-muted-foreground font-medium block">Total Abonos</span><span className="font-['Space_Grotesk',sans-serif] font-bold text-[18px] text-rose-600 dark:text-rose-400">{RD(finanzasData.totalAbonos)}</span></div>
                {(() => { const net = finanzasData.totalCobros - finanzasData.totalAbonos; return <div><span className="text-[11px] text-muted-foreground font-medium block">Balance Neto</span><span className={`font-['Space_Grotesk',sans-serif] font-bold text-[18px] ${net >= 0 ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>{net >= 0 ? "+" : ""}{RD(net)}</span></div>; })()}
              </div>
            )}

            {view === "ciclos" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-4">
                <div><span className="text-[11px] text-muted-foreground font-medium block">Ciclos Filtrados</span><span className="font-['Space_Grotesk',sans-serif] font-bold text-[18px] text-foreground">{filteredCycleSummaries.length} ciclos</span></div>
                <div><span className="text-[11px] text-muted-foreground font-medium block">Vendido Total</span><span className="font-['Space_Grotesk',sans-serif] font-bold text-[18px] text-foreground">{RD(filteredCycleSummaries.reduce((sum, c) => sum + c.totalSold, 0))}</span></div>
                <div><span className="text-[11px] text-muted-foreground font-medium block">Gastos Total</span><span className="font-['Space_Grotesk',sans-serif] font-bold text-[18px] text-primary">{RD(filteredCycleSummaries.reduce((sum, c) => sum + c.totalExpenses, 0))}</span></div>
                {(() => { const net = filteredCycleSummaries.reduce((sum, c) => sum + c.netTotal, 0); return <div><span className="text-[11px] text-muted-foreground font-medium block">Balance Neto</span><span className={`font-['Space_Grotesk',sans-serif] font-bold text-[18px] ${net >= 0 ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>{RD(net)}</span></div>; })()}
              </div>
            )}
          </div>
          )}

          {/* Horizontal Filter Bar Card */}
          <div className="bg-card rounded-[20px] border border-black/10 dark:border-white/5 p-4 sm:p-5 shadow-sm">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
              <div className={`flex-1 grid grid-cols-1 sm:grid-cols-2 ${view === "facturas" || view === "finanzas" ? "lg:grid-cols-3" : "lg:grid-cols-2"} gap-4`}>
                {view === "facturas" && (
                  <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-3">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-['Inter']">Buscar</span>
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                      <div className="relative flex-1">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                        <input
                          type="text"
                          value={searchInput}
                          onChange={(e) => setSearchInput(e.target.value)}
                          placeholder="Buscar por número, NCF, cliente, RNC o notas"
                          aria-label="Buscar facturas"
                          className="w-full bg-muted/60 rounded-xl border border-black/5 dark:border-white/5 h-[38px] text-[13px] pl-9 pr-9 text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-primary/30"
                        />
                        {searchInput && (
                          <button
                            type="button"
                            title="Limpiar búsqueda"
                            aria-label="Limpiar búsqueda"
                            onClick={() => { setSearchInput(""); setSearchQuery(""); }}
                            className="absolute right-2 top-1/2 -translate-y-1/2 size-6 rounded-md flex items-center justify-center text-muted-foreground hover:text-foreground bg-transparent border-none cursor-pointer"
                          >
                            <X size={14} />
                          </button>
                        )}
                      </div>
                      <label className="flex items-center gap-2 text-[13px] font-medium text-foreground cursor-pointer select-none shrink-0">
                        <input
                          type="checkbox"
                          checked={onlyWithNcf}
                          onChange={(e) => setOnlyWithNcf(e.target.checked)}
                          className="size-4 accent-primary cursor-pointer"
                        />
                        Solo con NCF
                      </label>
                    </div>
                    {searchActive && (
                      <span className="text-[12px] text-muted-foreground" role="status">
                        {searchLoading
                          ? "Buscando..."
                          : searchError
                            ? "No se pudo completar la búsqueda."
                            : `${searchRows.length} resultado(s)${searchCapped ? ` · mostrando los primeros ${INVOICE_SEARCH_LIMIT}` : ""}`}
                      </span>
                    )}
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-['Inter']">Desde</span>
                  <DatePicker
                    value={dateFrom}
                    onChange={setDateFrom}
                    placeholder="Desde"
                    className="w-full bg-muted/60 rounded-xl border border-black/5 dark:border-white/5 h-[38px] text-[13px]"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-['Inter']">Hasta</span>
                  <DatePicker
                    value={dateTo}
                    onChange={setDateTo}
                    placeholder="Hasta"
                    className="w-full bg-muted/60 rounded-xl border border-black/5 dark:border-white/5 h-[38px] text-[13px]"
                  />
                </div>

                {(view === "facturas" || view === "finanzas") && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider font-['Inter']">Método</span>
                    <Select value={methodFilter} onValueChange={setMethodFilter}>
                      <SelectTrigger className="w-full rounded-xl bg-muted/60 border border-black/5 dark:border-white/5 h-[38px]">
                        <SelectValue placeholder="Método" />
                      </SelectTrigger>
                      <SelectContent className="rounded-xl">
                        <SelectItem value="todos">Todos los Métodos</SelectItem>
                        <SelectItem value="efectivo">Efectivo</SelectItem>
                        <SelectItem value="tarjeta">Tarjeta</SelectItem>
                        <SelectItem value="digital">Digital</SelectItem>
                        <SelectItem value="transferencia">Transferencia</SelectItem>
                        {view === "facturas" && <SelectItem value="fiado">A crédito</SelectItem>}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              <button
                onClick={() => void loadBillingData()}
                className="bg-primary text-primary-foreground rounded-xl px-6 py-2.5 font-bold uppercase text-[11px] tracking-widest hover:opacity-90 transition-all border-none cursor-pointer shadow-sm flex items-center justify-center gap-2 h-[38px] w-full lg:w-auto shrink-0"
              >
                <RefreshCw size={12} className="shrink-0" />
                Filtrar
              </button>
            </div>
          </div>

          {/* Exportar Formato 607 (Ventas DGII) */}
          {showSummaries && <ExportFormato607 tenantId={tenantId} />}

          {view === "facturas" && (
            <>
              {/* Mobile View */}
              <div className="md:hidden flex flex-col gap-3">
                {pageData.length === 0 ? (
                  <div className="rounded-[20px] border border-black/10 bg-card p-8 text-center text-sm text-muted-foreground dark:border-white/5">
                    {emptyInvoicesMessage}
                  </div>
                ) : (
                  pageData.map((inv) => {
                    const method = getMethodDisplay(inv.metodo_pago);
                    const date = new Date(inv.created_at);
                    return (
                      <div key={inv.id} className="rounded-[20px] border border-black/10 bg-card p-4 shadow-sm dark:border-white/5">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <div className="font-['Space_Grotesk',sans-serif] text-lg font-bold text-foreground">
                              #{String(inv.numero_factura).padStart(4, "0")}
                            </div>
                            <div className="text-xs text-muted-foreground font-medium">
                              {date.toLocaleDateString()} · {date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}
                            </div>
                            {isCreditNoteInvoice(inv) && <span className="mt-1 inline-block rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-500">Nota de crédito</span>}
                          </div>
                          <div className="text-right font-['Space_Grotesk',sans-serif] text-lg font-bold text-primary tabular-nums">
                            {RD(inv.total)}
                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-xl bg-muted/50 p-3">
                            <div className="text-[10px] font-bold uppercase text-muted-foreground">Origen</div>
                            <div className="mt-1 font-semibold text-foreground">{inv.mesa_numero ? `Mesa ${inv.mesa_numero}` : "Para llevar"}</div>
                          </div>
                          <div className="rounded-xl bg-muted/50 p-3">
                            <div className="text-[10px] font-bold uppercase text-muted-foreground">Método</div>
                            <div className="mt-1 font-semibold text-foreground">{method.label}</div>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-3">
                          <div>
                            {(() => {
                              const ecfDoc = ecfDocuments.get(inv.id);
                              if (!ecfDoc) return null;
                              const ecfDisplay = getEcfStatusDisplay(ecfDoc.status);
                              const isDelayed = isEcfDocumentDelayed(ecfDoc);
                              return (
                                <div className="flex flex-col gap-1">
                                  <div className="flex items-center gap-2 rounded-full border border-black/5 px-3 py-1 dark:border-white/5 w-fit" style={{ borderColor: ecfDisplay.color + "22", backgroundColor: ecfDisplay.bg }}>
                                    <div className="size-1.5 rounded-full" style={{ backgroundColor: ecfDisplay.color }} />
                                    <span className="text-[10px] font-bold uppercase" style={{ color: ecfDisplay.color }}>{ecfDisplay.label}</span>
                                  </div>
                                  {isDelayed && (
                                    <span className="text-[10px] font-medium text-amber-500 px-1">
                                      {ECF_DELAY_HINT_TEXT}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                          <div className="flex gap-2">
                            <button onClick={() => setInvoiceModal(inv)} className="size-9 rounded-lg bg-muted flex items-center justify-center text-muted-foreground border-none cursor-pointer"><Eye size={16} /></button>
                            <button onClick={() => void printInvoice(inv)} className="size-9 rounded-lg bg-muted flex items-center justify-center text-muted-foreground border-none cursor-pointer"><Printer size={16} /></button>
                            {canEditInvoices && <button title="Editar encabezado" aria-label="Editar encabezado" onClick={() => setEditInvoice(inv)} className="size-9 rounded-lg bg-muted flex items-center justify-center text-muted-foreground border-none cursor-pointer"><Pencil size={16} /></button>}
                            {canDeleteInvoices && <button title="Eliminar factura" aria-label="Eliminar factura" onClick={() => setInvoiceToDelete(inv)} className="size-9 rounded-lg bg-muted flex items-center justify-center text-destructive/70 border-none cursor-pointer"><Trash2 size={16} /></button>}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop View */}
              <div className="hidden md:block overflow-x-auto rounded-[20px] border border-black/10 dark:border-white/5 bg-card shadow-sm">
                <div className="min-w-[1000px]">
                  <div className={`${gridColsClass} bg-muted/50 border-b border-black/10 dark:border-white/10 px-6 py-4`}>
                    {["ID", "Fecha", "Mesa / Origen", "Método", "Monto", "Acciones"].map((h, i) => (
                      <div key={i} className={`font-['Inter',sans-serif] font-bold text-muted-foreground text-[11px] uppercase tracking-widest ${i >= 4 ? "text-right" : ""}`}>
                        {h}
                      </div>
                    ))}
                  </div>

                  <div className="divide-y divide-black/5 dark:divide-white/5">
                    {pageData.length === 0 ? (
                      <div className="py-20 text-center text-muted-foreground font-['Inter']">{emptyInvoicesMessage}</div>
                    ) : (
                      pageData.map((inv) => {
                        const method = getMethodDisplay(inv.metodo_pago);
                        const date = new Date(inv.created_at);
                        return (
                          <div key={inv.id} className={`${gridColsClass} px-6 py-5 items-center hover:bg-muted/30 transition-colors group`}>
                            <div className="flex flex-col">
                              <span className="font-['Space_Grotesk',sans-serif] font-bold text-foreground">#{String(inv.numero_factura).padStart(4, "0")}</span>
                              {isCreditNoteInvoice(inv) && <span className="text-[10px] font-bold uppercase text-amber-500">Nota de crédito</span>}
                              {(() => {
                                const ecfDoc = ecfDocuments.get(inv.id);
                                if (!ecfDoc) return null;
                                const ecfDisplay = getEcfStatusDisplay(ecfDoc.status);
                                const isDelayed = isEcfDocumentDelayed(ecfDoc);
                                return (
                                  <>
                                    <span className="text-[10px] font-bold uppercase" style={{ color: ecfDisplay.color }}>{ecfDisplay.label}</span>
                                    {isDelayed && (
                                      <span className="text-[10px] font-medium text-amber-500">
                                        {ECF_DELAY_HINT_TEXT}
                                      </span>
                                    )}
                                  </>
                                );
                              })()}
                            </div>
                            <div className="flex flex-col text-[13px]">
                              <span className="text-foreground font-medium">{date.toLocaleDateString()}</span>
                              <span className="text-muted-foreground text-[11px]">{date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}</span>
                            </div>
                            <div className="flex items-center gap-3">
                              <div className={`size-8 rounded-full flex items-center justify-center font-bold text-[11px] ${inv.mesa_numero ? "bg-primary/10 text-primary" : "bg-green-500/10 text-green-600 dark:text-green-400"}`}>
                                {inv.mesa_numero ? String(inv.mesa_numero).padStart(2, "0") : "PL"}
                              </div>
                              <div className="flex flex-col">
                                <span className="text-foreground text-[14px] font-medium">{inv.mesa_numero ? `Mesa ${inv.mesa_numero}` : "Para llevar"}</span>
                                <span className="text-muted-foreground text-[11px]">{itemCount(inv)} productos</span>
                              </div>
                            </div>
                            <div><span className={`text-[10px] font-bold uppercase px-2 py-1 rounded ${method.pillClass}`}>{method.label}</span></div>
                            <div className="text-right font-['Space_Grotesk',sans-serif] font-bold text-foreground text-[16px] tabular-nums">{RD(inv.total)}</div>
                            <div className="flex justify-end gap-2">
                              <button onClick={() => setInvoiceModal(inv)} className="size-8 rounded-lg bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/10 transition-all border-none cursor-pointer"><Eye size={16} /></button>
                              <button onClick={() => void printInvoice(inv)} className="size-8 rounded-lg bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/10 transition-all border-none cursor-pointer"><Printer size={16} /></button>
                              {canEditInvoices && <button title="Editar encabezado" aria-label="Editar encabezado" onClick={() => setEditInvoice(inv)} className="size-8 rounded-lg bg-muted flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-black/5 dark:hover:bg-white/10 transition-all border-none cursor-pointer"><Pencil size={16} /></button>}
                              {canDeleteInvoices && <button title="Eliminar factura" aria-label="Eliminar factura" onClick={() => setInvoiceToDelete(inv)} className="size-8 rounded-lg bg-muted flex items-center justify-center text-destructive/60 hover:text-destructive hover:bg-destructive/10 transition-all border-none cursor-pointer"><Trash2 size={16} /></button>}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between px-2 py-4 mt-2">
                  <button
                    type="button"
                    disabled={currentPage === 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-widest bg-muted hover:bg-muted/85 text-foreground rounded-xl disabled:opacity-40 transition-colors border border-black/5 dark:border-white/5 cursor-pointer"
                  >
                    Anterior
                  </button>
                  <span className="text-[13px] text-muted-foreground font-medium">
                    Página <span className="font-bold text-foreground">{currentPage}</span> de <span className="font-bold text-foreground">{totalPages}</span>
                  </span>
                  <button
                    type="button"
                    disabled={currentPage === totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-widest bg-muted hover:bg-muted/85 text-foreground rounded-xl disabled:opacity-40 transition-colors border border-black/5 dark:border-white/5 cursor-pointer"
                  >
                    Siguiente
                  </button>
                </div>
              )}
            </>
          )}

          {view === "ciclos" && (
            <div className="flex flex-col gap-6">
              {filteredCycleSummaries.map((entry) => (
                 <div key={entry.cycle.id} className="bg-card rounded-[20px] border border-black/10 dark:border-white/5 overflow-hidden shadow-sm">
                    <div className="p-4 sm:p-5 flex flex-col gap-3.5">
                       <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                          <div className="space-y-1">
                             <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">Ciclo #{entry.cycle.cycle_number}</span>
                                <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded text-[9px] ${entry.cycle.closed_at ? "bg-green-500/10 text-green-600 dark:text-green-400" : "bg-primary/10 text-primary"}`}>
                                   {entry.cycle.closed_at ? "Cerrado" : "Abierto"}
                                </span>
                                <span className="text-muted-foreground/30">•</span>
                                <span className="font-['Space_Grotesk',sans-serif] text-[15px] sm:text-[18px] font-bold text-foreground">Día {entry.cycle.business_day}</span>
                             </div>
                             <p className="text-muted-foreground text-[11px] sm:text-[12px] font-medium flex items-center gap-1.5 flex-wrap">
                                <Calendar size={13} className="text-muted-foreground/80 shrink-0" />
                                <span>Operación: {formatDateTime(entry.cycle.opened_at)} - {formatDateTime(entry.cycle.closed_at)}</span>
                             </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
                             <div className="flex items-center gap-4 sm:gap-5 bg-muted/45 dark:bg-white/[0.02] rounded-xl px-4 py-2 border border-black/5 dark:border-white/5 min-w-0">
                                 <div className="flex flex-col">
                                    <span className="text-[9px] uppercase font-bold text-muted-foreground/80 tracking-wider">Vendido</span>
                                    <span className="font-['Space_Grotesk',sans-serif] font-bold text-[13px] sm:text-[15px] text-foreground tabular-nums">{RD(entry.totalSold)}</span>
                                 </div>
                                 {entry.totalCxc > 0 && (
                                   <>
                                     <div className="w-[1px] h-6 bg-black/10 dark:bg-white/10" />
                                     <div className="flex flex-col">
                                        <span className="text-[9px] uppercase font-bold text-muted-foreground/80 tracking-wider">Cobros</span>
                                        <span className="font-['Space_Grotesk',sans-serif] font-bold text-[13px] sm:text-[15px] text-green-600 dark:text-green-400 tabular-nums">{RD(entry.totalCxc)}</span>
                                     </div>
                                   </>
                                 )}
                                 <div className="w-[1px] h-6 bg-black/10 dark:bg-white/10" />
                                 <div className="flex flex-col">
                                    <span className="text-[9px] uppercase font-bold text-muted-foreground/80 tracking-wider">Gastos</span>
                                    <span className="font-['Space_Grotesk',sans-serif] font-bold text-[13px] sm:text-[15px] text-primary tabular-nums">{RD(entry.totalExpenses)}</span>
                                 </div>
                                <div className="w-[1px] h-6 bg-black/10 dark:bg-white/10" />
                                 <div className="flex flex-col">
                                    <span className="text-[9px] uppercase font-bold text-muted-foreground/80 tracking-wider">Neto</span>
                                    <span className={`font-['Space_Grotesk',sans-serif] font-bold text-[13px] sm:text-[15px] tabular-nums ${entry.netTotal >= 0 ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>
                                       {RD(entry.netTotal)}
                                    </span>
                                 </div>
                                 <div className="w-[1px] h-6 bg-black/10 dark:bg-white/10" />
                                 <div className="flex flex-col">
                                    <span className="text-[9px] uppercase font-bold text-muted-foreground/80 tracking-wider">Caja esp.</span>
                                    <span className={`font-['Space_Grotesk',sans-serif] font-bold text-[13px] sm:text-[15px] tabular-nums ${entry.expectedCashDrawer >= 0 ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>
                                       {RD(entry.expectedCashDrawer)}
                                    </span>
                                 </div>
                              </div>

                             {entry.cycle.closed_at && (
                                <button
                                   type="button"
                                   onClick={() => void printCycleReport(entry)}
                                   className="inline-flex items-center gap-1.5 rounded-xl bg-muted hover:bg-black/5 dark:hover:bg-white/10 px-3.5 py-2 text-[10px] font-bold uppercase tracking-wider text-foreground border border-border cursor-pointer transition-colors"
                                >
                                   <Printer size={13} />
                                   Reimprimir
                                </button>
                             )}
                          </div>
                       </div>

                       <button onClick={() => setExpandedCycleId(expandedCycleId === entry.cycle.id ? null : entry.cycle.id)} className="flex items-center gap-1.5 text-primary font-bold text-[11px] sm:text-[12px] uppercase tracking-wider hover:opacity-80 transition-all border-none bg-transparent cursor-pointer self-start">
                          {expandedCycleId === entry.cycle.id ? "Ocultar detalle" : "Ver detalle de ciclo"}
                          <ChevronDown size={14} className={`transition-transform ${expandedCycleId === entry.cycle.id ? "rotate-180" : ""}`} />
                       </button>
                       
                       {expandedCycleId === entry.cycle.id && (
                           <div className="pt-3.5 border-t border-black/10 dark:border-white/5 animate-in fade-in slide-in-from-top-2 grid grid-cols-1 xl:grid-cols-4 gap-4 sm:gap-6">
                             <div>
                               <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest mb-4">Por Categoría</div>
                               <div className="space-y-3">
                                  {entry.categoryBreakdown.length > 0 ? entry.categoryBreakdown.map((cat, idx) => {
                                    const percent = entry.totalSold > 0 ? (cat.total / entry.totalSold) * 100 : 0;
                                    return (
                                      <div key={idx} className="p-3.5 rounded-xl border border-black/5 dark:border-white/5 bg-muted/20 flex flex-col gap-2">
                                        <div className="flex justify-between items-start">
                                          <div className="flex flex-col">
                                            <span className="text-foreground font-semibold text-[14px]">{cat.category}</span>
                                            <span className="text-muted-foreground text-[11px]">{cat.count} productos</span>
                                          </div>
                                          <div className="text-right flex flex-col items-end">
                                            <span className="font-bold text-[14px] text-foreground">{RD(cat.total)}</span>
                                            <span className="text-[11px] text-muted-foreground font-semibold">{percent.toFixed(0)}%</span>
                                          </div>
                                        </div>
                                        <div className="w-full bg-black/5 dark:bg-white/5 h-2 rounded-full overflow-hidden">
                                          <div className="bg-primary h-full rounded-full transition-all duration-500" style={{ width: `${percent}%` }} />
                                        </div>
                                      </div>
                                    );
                                  }) : (
                                    <div className="text-muted-foreground text-[13px] italic">No hay productos vendidos en este ciclo.</div>
                                  )}
                               </div>
                             </div>
                             <div>
                               <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest mb-4">Por Método de Pago</div>
                               <div className="space-y-3">
                                  {entry.methodBreakdown.length > 0 ? entry.methodBreakdown.map((met, idx) => {
                                    const percent = entry.totalCollected > 0 ? (met.total / entry.totalCollected) * 100 : 0;
                                    return (
                                      <div key={idx} className="p-3.5 rounded-xl border border-black/5 dark:border-white/5 bg-muted/20 flex flex-col gap-2">
                                        <div className="flex justify-between items-start">
                                          <div className="flex flex-col">
                                            <span className="text-foreground font-semibold text-[14px]">{met.label}</span>
                                            <span className="text-muted-foreground text-[11px]">{met.count} facturas</span>
                                          </div>
                                          <div className="text-right flex flex-col items-end">
                                            <span className="font-bold text-[14px] text-foreground">{RD(met.total)}</span>
                                            <span className="text-[11px] text-muted-foreground font-semibold">{percent.toFixed(0)}%</span>
                                          </div>
                                        </div>
                                        <div className="w-full bg-black/5 dark:bg-white/5 h-2 rounded-full overflow-hidden">
                                          <div className="bg-green-600 dark:bg-green-500 h-full rounded-full transition-all duration-500" style={{ width: `${percent}%` }} />
                                        </div>
                                      </div>
                                    );
                                  }) : (
                                    <div className="text-muted-foreground text-[13px] italic">No hay cobros en este ciclo.</div>
                                  )}
                               </div>
                             </div>
                              <div>
                                <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest mb-4">Gastos del Ciclo</div>
                               <div className="space-y-3">
                                 <div className="rounded-xl border border-black/5 dark:border-white/5 bg-muted/20 p-3">
                                   <div className="flex items-center justify-between">
                                     <span className="text-foreground font-medium text-[14px]">Total gastos</span>
                                     <span className="font-bold text-[14px]">{RD(entry.totalExpenses)}</span>
                                   </div>
                                   <div className="mt-1 text-[11px] text-muted-foreground">{entry.expenses.length} registros</div>
                                 </div>

                                 {entry.expenseCategoryBreakdown.length > 0 ? entry.expenseCategoryBreakdown.map((cat, idx) => {
                                   const percent = entry.totalExpenses > 0 ? (cat.total / entry.totalExpenses) * 100 : 0;
                                   return (
                                     <div key={idx} className="p-3.5 rounded-xl border border-black/5 dark:border-white/5 bg-muted/20 flex flex-col gap-2">
                                       <div className="flex justify-between items-start">
                                         <div className="flex items-center gap-2">
                                           <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: cat.color || "#ff906d" }} />
                                           <div className="flex flex-col">
                                             <span className="text-foreground font-semibold text-[14px]">{cat.category}</span>
                                             <span className="text-muted-foreground text-[11px]">{cat.count} gastos</span>
                                           </div>
                                         </div>
                                         <div className="text-right flex flex-col items-end">
                                           <span className="font-bold text-[14px] text-foreground">{RD(cat.total)}</span>
                                           <span className="text-[11px] text-muted-foreground font-semibold">{percent.toFixed(0)}%</span>
                                         </div>
                                       </div>
                                       <div className="w-full bg-black/5 dark:bg-white/5 h-2 rounded-full overflow-hidden">
                                         <div className="h-full rounded-full transition-all duration-500" style={{ width: `${percent}%`, backgroundColor: cat.color || "#ff906d" }} />
                                       </div>
                                     </div>
                                   );
                                 }) : (
                                   <div className="text-muted-foreground text-[13px] italic">No hay gastos en este ciclo.</div>
                                 )}

                                 {entry.expenses.length > 0 && (
                                   <div className="max-h-[240px] overflow-y-auto pr-1 space-y-2">
                                     {entry.expenses.map((expense) => (
                                       <div key={expense.id} className="rounded-xl border border-black/5 dark:border-white/5 bg-card/60 p-3">
                                         <div className="flex items-start justify-between gap-3">
                                           <div className="min-w-0">
                                             <div className="text-[13px] font-semibold text-foreground truncate">{expense.descripcion}</div>
                                             <div className="text-[11px] text-muted-foreground">
                                               {formatDateTime(expense.fecha_gasto)}
                                               {expense.proveedor ? ` · ${expense.proveedor}` : ""}
                                             </div>
                                           </div>
                                           <div className="shrink-0 text-[13px] font-bold text-primary">{RD(expense.monto)}</div>
                                         </div>
                                       </div>
                                     ))}
                                   </div>
                                 )}
                               </div>
                             </div>
                              <div>
                                <div className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest mb-4">Caja chica</div>
                                <div className="space-y-3">
                                  <div className="rounded-xl border border-black/5 dark:border-white/5 bg-muted/20 p-3 space-y-2">
                                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-1">Totales fiscales</div>
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-muted-foreground text-[12px] font-semibold">Subtotal ventas</span>
                                      <span className="font-bold text-[13px] tabular-nums">{RD(entry.subtotalSold)}</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-muted-foreground text-[12px] font-semibold">ITBIS</span>
                                      <span className="font-bold text-[13px] tabular-nums">{RD(entry.taxSold)}</span>
                                    </div>
                                    {entry.propinaSold > 0 && (
                                      <div className="flex items-center justify-between gap-3">
                                        <span className="text-muted-foreground text-[12px] font-semibold">Propina legal</span>
                                        <span className="font-bold text-[13px] tabular-nums">{RD(entry.propinaSold)}</span>
                                      </div>
                                    )}
                                  </div>
                                  <div className="rounded-xl border border-black/5 dark:border-white/5 bg-muted/20 p-3 space-y-2">
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-muted-foreground text-[12px] font-semibold">Efectivo inicial</span>
                                      <span className="font-bold text-[13px] tabular-nums">{RD(entry.initialCash)}</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-muted-foreground text-[12px] font-semibold">Ventas en efectivo</span>
                                      <span className="font-bold text-[13px] tabular-nums">{RD(entry.cashSales)}</span>
                                    </div>
                                    {entry.cashCxc > 0 && (
                                      <div className="flex items-center justify-between gap-3">
                                        <span className="text-muted-foreground text-[12px] font-semibold">Cobros CxC efectivo</span>
                                        <span className="font-bold text-[13px] tabular-nums">{RD(entry.cashCxc)}</span>
                                      </div>
                                    )}
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-muted-foreground text-[12px] font-semibold">Gastos en efectivo</span>
                                      <span className="font-bold text-[13px] text-primary tabular-nums">-{RD(entry.cashExpenses)}</span>
                                    </div>
                                    <div className="h-px bg-black/10 dark:bg-white/10" />
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-foreground text-[13px] font-bold">Caja esperada</span>
                                      <span className={`font-bold text-[15px] tabular-nums ${entry.expectedCashDrawer >= 0 ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>{RD(entry.expectedCashDrawer)}</span>
                                    </div>
                                  </div>
                                </div>
                              </div>
                           </div>
                        )}
                    </div>
                 </div>
              ))}
            </div>
          )}

          {view === "finanzas" && (
            <div className="flex flex-col gap-6">
              {/* Top 5 Debtor & Creditor Lists */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Top 5 Debtors */}
                <div className="bg-card rounded-[20px] border border-black/10 dark:border-white/5 p-5 flex flex-col gap-4 shadow-sm">
                  <h3 className="font-['Space_Grotesk',sans-serif] text-foreground text-[16px] font-bold pb-2 border-b border-black/5 dark:border-white/5 flex items-center justify-between">
                    <span>Top 5 Clientes Deudores</span>
                    <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold font-['Inter']">Por saldo</span>
                  </h3>
                  <div className="flex flex-col gap-3">
                    {finanzasData.topDebtors.length === 0 ? (
                      <div className="text-center text-xs text-muted-foreground py-4">
                        No hay deudas de clientes activas.
                      </div>
                    ) : (
                      finanzasData.topDebtors.map((debtor) => (
                        <div key={debtor.id} className="flex justify-between items-center py-1">
                          <span className="text-sm font-medium text-foreground truncate max-w-[180px]">{debtor.name}</span>
                          <span className="font-['Space_Grotesk',sans-serif] font-bold text-[14px] text-amber-600 dark:text-amber-400 tabular-nums">
                            {RD(debtor.deuda)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Top 5 Creditors */}
                <div className="bg-card rounded-[20px] border border-black/10 dark:border-white/5 p-5 flex flex-col gap-4 shadow-sm">
                  <h3 className="font-['Space_Grotesk',sans-serif] text-foreground text-[16px] font-bold pb-2 border-b border-black/5 dark:border-white/5 flex items-center justify-between">
                    <span>Top 5 Proveedores Acreedores</span>
                    <span className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold font-['Inter']">Por saldo</span>
                  </h3>
                  <div className="flex flex-col gap-3">
                    {finanzasData.topCreditors.length === 0 ? (
                      <div className="text-center text-xs text-muted-foreground py-4">
                        No hay deudas con proveedores activas.
                      </div>
                    ) : (
                      finanzasData.topCreditors.map((creditor) => (
                        <div key={creditor.id} className="flex justify-between items-center py-1">
                          <span className="text-sm font-medium text-foreground truncate max-w-[180px]">{creditor.name}</span>
                          <span className="font-['Space_Grotesk',sans-serif] font-bold text-[14px] text-rose-600 dark:text-rose-400 tabular-nums">
                            {RD(creditor.deuda)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Consolidated Transaction Log */}
              <div className="bg-card rounded-[20px] border border-black/10 dark:border-white/5 overflow-hidden shadow-sm">
                <div className="p-4 sm:p-5 border-b border-black/5 dark:border-white/5 flex justify-between items-center">
                  <h3 className="font-['Space_Grotesk',sans-serif] text-foreground text-[18px] font-bold">Registro de Transacciones</h3>
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {filteredTransacciones.length} transacciones encontradas
                  </span>
                </div>

                {/* Desktop view */}
                <div className="hidden md:block overflow-x-auto">
                  <div className="min-w-[700px] p-5 flex flex-col gap-3">
                    {/* Header Row */}
                    <div className="grid grid-cols-[100px_130px_1fr_120px_110px_130px] text-[10px] font-bold uppercase tracking-wider text-muted-foreground px-4 pb-2 border-b border-black/5 dark:border-white/5">
                      <div>Tipo</div>
                      <div>Fecha</div>
                      <div>Detalle</div>
                      <div>Referencia</div>
                      <div>Método</div>
                      <div className="text-right">Monto</div>
                    </div>
                    {/* Data Rows */}
                    {transaccionesPageData.length === 0 ? (
                      <div className="text-center text-sm text-muted-foreground py-8">
                        No se encontraron transacciones en este período.
                      </div>
                    ) : (
                      transaccionesPageData.map((tx) => {
                        const method = getMethodDisplay(tx.metodo);
                        return (
                          <div
                            key={tx.id}
                            className="grid grid-cols-[100px_130px_1fr_120px_110px_130px] items-center px-4 py-3 bg-muted/20 dark:bg-white/[0.01] hover:bg-muted/40 dark:hover:bg-white/[0.03] transition-all rounded-xl"
                          >
                            <div>
                              <span
                                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                                  tx.tipo === "ingreso"
                                    ? "bg-green-500/10 text-green-600 dark:text-green-400"
                                    : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                }`}
                              >
                                {tx.tipo === "ingreso" ? "Cobro" : "Abono"}
                              </span>
                            </div>
                            <div className="text-xs text-muted-foreground font-medium">{formatDateTime(tx.fecha)}</div>
                            <div className="text-sm font-semibold text-foreground truncate pr-4">{tx.descripcion}</div>
                            <div className="text-xs font-semibold text-muted-foreground">{tx.referencia}</div>
                            <div>
                              <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded ${method.pillClass}`}>
                                {method.label}
                              </span>
                            </div>
                            <div
                              className={`text-right font-['Space_Grotesk',sans-serif] font-bold text-[15px] tabular-nums ${
                                tx.tipo === "ingreso" ? "text-green-600 dark:text-green-400" : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {tx.tipo === "ingreso" ? "+" : "-"}{RD(tx.monto)}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Mobile view */}
                <div className="md:hidden flex flex-col gap-3 p-4">
                  {transaccionesPageData.length === 0 ? (
                    <div className="text-center text-sm text-muted-foreground py-6">
                      No se encontraron transacciones.
                    </div>
                  ) : (
                    transaccionesPageData.map((tx) => {
                      const method = getMethodDisplay(tx.metodo);
                      return (
                        <div
                          key={tx.id}
                          className="rounded-[20px] border border-black/10 bg-card p-4 shadow-sm dark:border-white/5 bg-muted/10"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <span
                                className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded ${
                                  tx.tipo === "ingreso"
                                    ? "bg-green-500/10 text-green-600 dark:text-green-400"
                                    : "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                }`}
                              >
                                {tx.tipo === "ingreso" ? "Cobro" : "Abono"}
                              </span>
                              <div className="mt-1 font-semibold text-foreground text-sm">{tx.descripcion}</div>
                              <div className="text-[11px] text-muted-foreground font-medium mt-0.5">
                                {formatDateTime(tx.fecha)}
                              </div>
                            </div>
                            <div
                              className={`text-right font-['Space_Grotesk',sans-serif] text-md font-bold tabular-nums ${
                                tx.tipo === "ingreso" ? "text-green-600 dark:text-green-400" : "text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {tx.tipo === "ingreso" ? "+" : "-"}{RD(tx.monto)}
                            </div>
                          </div>
                          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                            <div className="rounded-xl bg-muted/50 p-2">
                              <div className="text-[9px] font-bold uppercase text-muted-foreground">Referencia</div>
                              <div className="mt-0.5 font-semibold text-foreground">{tx.referencia}</div>
                            </div>
                            <div className="rounded-xl bg-muted/50 p-2">
                              <div className="text-[9px] font-bold uppercase text-muted-foreground">Método</div>
                              <div className="mt-0.5 font-semibold text-foreground">{method.label}</div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                  <div className="flex items-center justify-between px-5 py-4 border-t border-black/5 dark:border-white/5">
                    <button
                      type="button"
                      disabled={currentPage === 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-widest bg-muted hover:bg-muted/85 text-foreground rounded-xl disabled:opacity-40 transition-colors border border-black/5 dark:border-white/5 cursor-pointer"
                    >
                      Anterior
                    </button>
                    <span className="text-[13px] text-muted-foreground font-medium">
                      Página <span className="font-bold text-foreground">{currentPage}</span> de{" "}
                      <span className="font-bold text-foreground">{totalPages}</span>
                    </span>
                    <button
                      type="button"
                      disabled={currentPage === totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="px-4 py-2.5 text-[11px] font-bold uppercase tracking-widest bg-muted hover:bg-muted/85 text-foreground rounded-xl disabled:opacity-40 transition-colors border border-black/5 dark:border-white/5 cursor-pointer"
                    >
                      Siguiente
                    </button>
                  </div>
                  )}
                </div>
              </div>
            )}
        </div>
      </div>

      <ConfirmModal
        open={invoiceToDelete !== null}
        title="Eliminar factura"
        message={invoiceToDelete ? `Vas a eliminar la factura #${String(invoiceToDelete.numero_factura).padStart(4, "0")} por ${RD(invoiceToDelete.total)}, con sus platos${invoiceToDelete.metodo_pago === "fiado" ? " y la deuda del cliente" : ""}.\nNo se puede deshacer.` : ""}
        confirmLabel="Sí, eliminar"
        onCancel={() => setInvoiceToDelete(null)}
        onConfirm={() => {
          const inv = invoiceToDelete;
          setInvoiceToDelete(null);
          if (inv) void deleteInvoiceAndTraces(inv);
        }}
      />

      <EditInvoiceHeaderModal
        invoice={editInvoice}
        tenantId={tenantId ?? null}
        onClose={() => setEditInvoice(null)}
        onSaved={async () => {
          setInvoiceModal(null);
          await loadBillingData();
        }}
      />

      <Dialog open={invoiceModal !== null} onOpenChange={(open) => !open && setInvoiceModal(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto border-black/10 dark:border-white/10 bg-card text-foreground sm:max-w-lg">
          {invoiceModal && (
            <>
              <DialogHeader>
                <DialogTitle className="font-['Space_Grotesk',sans-serif] text-xl">Factura #{String(invoiceModal.numero_factura).padStart(4, "0")}</DialogTitle>
                <DialogDescription className="text-muted-foreground">{formatDateTime(invoiceModal.created_at)} · {invoiceModal.mesa_numero ? `Mesa ${invoiceModal.mesa_numero}` : "Para llevar"}</DialogDescription>
              </DialogHeader>
              <div className="pt-3 pb-3 border-t border-border space-y-1.5 text-sm">
                <div className="text-[11px] font-bold text-muted-foreground uppercase">Cliente</div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Cliente</span>
                  <span className="font-medium text-right">{invoiceModal.cliente_nombre?.trim() || "Consumidor final"}</span>
                </div>
                {invoiceModal.cliente_rnc?.trim() && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">RNC/Cédula</span>
                    <span className="font-mono font-medium text-right">{invoiceModal.cliente_rnc.trim()}</span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Método de pago</span>
                  <span className="font-medium text-right">{getMethodDisplay(invoiceModal.metodo_pago).label}</span>
                </div>
                {invoiceModal.ncf?.trim() && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">e-NCF / NCF</span>
                    <span className="font-mono font-medium text-right">{invoiceModal.ncf.trim()}</span>
                  </div>
                )}
              </div>
              <div className="flex gap-4 py-4 border-y border-border">
                 <div className="flex-1">
                    <div className="text-[11px] font-bold text-muted-foreground uppercase mb-1">Items</div>
                    <div className="space-y-2">
                       {invoiceModal.items.map((it, i) => (
                          <div key={i} className="flex justify-between text-[14px]">
                             <div className="flex flex-col">
                                <span>{it.cantidad}× {it.nombre}</span>
                                <span className="text-[10px] text-muted-foreground uppercase">{it.categoria || "General"}</span>
                             </div>
                             <span className="font-bold">{RD(it.subtotal)}</span>
                          </div>
                       ))}
                    </div>
                 </div>
              </div>
              <div className="space-y-2 py-4">
                 <div className="flex justify-between text-muted-foreground"><span>Subtotal</span><span>{RD(invoiceModal.subtotal)}</span></div>
                 <div className="flex justify-between text-muted-foreground"><span>ITBIS (18%)</span><span>{RD(invoiceModal.itbis)}</span></div>
                 {Number(invoiceModal.propina ?? 0) > 0 && (
                   <div className="flex justify-between text-muted-foreground"><span>Propina legal</span><span>{RD(Number(invoiceModal.propina))}</span></div>
                 )}
                 <div className="flex justify-between text-foreground font-bold text-[18px] pt-2 border-t"><span>Total</span><span>{RD(invoiceModal.total)}</span></div>
                 {invoiceModal.monto_recibido != null && invoiceModal.cambio_devuelto != null ? (
                   <>
                     <div className="flex justify-between text-muted-foreground"><span>Dinero recibido</span><span>{RD(Number(invoiceModal.monto_recibido))}</span></div>
                     <div className="flex justify-between text-muted-foreground"><span>Cambio</span><span>{RD(Number(invoiceModal.cambio_devuelto))}</span></div>
                   </>
                 ) : null}
                 {(() => {
                    const ecfDoc = ecfDocuments.get(invoiceModal.id);
                    if (!ecfDoc) return null;
                    const ecfDisplay = getEcfStatusDisplay(ecfDoc.status);
                    return (
                      <div className="mt-4 p-4 rounded-2xl bg-muted/30 border border-border space-y-2 text-xs">
                        <div className="text-[11px] font-bold text-muted-foreground uppercase">Facturación Electrónica (e-CF)</div>
                        <div className="flex justify-between items-center">
                          <span className="text-muted-foreground">Estado Fiscal</span>
                          <span className="font-bold px-2.5 py-0.5 rounded-full text-[10px] uppercase border" style={{ borderColor: ecfDisplay.color + "44", color: ecfDisplay.color, backgroundColor: ecfDisplay.bg }}>
                            {ecfDisplay.label.replace("e-CF: ", "")}
                          </span>
                        </div>
                        {ecfDoc.dgii_track_id && (
                          <div className="flex justify-between">
                            <span className="text-muted-foreground">Track ID (DGII)</span>
                            <span className="font-mono text-foreground font-semibold">{ecfDoc.dgii_track_id}</span>
                          </div>
                        )}
                        {ecfDoc.last_error && (
                          <div className="pt-2 mt-2 border-t border-dashed border-border text-destructive">
                            <div className="font-bold uppercase text-[9px]">Detalle Error:</div>
                            <div className="font-medium mt-0.5 leading-relaxed">{ecfDoc.last_error}</div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
              </div>
              <div className="flex gap-3 pt-4">
                 <button onClick={() => void printInvoice(invoiceModal)} className="flex-1 bg-primary text-primary-foreground py-3 rounded-xl font-bold uppercase text-[12px] tracking-widest hover:opacity-90 border-none cursor-pointer">Reimprimir</button>
                 <button
                   onClick={() => void downloadInvoicePdf(invoiceModal)}
                   disabled={downloadingPdf}
                   className="flex-1 bg-secondary text-secondary-foreground py-3 rounded-xl font-bold uppercase text-[12px] tracking-widest hover:opacity-90 border-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                 >
                   {downloadingPdf ? "Generando..." : "Descargar PDF"}
                 </button>
                 <button onClick={() => setInvoiceModal(null)} className="flex-1 bg-muted text-foreground py-3 rounded-xl font-bold uppercase text-[12px] tracking-widest hover:bg-black/5 dark:hover:bg-white/10 border-none cursor-pointer">Cerrar</button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
