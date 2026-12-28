import { useState, useEffect, useCallback, useMemo } from "react";
import { supabase } from "../../../shared/lib/supabase";
import { useAuth } from "../../../shared/hooks/useAuth";

import { buildCierreDiaReceiptHtml } from "../../../shared/lib/receiptTemplates";
import { getThermalPrintSettings } from "../../../shared/lib/thermalStorage";
import { printThermalHtml } from "../../../shared/lib/thermalPrint";
import { readLocalMirror, shouldReadLocalFirst } from "../../../shared/lib/localFirst";
import { readLocalExpenses, readLocalExpenseCategories } from "../../gastos/lib/expensesLocal";
import { readLocalCxcPagos } from "../../billing/lib/accountsLocal";
import { readLocalInvoices } from "../../billing/lib/invoicesLocal";
import { fetchCloudInvoicesForCycle } from "../../billing/lib/invoicesCloud";
import { readLocalCierres } from "../lib/cierresLocal";
import { readLocalConsumos } from "../../../shared/lib/ordersLocal";
import { writeCycleOpen, writeCycleClose, writeCycleDiscard, writeCyclePrinted } from "../lib/cierresWrites";
import { summarizeCycleSales } from "../lib/cycleSales";
import { isDesktopRuntime, isCloudAvailableForDesktop } from "../../../shared/lib/cloudAvailability";
import { useSucursal } from "../../../app/context/SucursalContext";
import { calculateExpectedCashDrawer, sumCashExpenses } from "../../../shared/lib/cycleCash";
import { calculateInvoiceTotals } from "../../../shared/lib/billingTotals";
import { loadTenantBillingSettings } from "../../../shared/lib/tenantBillingSettings";
import { DatePicker } from "../../../shared/ui/date-picker";
import { areCierreRowsEqual } from "../lib/cierreStructuralEquality";
import { isTableRelevantForCierre } from "../lib/cierreSyncFilter";
import { runCierreCloseGuard } from "../lib/cierreGuardAdapter";

type FacturaEstado = "pagada" | "pendiente" | "cancelada" | "nota_credito";

interface FacturaRow {
  id: string;
  estado: FacturaEstado;
  metodo_pago: string;
  subtotal: number;
  itbis: number;
  propina?: number | null;
  total: number;
  created_at: string;
  pagada_at: string | null;
}

interface ConsumoAbiertoRow {
  mesa_numero: number | null;
  subtotal: number;
  estado: string;
}

interface GastoRow {
  id: string;
  category_id: string | null;
  cycle_id: string | null;
  descripcion: string;
  proveedor: string | null;
  monto: number;
  metodo_pago: string | null;
  fecha_gasto: string;
}

interface GastoCategoriaRow {
  id: string;
  nombre: string;
}

interface CierreOperativoRow {
  id: string;
  business_day: string;
  cycle_number: number;
  opened_at: string;
  closed_at: string | null;
  printed_at: string | null;
  created_at: string;
  sucursal_id?: string | null;
  efectivo_inicial?: number | null;
}

function todayYmd(): string {
  const n = new Date();
  const y = n.getFullYear();
  const mo = String(n.getMonth() + 1).padStart(2, "0");
  const da = String(n.getDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

function toYmd(value: string): string {
  return value.slice(0, 10);
}

function sortByOpenedAtDesc<T extends Pick<CierreOperativoRow, "opened_at" | "created_at">>(rows: T[]): T[] {
  return [...rows].sort((a, b) => new Date(getCycleStartIso(b)).getTime() - new Date(getCycleStartIso(a)).getTime());
}

function ymdToLongLabel(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return ymd;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Intl.DateTimeFormat("es-DO", { weekday: "long", year: "numeric", month: "long", day: "numeric" }).format(date);
}

function formatCycleDateTime(iso: string | null | undefined): string {
  if (!iso) return "Pendiente";
  return new Intl.DateTimeFormat("es-DO", { timeZone: "America/Santo_Domingo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(iso));
}

const METODO_ETIQUETA: Record<string, string> = { efectivo: "Efectivo", tarjeta: "Tarjeta", digital: "Digital", transferencia: "Transferencia" };
function etiquetaMetodo(m: string): string { return METODO_ETIQUETA[m] ?? m.charAt(0).toUpperCase() + m.slice(1); }
const RD = (n: number) => "RD$ " + n.toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ITBIS_RATE = 0.18;
const MAX_EFECTIVO_INICIAL = 9999999999.99;

/** Best-effort: push the just-written cycle to Supabase now instead of waiting
 * for the 30s scheduler, so open/close/print reflect in the cloud immediately. */
function triggerImmediateSync(): void {
  try {
    void window.electronAPI?.triggerSync?.();
  } catch {
    /* best-effort; the scheduler will still pick it up */
  }
}


function getCycleStartIso(cycle: Pick<CierreOperativoRow, "opened_at" | "created_at">): string {
  return new Date(cycle.created_at).getTime() < new Date(cycle.opened_at).getTime()
    ? cycle.created_at
    : cycle.opened_at;
}

function getInvoiceCycleIso(invoice: Pick<FacturaRow, "estado" | "created_at" | "pagada_at">): string {
  return invoice.estado === "pagada" && invoice.pagada_at ? invoice.pagada_at : invoice.created_at;
}

function invoiceBelongsToCycle(invoice: FacturaRow, cycle: Pick<CierreOperativoRow, "opened_at" | "created_at" | "closed_at">, endIso = cycle.closed_at): boolean {
  const invoiceCycleAt = new Date(getInvoiceCycleIso(invoice)).getTime();
  const startMs = new Date(getCycleStartIso(cycle)).getTime();
  if (invoiceCycleAt < startMs) return false;
  if (endIso) {
    if (invoiceCycleAt > new Date(endIso).getTime()) return false;
  }
  return true;
}

function rowsOrThrow<T>(result: { data: T[] | null; error: { message: string } | null }): T[] {
  if (result.error) throw new Error(result.error.message);
  return result.data ?? [];
}

export function Cierre() {
  const { tenantId, user, loading: authLoading } = useAuth();
  const { activeSucursalId } = useSucursal();
  const [fecha, setFecha] = useState(todayYmd);
  const [cycles, setCycles] = useState<CierreOperativoRow[]>([]);
  const [facturas, setFacturas] = useState<FacturaRow[]>([]);
  const [gastos, setGastos] = useState<GastoRow[]>([]);
  const [gastoCategorias, setGastoCategorias] = useState<GastoCategoriaRow[]>([]);
  const [consumosAbiertos, setConsumosAbiertos] = useState<ConsumoAbiertoRow[]>([]);
  const [cxcPagos, setCxcPagos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [itbisIncluded, setItbisIncluded] = useState(false);
  const [startingCycle, setStartingCycle] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [printing, setPrinting] = useState(false);
  const [printMsg, setPrintMsg] = useState("");
  const [printWarn, setPrintWarn] = useState(false);
  const [globalHasOpenCycle, setGlobalHasOpenCycle] = useState(false);
  const [showInitialCashModal, setShowInitialCashModal] = useState(false);
  const [initialCashInput, setInitialCashInput] = useState("0");

  const currentCycle = useMemo(() => cycles.find(c => !c.closed_at) ?? cycles[0] ?? null, [cycles]);
  const hasOpenCycle = currentCycle != null && currentCycle.closed_at == null;

  const resumen = useMemo(() => {
    const summary = summarizeCycleSales(facturas, cxcPagos);
    return {
      ...summary,
      porMetodo: summary.porMetodo.map(({ metodo, ...v }) => ({ etiqueta: etiquetaMetodo(metodo), ...v })),
    };
  }, [facturas, cxcPagos]);

  const resumenCuentasAbiertas = useMemo(() => {
    const subtotal = consumosAbiertos.reduce((s, r) => s + Number(r.subtotal), 0);
    const estimate = calculateInvoiceTotals({ subtotal, itbisRate: ITBIS_RATE, propinaEnabled: false, itbisIncluded });
    const mesaMap = new Map<number, number>();
    for (const r of consumosAbiertos) { const mn = Number(r.mesa_numero) || 0; mesaMap.set(mn, (mesaMap.get(mn) ?? 0) + Number(r.subtotal)); }
    return { lineas: consumosAbiertos.length, mesasDistintas: mesaMap.size, subtotal: estimate.subtotal, itbisEst: estimate.itbis, totalEst: estimate.total, porMesa: [...mesaMap.entries()].map(([mesa, st]) => ({ mesa, subtotal: st })).sort((a, b) => b.subtotal - a.subtotal) };
  }, [consumosAbiertos, itbisIncluded]);

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    void loadTenantBillingSettings(tenantId).then((settings) => {
      if (!cancelled) setItbisIncluded(settings?.itbisIncluded ?? false);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [tenantId]);

  const categoriaGastoPorId = useMemo(() => new Map(gastoCategorias.map((cat) => [cat.id, cat.nombre])), [gastoCategorias]);

  const resumenGastos = useMemo(() => {
    const total = gastos.reduce((s, gasto) => s + Number(gasto.monto), 0);
    const efectivo = sumCashExpenses(gastos);
    const porCategoriaMap = new Map<string, { etiqueta: string; cantidad: number; total: number }>();
    for (const gasto of gastos) {
      const etiqueta = gasto.category_id ? categoriaGastoPorId.get(gasto.category_id) ?? "Sin categoría" : "Sin categoría";
      const cur = porCategoriaMap.get(etiqueta) ?? { etiqueta, cantidad: 0, total: 0 };
      cur.cantidad += 1;
      cur.total += Number(gasto.monto);
      porCategoriaMap.set(etiqueta, cur);
    }
    return {
      total,
      efectivo,
      cantidad: gastos.length,
      neto: resumen.totalPagado - total,
      porCategoria: [...porCategoriaMap.values()].sort((a, b) => b.total - a.total),
    };
  }, [gastos, categoriaGastoPorId, resumen.totalPagado]);

  const efectivoInicial = Number(currentCycle?.efectivo_inicial ?? 0);
  const efectivoVentas = resumen.porMetodo.find((m) => m.etiqueta === "Efectivo")?.total ?? 0;
  const cajaEsperada = calculateExpectedCashDrawer({
    efectivoInicial,
    efectivoVentas,
    efectivoGastos: resumenGastos.efectivo,
  });

  const cargar = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent ?? false;
    if (!tenantId || !activeSucursalId) {
      setCycles((prev) => (prev.length === 0 ? prev : []));
      setFacturas((prev) => (prev.length === 0 ? prev : []));
      setGastos((prev) => (prev.length === 0 ? prev : []));
      setGastoCategorias((prev) => (prev.length === 0 ? prev : []));
      setConsumosAbiertos((prev) => (prev.length === 0 ? prev : []));
      if (!silent) setLoading(false);
      return;
    }
    if (!silent) {
      setLoading(true);
      setLoadError("");
    }
    try {
      const [useLocalCiclos, useLocalConsumos, useLocalCategorias] = await Promise.all([
        shouldReadLocalFirst(tenantId, ["cierres_operativos"]),
        shouldReadLocalFirst(tenantId, ["consumos"]),
        shouldReadLocalFirst(tenantId, ["gasto_categorias"]),
      ]);

      const [cyclesAll, consAll, openGlobal, categoriasData] = await Promise.all([
        useLocalCiclos
          ? (readLocalCierres(tenantId, { sucursalId: activeSucursalId || undefined }) as unknown as Promise<CierreOperativoRow[]>)
          : supabase.from("cierres_operativos").select("*").eq("tenant_id", tenantId).or(activeSucursalId ? `sucursal_id.eq.${activeSucursalId},sucursal_id.is.null` : `sucursal_id.is.null`).eq("business_day", toYmd(fecha)).order("cycle_number", { ascending: false }).then(r => ({ data: r.data, error: r.error })),
        useLocalConsumos
          ? readLocalConsumos(tenantId, { sucursalId: activeSucursalId || undefined, unpaidOnly: true }).then(rows => rows.filter(c => c.sucursal_id === activeSucursalId || !c.sucursal_id) as unknown as ConsumoAbiertoRow[])
          : supabase.from("consumos").select("mesa_numero, subtotal, estado, created_at").eq("tenant_id", tenantId).or(activeSucursalId ? `sucursal_id.eq.${activeSucursalId},sucursal_id.is.null` : `sucursal_id.is.null`).neq("estado", "pagado").then(r => ({ data: r.data, error: r.error })),
        useLocalCiclos
          ? (readLocalCierres(tenantId, { sucursalId: activeSucursalId || undefined }) as unknown as Promise<CierreOperativoRow[]>)
          : supabase.from("cierres_operativos").select("*").eq("tenant_id", tenantId).or(activeSucursalId ? `sucursal_id.eq.${activeSucursalId},sucursal_id.is.null` : `sucursal_id.is.null`).is("closed_at", null).order("opened_at", { ascending: false }).limit(1).then(r => ({ data: r.data, error: r.error })),
        useLocalCategorias
          ? readLocalExpenseCategories(tenantId, { sucursalId: activeSucursalId || undefined })
          : supabase.from("gasto_categorias").select("id, nombre").eq("tenant_id", tenantId).or(activeSucursalId ? `sucursal_id.eq.${activeSucursalId},sucursal_id.is.null` : `sucursal_id.is.null`).then(r => ({ data: r.data, error: r.error })),
      ]);

      if (!useLocalCiclos && (cyclesAll as any).error) {
        if (!silent) {
          setLoadError((cyclesAll as any).error.message);
          setLoading(false);
        } else {
          console.error("[Cierre] silent refresh cycles error:", (cyclesAll as any).error);
        }
        return;
      }
      if (!useLocalCategorias && (categoriasData as any).error) {
        if (!silent) {
          setLoadError((categoriasData as any).error.message);
          setLoading(false);
        } else {
          console.error("[Cierre] silent refresh categories error:", (categoriasData as any).error);
        }
        return;
      }

      const cycleRowsArray = (useLocalCiclos ? cyclesAll : (cyclesAll as any).data ?? []) as CierreOperativoRow[];
      const openGlobalArray = (useLocalCiclos ? openGlobal : (openGlobal as any).data ?? []) as CierreOperativoRow[];
      const consAllArray = (useLocalConsumos ? consAll : (consAll as any).data ?? []) as ConsumoAbiertoRow[];
      const categoriasArray = (useLocalCategorias ? categoriasData : (categoriasData as any).data ?? []) as GastoCategoriaRow[];

      setGastoCategorias((prev) => (areCierreRowsEqual(prev, categoriasArray) ? prev : categoriasArray));

      const openCycle = sortByOpenedAtDesc(openGlobalArray.filter(c => !c.closed_at))[0] ?? null;
      const cycleRows = cycleRowsArray.filter(c => toYmd(c.business_day) === toYmd(fecha)).sort((a, b) => b.cycle_number - a.cycle_number);
      const visibleCycleRows = openCycle && !cycleRows.some(c => c.id === openCycle.id)
        ? [openCycle, ...cycleRows]
        : cycleRows;
      setCycles((prev) => (areCierreRowsEqual(prev, visibleCycleRows) ? prev : visibleCycleRows));
      if (openCycle && toYmd(openCycle.business_day) !== toYmd(fecha)) {
        setFecha(toYmd(openCycle.business_day));
      }
      const sel = openCycle ?? cycleRows[0] ?? null;

      if (sel) {
        const [factData, gastosData, cxcData] = await Promise.all([
          shouldReadLocalFirst(tenantId, ["facturas"]).then(async (useLocal) => {
            if (useLocal) {
              const invs = await readLocalInvoices(tenantId, { sucursalId: activeSucursalId || undefined });
              return invs as unknown as FacturaRow[];
            }
            const cycleStartMs = new Date(getCycleStartIso(sel)).getTime();
            const minCreatedAt = new Date(cycleStartMs - 12 * 60 * 60 * 1000).toISOString();
            let query = supabase.from("facturas").select("*").eq("tenant_id", tenantId).gte("created_at", minCreatedAt);
            if (activeSucursalId) {
              query = query.or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`);
            } else {
              query = query.is("sucursal_id", null);
            }
            if (sel.closed_at) {
              const maxCreatedAt = new Date(new Date(sel.closed_at).getTime() + 12 * 60 * 60 * 1000).toISOString();
              query = query.lte("created_at", maxCreatedAt);
            }
            return query.order("created_at", { ascending: false }).then(r => r.data ?? []);
          }),
          (async () => {
            if (window.electronAPI?.listExpenses || await shouldReadLocalFirst(tenantId, ["gastos"])) {
              return readLocalExpenses(tenantId, { sucursalId: activeSucursalId || undefined, cycleId: sel.id });
            }
            return activeSucursalId
              ? supabase.from("gastos").select("id, category_id, cycle_id, descripcion, proveedor, monto, metodo_pago, fecha_gasto").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`).eq("cycle_id", sel.id).order("fecha_gasto", { ascending: true }).then(r => r.data ?? [])
              : supabase.from("gastos").select("id, category_id, cycle_id, descripcion, proveedor, monto, metodo_pago, fecha_gasto").eq("tenant_id", tenantId).is("sucursal_id", null).eq("cycle_id", sel.id).order("fecha_gasto", { ascending: true }).then(r => r.data ?? []);
          })(),
          (async () => {
            // SQLite-first union (desktop) so cobros written to SQLite are counted;
            // falls back to the IndexedDB mirror, then the cloud on web.
            if (window.electronAPI?.listCxcPagos || await shouldReadLocalFirst(tenantId, ["cxc_pagos"])) {
              const ps = await readLocalCxcPagos(tenantId, { sucursalId: activeSucursalId || undefined });
              return ps.filter(p => p.cycle_id === sel.id);
            }
            return activeSucursalId
              ? supabase.from("cxc_pagos").select("*").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`).eq("cycle_id", sel.id).then(r => r.data ?? [])
              : supabase.from("cxc_pagos").select("*").eq("tenant_id", tenantId).is("sucursal_id", null).eq("cycle_id", sel.id).then(r => r.data ?? []);
          })(),
        ]);

        const allFacturas = (factData as FacturaRow[] | null) ?? [];
        const nextFacturas = allFacturas.filter((invoice) => invoiceBelongsToCycle(invoice, sel));
        const nextGastos = (gastosData as GastoRow[]) ?? [];
        const nextCxc = (cxcData as any[]) ?? [];

        setFacturas((prev) => (areCierreRowsEqual(prev, nextFacturas) ? prev : nextFacturas));
        setGastos((prev) => (areCierreRowsEqual(prev, nextGastos) ? prev : nextGastos));
        setCxcPagos((prev) => (areCierreRowsEqual(prev, nextCxc) ? prev : nextCxc));
      } else {
        setFacturas((prev) => (prev.length === 0 ? prev : []));
        setGastos((prev) => (prev.length === 0 ? prev : []));
        setCxcPagos((prev) => (prev.length === 0 ? prev : []));
      }

      const consumosAbiertosData = consAllArray.filter(c => c.estado !== "pagado");
      let nextConsumos: ConsumoAbiertoRow[] = [];
      if (sel) {
        if (sel.closed_at == null) {
          // Ciclo abierto: mostramos todos los consumos pendientes activos de la sucursal
          nextConsumos = consumosAbiertosData;
        } else {
          // Ciclo cerrado: filtramos retroactivamente los consumos pendientes cuya fecha de creación caiga dentro del rango del ciclo cerrado
          const startMs = new Date(getCycleStartIso(sel)).getTime();
          const endMs = new Date(sel.closed_at).getTime();
          nextConsumos = consumosAbiertosData.filter(c => {
            const createdIso = (c as any).created_at;
            if (!createdIso) return false;
            const cAt = new Date(createdIso).getTime();
            return cAt >= startMs && cAt <= endMs;
          });
        }
      }
      setConsumosAbiertos((prev) => (areCierreRowsEqual(prev, nextConsumos) ? prev : nextConsumos));

      const hasOpen = !!openCycle;
      setGlobalHasOpenCycle((prev) => (prev === hasOpen ? prev : hasOpen));
    } catch (err) {
      if (!silent) {
        setLoadError(err instanceof Error ? err.message : "Error cargando datos");
      } else {
        console.error("[Cierre] silent refresh failed:", err);
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, [tenantId, fecha, activeSucursalId]);

  useEffect(() => {
    if (authLoading || !tenantId || !activeSucursalId) return;
    shouldReadLocalFirst(tenantId, ["cierres_operativos"]).then(useLocal => {
      if (useLocal) {
        return readLocalCierres(tenantId, { sucursalId: activeSucursalId }).then(rows =>
          sortByOpenedAtDesc((rows as unknown as CierreOperativoRow[]).filter(c => !c.closed_at))
        );
      }
      return supabase
        .from("cierres_operativos")
        .select("business_day")
        .eq("tenant_id", tenantId)
        .or(activeSucursalId ? `sucursal_id.eq.${activeSucursalId},sucursal_id.is.null` : `sucursal_id.is.null`)
        .is("closed_at", null)
        .order("opened_at", { ascending: false })
        .limit(1)
        .maybeSingle()
        .then(r => r.data ? [r.data] : []);
    }).then((rows: any) => {
      if (rows?.[0]?.business_day) {
        setFecha(toYmd(rows[0].business_day));
      }
    }).catch(() => {});
  }, [authLoading, tenantId, activeSucursalId]);

  useEffect(() => {
    if (!authLoading) void cargar();
  }, [authLoading, cargar]);

  useEffect(() => {
    const onMirrorUpdated = () => {
      void cargar({ silent: true });
    };
    window.addEventListener("local-mirror-updated", onMirrorUpdated);
    const unbind = window.electronAPI?.onLocalDataUpdated?.((payload) => {
      const updatedTenantId = typeof payload === "string" ? payload : payload?.tenantId;
      const tables = typeof payload === "string" ? undefined : payload?.tables;

      if (!updatedTenantId || updatedTenantId === tenantId) {
        if (isTableRelevantForCierre(tables)) {
          void cargar({ silent: true });
        }
      }
    });
    return () => {
      window.removeEventListener("local-mirror-updated", onMirrorUpdated);
      unbind?.();
    };
  }, [cargar, tenantId]);

  async function handleStartCycle(efectivoInicial: number) {
    if (!tenantId || !activeSucursalId || globalHasOpenCycle) return;
    setStartingCycle(true); setPrintMsg(""); setPrintWarn(false);
    try {
      const useLocalCiclos = await shouldReadLocalFirst(tenantId, ["cierres_operativos"]);

      if (useLocalCiclos) {
        const allCycles = (await readLocalCierres(tenantId, { sucursalId: activeSucursalId })) as unknown as CierreOperativoRow[];
        const openCycle = sortByOpenedAtDesc(allCycles.filter(c => !c.closed_at))[0] ?? null;
        if (openCycle) {
          setFecha(toYmd(openCycle.business_day));
          setPrintMsg(`Ya existe un ciclo abierto (#${openCycle.cycle_number}). No voy a crear otro.`);
          await cargar();
          setStartingCycle(false);
          return;
        }
      } else {
        const { data: openCycles, error: openError } = await supabase
          .from("cierres_operativos")
          .select("id, business_day, cycle_number, opened_at, closed_at, printed_at, created_at")
          .eq("tenant_id", tenantId)
          .eq("sucursal_id", activeSucursalId)
          .is("closed_at", null)
          .order("opened_at", { ascending: false })
          .limit(1);
        if (openError) throw new Error(openError.message);
        const openCycle = ((openCycles as CierreOperativoRow[] | null) ?? [])[0] ?? null;
        if (openCycle) {
          setFecha(toYmd(openCycle.business_day));
          setPrintMsg(`Ya existe un ciclo abierto (#${openCycle.cycle_number}). No voy a crear otro.`);
          await cargar();
          setStartingCycle(false);
          return;
        }
      }

      // The next cycle number must never come from a possibly-stale local
      // mirror alone: a device behind the cloud (e.g. mirror stuck at 103 while
      // the cloud is at 105) would recompute an existing number and create a
      // duplicate cycle. Derive it from the authoritative max of BOTH the local
      // mirror and the cloud when reachable, falling back to whichever source
      // is available offline.
      let localMax = 0;
      try {
        const allCycles = (await readLocalCierres(tenantId)) as unknown as CierreOperativoRow[];
        localMax = allCycles.reduce((m, c) => Math.max(m, c.cycle_number ?? 0), 0);
      } catch {
        // Local sources unavailable (e.g. web runtime): rely on the cloud max.
      }

      let cloudMax = 0;
      try {
        const { data: latest, error: latestError } = await supabase
          .from("cierres_operativos")
          .select("cycle_number")
          .eq("tenant_id", tenantId)
          .order("cycle_number", { ascending: false })
          .limit(1)
          .maybeSingle();
        if (!latestError) {
          cloudMax = Number((latest as { cycle_number?: number } | null)?.cycle_number ?? 0);
        }
      } catch {
        // Offline or cloud unreachable: the local mirror max is the best source.
      }

      const num = Math.max(localMax, cloudMax) + 1;

      const localCycleId = crypto.randomUUID();
      const openedAtIso = new Date().toISOString();
      const businessDay = todayYmd();

      // Single-engine write: SQLite on desktop (source of truth + Supabase
      // creator), IndexedDB on web. Writing both engines is what produced
      // duplicate/ghost cycles, so cierresWrites keeps every open on one engine.
      await writeCycleOpen({
        tenantId,
        sucursalId: activeSucursalId,
        cycleId: localCycleId,
        cycleNumber: num,
        businessDay,
        openedAtIso,
        efectivoInicial,
        openedByAuthUserId: user?.id ?? null,
      });

      setFecha(businessDay);
      setPrintMsg(`Ciclo #${num} iniciado.`);
      triggerImmediateSync();
      await cargar();
    } catch (error) {
      setPrintMsg(error instanceof Error ? error.message : "No se pudo iniciar el ciclo.");
    }
    setStartingCycle(false);
  }

  function requestStartCycle() {
    if (startingCycle || globalHasOpenCycle) return;
    setInitialCashInput("0");
    setShowInitialCashModal(true);
  }

  function confirmStartCycle() {
    const amount = Number(initialCashInput.replace(",", "."));
    if (!Number.isFinite(amount) || amount < 0 || amount > MAX_EFECTIVO_INICIAL) {
      setPrintMsg(`El efectivo inicial debe ser un monto válido entre ${RD(0)} y ${RD(MAX_EFECTIVO_INICIAL)}.`);
      return;
    }
    setShowInitialCashModal(false);
    void handleStartCycle(amount);
  }

  async function handleCerrarCiclo() {
    if (!tenantId || !currentCycle || currentCycle.closed_at) return;
    setPrinting(true); setPrintMsg(""); setPrintWarn(false);

    const guard = await runCierreCloseGuard(currentCycle.id);
    if (guard.action === "stop") {
      setPrinting(false);
      if (guard.reload) {
        setPrintMsg(guard.message);
        await cargar();
        return;
      }
      setPrintWarn(true);
      setPrintMsg(guard.message);
      return;
    }

    // Validación inteligente de mesas/consumos pendientes de cobro antes de cerrar el ciclo
    const isOnline = navigator.onLine;
    const cloudAvailable = isDesktopRuntime() ? await isCloudAvailableForDesktop() : isOnline;

    let pend: any[] = [];
    try {
      if (isDesktopRuntime()) {
        triggerImmediateSync();
        const localUnpaid = await readLocalConsumos(tenantId, { sucursalId: activeSucursalId, unpaidOnly: true });
        const localPendingRows = localUnpaid.filter(
          (c) => (!c.sucursal_id || c.sucursal_id === activeSucursalId || c.sucursal_id === "main-process-default") && c.estado !== "pagado"
        );

        if (cloudAvailable) {
          const res = await supabase
            .from("consumos")
            .select("id, sucursal_id, estado")
            .eq("tenant_id", tenantId)
            .neq("estado", "pagado");
          if (!res.error && res.data) {
            const localAll = await readLocalConsumos(tenantId, { sucursalId: activeSucursalId });
            const localPaidIds = new Set(localAll.filter((c) => c.estado === "pagado").map((c) => String(c.id)));
            const cloudPending = (res.data as any[]).filter(
              (c) => (c.sucursal_id === activeSucursalId || !c.sucursal_id) && !localPaidIds.has(String(c.id))
            );
            pend = [...localPendingRows, ...cloudPending.filter((c) => !localPendingRows.some((lp) => String(lp.id) === String(c.id)))];
          } else {
            pend = localPendingRows;
          }
        } else {
          pend = localPendingRows;
        }
      } else if (cloudAvailable) {
        // VPS ONLINE: Consultamos de manera obligatoria y en tiempo real directamente al servidor
        // para enterarnos instantáneamente de cualquier comanda agregada por los meseros desde la versión web.
        const res = await supabase
          .from("consumos")
          .select("id, sucursal_id, estado")
          .eq("tenant_id", tenantId)
          .neq("estado", "pagado");
        
        if (res.error) throw new Error(res.error.message);
        
        // Filtramos para la sucursal de esta caja (o si sucursal_id es nulo)
        pend = (res.data ?? []).filter((c: any) => c.sucursal_id === activeSucursalId || !c.sucursal_id);
      } else {
        const allConsumos = await readLocalConsumos(tenantId, { sucursalId: activeSucursalId || undefined, unpaidOnly: true });
        pend = allConsumos.filter(
          c => c.estado !== "pagado" && (c.sucursal_id === activeSucursalId || !c.sucursal_id)
        );
      }
    } catch (err) {
      console.error("Error validando consumos pendientes:", err);
      const allConsumos = await readLocalConsumos(tenantId, { sucursalId: activeSucursalId || undefined, unpaidOnly: true });
      pend = allConsumos.filter(
        c => c.estado !== "pagado" && (c.sucursal_id === activeSucursalId || !c.sucursal_id)
      );
    }

    if (pend.length) {
      setPrintMsg(`No se puede cerrar el ciclo: tenés ${pend.length} consumo(s) pendiente(s) por cobrar en las mesas.`);
      setPrinting(false);
      return;
    }

    const useLocalFacturas = await shouldReadLocalFirst(tenantId, ["facturas"]);
    const useLocalGastos = Boolean(window.electronAPI?.listExpenses) || await shouldReadLocalFirst(tenantId, ["gastos"]);
    const useLocalTenants = await shouldReadLocalFirst(tenantId, ["tenants"]);
    const useLocalCxc = Boolean(window.electronAPI?.listCxcPagos) || await shouldReadLocalFirst(tenantId, ["cxc_pagos"]);
    const now = new Date().toISOString();

    const loadCycleRows = () => Promise.all([
      useLocalFacturas
        ? readLocalInvoices(tenantId, { sucursalId: activeSucursalId || undefined }).then(fs => fs as unknown as FacturaRow[])
        : fetchCloudInvoicesForCycle<FacturaRow>(supabase, tenantId, activeSucursalId, getCycleStartIso(currentCycle)),
      useLocalGastos
        ? readLocalExpenses(tenantId, { sucursalId: activeSucursalId || undefined, cycleId: currentCycle.id })
        : supabase.from("gastos").select("id, category_id, cycle_id, descripcion, proveedor, monto, metodo_pago, fecha_gasto").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`).eq("cycle_id", currentCycle.id).order("fecha_gasto", { ascending: true }).then(rowsOrThrow),
      useLocalCxc
        ? readLocalCxcPagos(tenantId, { sucursalId: activeSucursalId || undefined }).then(ps => ps.filter(p => p.cycle_id === currentCycle.id))
        : supabase.from("cxc_pagos").select("*").eq("tenant_id", tenantId).or(`sucursal_id.eq.${activeSucursalId},sucursal_id.is.null`).eq("cycle_id", currentCycle.id).then(rowsOrThrow),
    ]);
    let cycleRows: Awaited<ReturnType<typeof loadCycleRows>>;
    try {
      cycleRows = await loadCycleRows();
    } catch (err) {
      // Never close on missing data: an empty result would discard a cycle that did have sales.
      console.error("Error cargando los datos del ciclo:", err);
      setPrintMsg("No se cerró el ciclo: no se pudieron cargar todas las ventas. Revisa la conexión e inténtalo de nuevo.");
      setPrinting(false);
      return;
    }
    const [facturasAll, gastosAll, cxcAll] = cycleRows;

    const facturasCiclo = ((facturasAll as FacturaRow[]) ?? []).filter((invoice) => invoiceBelongsToCycle(invoice, currentCycle, now));
    const gastosCiclo = (gastosAll as GastoRow[]) ?? [];
    const cxcCiclo = (cxcAll as any[]) ?? [];
    const totalGastosCiclo = gastosCiclo.reduce((s, gasto) => s + Number(gasto.monto), 0);
    const totalGastosEfectivoCiclo = sumCashExpenses(gastosCiclo);
    const pag = facturasCiclo.filter((f: any) => f.estado === "pagada");

    if (pag.length === 0 && cxcCiclo.length === 0) {
      await writeCycleDiscard({ tenantId, cycleId: currentCycle.id });
      setPrintMsg(`Ciclo #${currentCycle.cycle_number} descartado porque no tuvo ventas. Puedes iniciarlo de nuevo.`);
      triggerImmediateSync();
      setPrinting(false);
      await cargar();
      return;
    }

    // Single-engine write (see cycle open): the cycle's whole lifecycle stays on
    // one engine to avoid the double cloud push that caused ghost/duplicate cycles.
    await writeCycleClose({ tenantId, cycleId: currentCycle.id, closedAtIso: now, closedByAuthUserId: user?.id ?? null, sucursalId: activeSucursalId || null });
    triggerImmediateSync();
    setPrintMsg("Ciclo cerrado.");

    let tenantData: any = null;
    if (useLocalTenants) {
      const allTenants = await readLocalMirror<any>(tenantId, "tenants");
      tenantData = allTenants.find((t: any) => t.id === tenantId) ?? null;
    } else {
      const tenantRes = await supabase.from("tenants").select("nombre_negocio, rnc, direccion, telefono, logo_url, logo_size_px, logo_offset_x, logo_offset_y").eq("id", tenantId).maybeSingle();
      tenantData = tenantRes.data;
    }

    if (tenantData) {
      const cxcCiclo = (cxcAll as any[]) ?? [];
      const totalCxcCiclo = cxcCiclo.reduce((s, p) => s + Number(p.monto), 0);
      const totalPag = pag.reduce((s: number, f: any) => s + Number(f.total), 0) + totalCxcCiclo;

      const metMap = new Map<string, any>();
      for (const f of pag) { const k = f.metodo_pago || "otro"; const cur = metMap.get(k) ?? { etiqueta: etiquetaMetodo(k), cantidad: 0, total: 0 }; cur.cantidad++; cur.total += Number(f.total); metMap.set(k, cur); }
      for (const p of cxcCiclo) { const k = p.metodo_pago || "otro"; const cur = metMap.get(k) ?? { etiqueta: etiquetaMetodo(k), cantidad: 0, total: 0 }; cur.cantidad++; cur.total += Number(p.monto); metMap.set(k, cur); }

      const { paperWidthMm } = getThermalPrintSettings();
      const html = buildCierreDiaReceiptHtml(tenantData as any, {
        fechaOperacion: ymdToLongLabel(fecha), cicloNumero: currentCycle.cycle_number, generadoEn: formatCycleDateTime(now), generadoAtIso: now, abiertoAtIso: getCycleStartIso(currentCycle), cerradoAtIso: now,
        facturasPagadas: facturasCiclo.length,
        totalPagado: totalPag, subtotalPagado: facturasCiclo.reduce((s: number, f: any) => s + Number(f.subtotal), 0), itbisPagado: facturasCiclo.reduce((s: number, f: any) => s + Number(f.itbis), 0), propinaPagado: facturasCiclo.reduce((s: number, f: any) => s + Number(f.propina ?? 0), 0),
        porMetodo: [...metMap.values()].sort((a, b) => b.total - a.total),
        gastosTotal: totalGastosCiclo, gastosCantidad: gastosCiclo.length, netoOperativo: totalPag - totalGastosCiclo,
        efectivoInicial: Number(currentCycle.efectivo_inicial ?? 0),
        cajaEsperada: calculateExpectedCashDrawer({
          efectivoInicial: Number(currentCycle.efectivo_inicial ?? 0),
          efectivoVentas: [...metMap.values()].find((m: any) => m.etiqueta === "Efectivo")?.total ?? 0,
          efectivoGastos: totalGastosEfectivoCiclo,
        }),
      }, paperWidthMm);
      const res = await printThermalHtml(html, { printType: "sales" });
      if (res.ok) {
        await writeCyclePrinted({ tenantId, cycleId: currentCycle.id, printedAtIso: now });
        triggerImmediateSync();
        setPrintMsg("Ciclo cerrado e impreso.");
      } else {
        // The cycle IS closed; only the Z print did not complete (cancelled at the
        // dialog, no printer, or a driver error). Say so explicitly — printed_at
        // stays NULL on purpose, and silence would look like a sync failure.
        setPrintWarn(true);
        setPrintMsg(`Ciclo cerrado, pero la impresión NO se completó${res.error ? `: ${res.error}` : " (cancelada o sin impresora)"}. El ciclo quedó sin marcar como impreso; podés reimprimir el reporte Z.`);
      }
    }
    setPrinting(false); await cargar();
  }

  if (authLoading || loading) return <div className="flex-1 flex items-center justify-center font-['Space_Grotesk'] text-muted-foreground">Cargando cierre...</div>;

  return (
    <div className="flex-1 p-4 sm:p-10 bg-background transition-colors duration-300 overflow-y-auto">
      <div className="max-w-[1000px] mx-auto flex flex-col gap-8">
        <div className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-10 shadow-sm">
           <span className="text-primary text-[11px] font-bold uppercase tracking-[0.2em] mb-2 block">Operaciones</span>
           <h1 className="font-['Space_Grotesk'] text-3xl sm:text-4xl font-bold text-foreground mb-4">Cierre de Caja</h1>
           <p className="text-muted-foreground text-sm max-w-2xl leading-relaxed">Controla los ciclos operativos de tu negocio. Asegúrate de cobrar todas las mesas antes de realizar el cierre final e imprimir el reporte Z.</p>
        </div>

        <div className="bg-card/50 backdrop-blur-[6px] rounded-2xl border border-black/10 dark:border-white/5 p-5 flex flex-wrap items-end gap-5 justify-between shadow-sm">
           <div className="flex flex-wrap gap-4 items-end">
              <div className="flex flex-col gap-1.5"><label className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Día Operativo</label>
                <DatePicker
                  value={fecha}
                  onChange={(val) => setFecha(val)}
                  placeholder="Día Operativo"
                  className="bg-muted rounded-xl border border-black/10 dark:border-white/10 px-4 py-2.5 font-['Inter'] text-foreground h-[42px] min-w-[170px]"
                />
              </div>
              <button onClick={() => void cargar()} className="bg-muted text-foreground px-6 py-2.5 rounded-xl font-bold uppercase text-[11px] tracking-widest border border-border hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer">Actualizar</button>
           </div>
           <div className="flex gap-3">
               <button onClick={requestStartCycle} disabled={startingCycle || globalHasOpenCycle} className="bg-muted text-white border border-primary/20 rounded-xl px-6 py-2.5 font-bold uppercase text-[11px] tracking-widest hover:bg-primary/5 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer">Iniciar Ciclo</button>
              <button onClick={handleCerrarCiclo} disabled={printing || !hasOpenCycle} className="bg-primary text-primary-foreground shadow-lg rounded-xl px-8 py-2.5 font-bold uppercase text-[11px] tracking-widest hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer border-none">Cerrar & Imprimir</button>
           </div>
        </div>

        {(loadError || printMsg) && (
           <div className={`p-4 rounded-xl border ${loadError ? 'bg-destructive/10 border-destructive/20 text-destructive' : printWarn ? 'bg-amber-500/10 border-amber-500/20 text-amber-600 dark:text-amber-400' : 'bg-green-500/10 border-green-500/20 text-green-600 dark:text-green-400'} text-sm font-medium animate-in fade-in slide-in-from-top-2`}>{loadError || printMsg}</div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-6">
           <div className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-8 shadow-sm flex flex-col gap-6">
              <div className="flex justify-between items-start">
                 <div><div className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest mb-1">{ymdToLongLabel(fecha)}</div><h2 className="font-['Space_Grotesk'] text-2xl font-bold text-foreground">{currentCycle ? `Ciclo #${currentCycle.cycle_number}` : "Sin ciclos activos"}</h2></div>
                 {currentCycle && <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest ${currentCycle.closed_at ? 'bg-muted text-muted-foreground' : 'bg-green-500/10 text-green-600 dark:text-green-400 animate-pulse'}`}>{currentCycle.closed_at ? "Cerrado" : "Abierto / En curso"}</span>}
              </div>
              {currentCycle ? (
                 <div className="grid grid-cols-2 gap-4">
                    <div className="bg-muted/30 p-4 rounded-xl border border-black/5 dark:border-white/5"><div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Apertura</div><div className="text-foreground font-medium">{formatCycleDateTime(currentCycle.opened_at)}</div></div>
                    <div className="bg-muted/30 p-4 rounded-xl border border-black/5 dark:border-white/5"><div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Cierre</div><div className="text-foreground font-medium">{formatCycleDateTime(currentCycle.closed_at)}</div></div>
                 </div>
              ) : <p className="text-muted-foreground text-sm py-10 text-center">Inicia un ciclo para registrar ventas hoy.</p>}
           </div>

           <div className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-8 shadow-sm flex flex-col gap-4">
              <h2 className="font-['Space_Grotesk'] text-lg font-bold text-foreground">Historial del día</h2>
              <div className="space-y-3 overflow-y-auto max-h-[300px] pr-2">
                 {cycles.length ? cycles.map(c => (
                    <div key={c.id} className="p-4 rounded-xl border border-black/5 dark:border-white/10 bg-muted/20 hover:bg-muted/40 transition-colors">
                       <div className="flex justify-between font-bold text-foreground text-sm mb-1"><span>Ciclo #{c.cycle_number}</span><span className="text-[10px] uppercase text-muted-foreground">{c.closed_at ? "Cerrado" : "Activo"}</span></div>
                       <div className="text-[11px] text-muted-foreground">Inició: {formatCycleDateTime(c.opened_at)}</div>
                    </div>
                 )) : <p className="text-muted-foreground text-xs italic py-4">No hay cierres previos hoy.</p>}
              </div>
           </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-7 gap-4">
            {[
              { label: "Total Cobrado", val: RD(resumen.totalPagado), color: "text-green-600 dark:text-green-400" },
              { label: "Facturas", val: resumen.facturas.length, color: "text-foreground" },
               { label: "Gastos", val: RD(resumenGastos.total), color: "text-primary" },
              { label: "Propina legal", val: RD(resumen.propinaPagado), color: "text-foreground" },
              { label: "Neto", val: RD(resumenGastos.neto), color: resumenGastos.neto >= 0 ? "text-green-600 dark:text-green-400" : "text-destructive" },
              { label: "Efectivo inicial", val: RD(efectivoInicial), color: "text-foreground" },
              { label: "Caja esperada", val: RD(cajaEsperada), color: cajaEsperada >= 0 ? "text-green-600 dark:text-green-400" : "text-destructive" }
            ].map((st, i) => (
             <div key={i} className="bg-card rounded-[20px] border border-black/10 dark:border-white/5 p-5 shadow-sm">
                <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest mb-2">{st.label}</div>
                <div className={`font-['Space_Grotesk'] text-xl font-bold ${st.color}`}>{st.val}</div>
             </div>
           ))}
        </div>

        {showInitialCashModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div role="dialog" aria-modal="true" aria-labelledby="initial-cash-title" className="w-full max-w-lg rounded-[28px] border border-white/10 bg-card p-8 shadow-2xl">
              <h2 id="initial-cash-title" className="font-['Space_Grotesk'] text-3xl font-bold text-foreground mb-3">Efectivo inicial en caja</h2>
              <p className="text-sm text-muted-foreground mb-6">Indica con cuánto efectivo físico inicia la caja chica. Puedes dejarlo en 0.</p>
              <label className="block text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2">Monto inicial</label>
              <input autoFocus type="number" min="0" max={MAX_EFECTIVO_INICIAL} step="0.01" inputMode="decimal" value={initialCashInput} onChange={(e) => setInitialCashInput(e.target.value)} className="w-full rounded-2xl border border-border bg-background px-5 py-4 text-2xl font-bold text-foreground outline-none focus:border-primary" />
              <div className="mt-8 flex gap-3 justify-end">
                <button type="button" onClick={() => setShowInitialCashModal(false)} className="rounded-xl border border-border bg-muted px-5 py-3 text-xs font-bold uppercase tracking-widest text-foreground cursor-pointer">Cancelar</button>
                <button type="button" onClick={confirmStartCycle} disabled={startingCycle} className="rounded-xl border-none bg-primary px-6 py-3 text-xs font-bold uppercase tracking-widest text-primary-foreground cursor-pointer disabled:opacity-50">Iniciar ciclo</button>
              </div>
            </div>
          </div>
        )}

        <div className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-8 shadow-sm">
           <h2 className="font-['Space_Grotesk'] text-xl font-bold text-foreground mb-4">Gastos del ciclo</h2>
           {resumenGastos.cantidad ? (
             <div className="space-y-4">
               <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                 <div className="bg-primary/5 border border-primary/20 p-4 rounded-xl"><div className="text-[10px] font-bold text-primary uppercase mb-1">Total gastos</div><div className="text-primary font-bold text-lg">{RD(resumenGastos.total)}</div></div>
                 <div className="bg-muted/50 p-4 rounded-xl border border-border"><div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Registros</div><div className="text-foreground font-bold text-lg">{resumenGastos.cantidad}</div></div>
                 <div className="bg-muted/50 p-4 rounded-xl border border-border"><div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Neto operativo</div><div className={`font-bold text-lg ${resumenGastos.neto >= 0 ? "text-green-600 dark:text-green-400" : "text-destructive"}`}>{RD(resumenGastos.neto)}</div></div>
               </div>
               <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                 {resumenGastos.porCategoria.map(cat => (
                   <div key={cat.etiqueta} className="p-3 rounded-xl border border-black/5 dark:border-white/5 bg-muted/20 flex justify-between items-center">
                     <span className="text-xs font-bold text-foreground">{cat.etiqueta} · {cat.cantidad}</span>
                     <span className="text-xs text-primary font-bold tabular-nums">{RD(cat.total)}</span>
                   </div>
                 ))}
               </div>
             </div>
           ) : <p className="text-muted-foreground font-medium py-4">No hay gastos registrados para este ciclo.</p>}
        </div>

        <div className="bg-card rounded-[24px] border border-black/10 dark:border-white/10 p-6 sm:p-8 shadow-sm">
           <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
              <h2 className="font-['Space_Grotesk'] text-xl font-bold text-foreground">Cuentas con saldo abierto</h2>
              {currentCycle?.closed_at && resumenCuentasAbiertas.lineas > 0 && (
                <span className="px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-widest bg-destructive/10 text-destructive border border-destructive/20 animate-pulse">
                  ¡Ciclo cerrado con deuda!
                </span>
              )}
           </div>
           {resumenCuentasAbiertas.lineas ? (
              <div className="space-y-6">
                 {currentCycle?.closed_at && (
                    <div className="p-4 rounded-xl bg-destructive/5 border border-destructive/20 text-destructive text-xs font-semibold leading-relaxed mb-2">
                      ⚠️ ATENCIÓN: Este ciclo operativo se cerró dejando cuentas pendientes de cobro en las mesas por un valor acumulado estimado de {RD(resumenCuentasAbiertas.totalEst)}.
                    </div>
                 )}
                 <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-primary/5 border border-primary/20 p-4 rounded-xl"><div className="text-[10px] font-bold text-primary uppercase mb-1">Mesas con deuda</div><div className="text-primary font-bold text-lg">{resumenCuentasAbiertas.mesasDistintas} mesas</div></div>
                    <div className="bg-muted/50 p-4 rounded-xl border border-border"><div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Subtotal</div><div className="text-foreground font-bold text-lg">{RD(resumenCuentasAbiertas.subtotal)}</div></div>
                    <div className="bg-muted/50 p-4 rounded-xl border border-border"><div className="text-[10px] font-bold text-muted-foreground uppercase mb-1">Total est.</div><div className="text-foreground font-bold text-lg">{RD(resumenCuentasAbiertas.totalEst)}</div></div>
                 </div>
                 <div className="space-y-2">
                    <div className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest ml-1">Detalle por mesa</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                       {resumenCuentasAbiertas.porMesa.map(m => (
                         <div key={m.mesa} className="p-3 rounded-xl border border-black/5 dark:border-white/5 bg-muted/20 flex justify-between items-center"><span className="text-xs font-bold text-foreground">{m.mesa ? `Mesa ${m.mesa}` : "PL"}</span><span className="text-xs text-primary font-bold tabular-nums">{RD(m.subtotal)}</span></div>
                       ))}
                     </div>
                 </div>
              </div>
           ) : (
              <p className={currentCycle?.closed_at ? "text-muted-foreground text-xs italic py-4" : "text-green-600 dark:text-green-400 font-medium py-4"}>
                {currentCycle?.closed_at ? "Este ciclo se cerró sin deudas pendientes de cobro." : "No hay consumos pendientes. Caja lista para cerrar."}
              </p>
           )}
        </div>
      </div>
    </div>
  );
}
