import { toDominicanLocalDate } from "../../../shared/lib/businessDate";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw, FileText, Users, Edit, Eye, Download, Trash2 } from "lucide-react";
import { useAuth } from "../../../shared/hooks/useAuth";
import { RegistrarCompraModal } from "./RegistrarCompraModal";
import { EditarCompraFiscalModal } from "./EditarCompraFiscalModal";
import { ProveedorModal } from "./ProveedorModal";
import { DetalleCompraModal } from "./DetalleCompraModal";
import { useSucursal } from "../../../app/context/SucursalContext";
import { readLocalMirror, shouldReadLocalFirst } from "../../../shared/lib/localFirst";
import { readLocalCierres } from "../../cierre/lib/cierresLocal";
import { supabase } from "../../../shared/lib/supabase";
import { filterRecordsWithNcf, generateFormato606, type CompraFiscal606 } from "../../contabilidad/lib/formato606";
import { eliminarCompra, syncIndexedDbComprasToSqlite } from "../lib/purchaseService";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";
import { buildDeletePurchaseMessage, findPurchasePayments, type PurchasePayment } from "../lib/purchasePayments";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";
import { DatePicker } from "../../../shared/ui/date-picker";

export interface ProveedorRow {
  id: string;
  tenant_id: string;
  nombre: string;
  rnc: string | null;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  activo: boolean;
}

export interface CompraRow {
  id: string;
  tenant_id: string;
  sucursal_id: string | null;
  proveedor_id: string | null;
  numero_factura: string | null;
  tipo_pago: "contado" | "credito" | string;
  metodo_pago?: string | null;
  monto_pagado?: number;
  fecha_compra: string;
  total: number;
  estado: string;
  observacion: string | null;
}

export interface ProductoRow {
  id: string;
  nombre: string;
  unidad_base: string;
  unidad_compra: string | null;
  contenido_por_unidad_compra: number | null;
  mostrar_en_fracciones: boolean;
  activo: boolean;
}

const RD = (n: number) =>
  "RD$ " + Number(n).toLocaleString("es-DO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dateFormatter = new Intl.DateTimeFormat("es-DO", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function Compras() {
  const { tenantId, user } = useAuth();
  const { activeSucursalId } = useSucursal();

  const [activeTab, setActiveTab] = useState<'compras' | 'proveedores'>('compras');
  
  // Data state
  const [compras, setCompras] = useState<CompraRow[]>([]);
  const [proveedores, setProveedores] = useState<ProveedorRow[]>([]);
  const [productos, setProductos] = useState<ProductoRow[]>([]);
  const [cicloAbierto, setCicloAbierto] = useState<{ id: string; closed_at: string | null; opened_at: string } | null>(null);
  const [fiscales, setFiscales] = useState<CompraFiscal606[]>([]);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState("");
  const [successMsg, setSuccessMsg] = useState("");
  const [period606, setPeriod606] = useState(() => new Date().toISOString().slice(0, 7));
  // Default to the current month (not "all") so Compras opens light; the
  // Todas / Mes / Desde-Hasta control lets the user widen or pick a range.
  const [periodMode606, setPeriodMode606] = useState<"month" | "range" | "all">("month");
  const [from606, setFrom606] = useState(() => `${new Date().toISOString().slice(0, 7)}-01`);
  const [to606, setTo606] = useState(() => new Date().toISOString().slice(0, 10));
  const [exporting606, setExporting606] = useState(false);
  const [soloFiscales, setSoloFiscales] = useState(false);
  const [proveedorFilter, setProveedorFilter] = useState("");

  // Modals
  const [showCompraModal, setShowCompraModal] = useState(false);
  const [showProveedorModal, setShowProveedorModal] = useState(false);
  const [editingProveedor, setEditingProveedor] = useState<ProveedorRow | null>(null);
  const [selectedCompraForDetail, setSelectedCompraForDetail] = useState<CompraRow | null>(null);
  const [editingCompraFiscal, setEditingCompraFiscal] = useState<CompraRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ open: boolean; id: string; payments: PurchasePayment[] }>({
    open: false,
    id: "",
    payments: [],
  });



  // Load Data
  const cargarDatos = useCallback(async () => {
    if (!tenantId) return;
    setLoading(true);
    setMessage("");
    try {
      const useLocal = await shouldReadLocalFirst(tenantId, ["compras", "proveedores", "productos_inventario", "cierres_operativos", "compra_fiscal"]);
      
      let comprasData: CompraRow[] = [];
      let proveedoresData: ProveedorRow[] = [];
      let productosData: ProductoRow[] = [];
      let ciclosData: any[] = [];
      let fiscalesData: CompraFiscal606[] = [];

      if (useLocal) {
        // Automatically bridge any legacy purchase living only in IndexedDB into SQLite
        await syncIndexedDbComprasToSqlite(tenantId).catch(() => 0);

        const api = typeof window !== "undefined" ? window.electronAPI : undefined;
        let sqliteCompras: CompraRow[] | null = null;
        if (api?.listCompras) {
          try {
            const res = await api.listCompras({ sucursalId: activeSucursalId || undefined });
            if (res?.ok && Array.isArray(res.data)) {
              sqliteCompras = res.data as unknown as CompraRow[];
            }
          } catch (e) {
            console.warn("Error reading compras from SQLite:", e);
          }
        }

        if (sqliteCompras !== null) {
          comprasData = sqliteCompras;
        } else {
          comprasData = await readLocalMirror<CompraRow>(tenantId, "compras").catch(() => []);
        }

        proveedoresData = await readLocalMirror<ProveedorRow>(tenantId, "proveedores");
        productosData = await readLocalMirror<ProductoRow>(tenantId, "productos_inventario");
        ciclosData = await readLocalCierres(tenantId, { sucursalId: activeSucursalId || undefined });
        fiscalesData = await readLocalMirror<CompraFiscal606>(tenantId, "compra_fiscal");
      } else {
        const [cRes, pRes, iRes, cyRows, fRes] = await Promise.all([
          supabase.from("compras").select("*").eq("tenant_id", tenantId),
          supabase.from("proveedores").select("*").eq("tenant_id", tenantId),
          supabase.from("productos_inventario").select("*").eq("tenant_id", tenantId),
          readLocalCierres(tenantId, { sucursalId: activeSucursalId || undefined }),
          supabase.from("compra_fiscal").select("*").eq("tenant_id", tenantId)
        ]);
        comprasData = cRes.data || [];
        proveedoresData = pRes.data || [];
        productosData = iRes.data || [];
        ciclosData = (cyRows || []) as any[];
        fiscalesData = (fRes.data || []) as CompraFiscal606[];
      }

      // Filter and Sort
      setCompras(comprasData.sort((a, b) => b.fecha_compra.localeCompare(a.fecha_compra)));
      setProveedores(proveedoresData.filter(p => p.activo).sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setProductos(productosData.filter(i => i.activo).sort((a, b) => a.nombre.localeCompare(b.nombre)));
      setFiscales(fiscalesData);

      const activeCycle = (ciclosData as any[])
        .filter(c => !c.closed_at && (!c.sucursal_id || c.sucursal_id === activeSucursalId || c.sucursal_id === "main-process-default"))
        .sort((a, b) => String(b.opened_at).localeCompare(String(a.opened_at)))[0]
        || (ciclosData as any[]).find(c => !c.closed_at)
        || (ciclosData as any[])[0]
        || null;
      setCicloAbierto(activeCycle);
    } catch (err: any) {
      setMessage("Error al cargar datos: " + err.message);
    } finally {
      setLoading(false);
    }
  }, [tenantId, activeSucursalId]);

  useEffect(() => {
    void cargarDatos();
  }, [cargarDatos]);

  useEffect(() => {
    return window.electronAPI?.onLocalDataUpdated?.((payload) => {
      if (!payload?.tenantId || payload.tenantId === tenantId) {
        void cargarDatos();
      }
    });
  }, [cargarDatos, tenantId]);

  const proveedoresMap = useMemo(() => {
    return new Map(proveedores.map(p => [p.id, p]));
  }, [proveedores]);

  const monthOptions606 = useMemo(() => {
    const formatter = new Intl.DateTimeFormat("es-DO", { month: "long", year: "numeric" });
    const now = new Date();
    return Array.from({ length: 24 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
      const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
      return { value, label: formatter.format(date) };
    });
  }, []);

  const dateRange = useMemo(() => {
    if (periodMode606 === "all") {
      return { start: "1970-01-01", endStr: "9999-12-31" };
    }
    const selectedPeriod = periodMode606 === "month" ? period606 : from606.slice(0, 7);
    const [year, month] = selectedPeriod.split("-");
    const start = periodMode606 === "range" ? from606 : `${year}-${month}-01`;
    const endMs = periodMode606 === "range"
      ? new Date(`${to606}T00:00:00Z`).getTime() + 24 * 60 * 60 * 1000
      : new Date(Number(year), Number(month), 1).getTime();
    const endStr = new Date(endMs).toISOString().slice(0, 10);
    return { start, endStr };
  }, [periodMode606, period606, from606, to606]);

  const filteredCompras = useMemo(() => {
    const { start, endStr } = dateRange;
    return compras.filter(c => {
      if (c.estado === "anulada") return false;
      const day = toDominicanLocalDate(c.fecha_compra);
      const inDate = day >= start && day < endStr;
      if (!inDate) return false;
      
      if (soloFiscales) {
        const ncf = (c.numero_factura || "").trim().toUpperCase();
        if (!ncf.startsWith("B") && !ncf.startsWith("E")) return false;
      }
      const providerName = proveedoresMap.get(c.proveedor_id || "")?.nombre || "";
      return providerName.toLocaleLowerCase().includes(proveedorFilter.trim().toLocaleLowerCase());
    });
  }, [compras, dateRange, soloFiscales, proveedorFilter, proveedoresMap]);

  const summaryStats = useMemo(() => {
    const { start, endStr } = dateRange;
    let montoServicios = 0;
    let itbisFacturado = 0;
    let itbisRetenido = 0;

    // Sumar montos fiscales de la tabla `compra_fiscal`
    for (const fiscal of fiscales) {
      if (fiscal.fecha_comprobante >= start && fiscal.fecha_comprobante < endStr) {
        if (soloFiscales) {
          const ncf = (fiscal.ncf || "").trim().toUpperCase();
          if (!ncf.startsWith("B") && !ncf.startsWith("E")) continue;
        }
        
        montoServicios += Number(fiscal.monto_servicios) || 0;
        itbisFacturado += Number(fiscal.itbis_facturado) || 0;
        itbisRetenido += Number(fiscal.itbis_retenido) || 0;
      }
    }

    // El Total Facturado lo calculamos siempre en base a las compras visibles
    // para asegurar que cuadre perfectamente con la tabla, incluso para facturas viejas.
    const totalFacturado = filteredCompras.reduce((acc, compra) => acc + (Number(compra.total) || 0), 0);

    return { totalFacturado, montoServicios, itbisFacturado, itbisRetenido };
  }, [fiscales, filteredCompras, dateRange, soloFiscales]);



  function handleEditProveedor(prov: ProveedorRow) {
    setEditingProveedor(prov);
    setShowProveedorModal(true);
  }

  function openDeleteConfirm(id: string) {
    setConfirmDelete({ open: true, id, payments: [] });
    if (!tenantId) return;
    void findPurchasePayments(tenantId, id).then((payments) => {
      setConfirmDelete((prev) => (prev.open && prev.id === id ? { ...prev, payments } : prev));
    });
  }

  async function handleEliminarCompra(id: string) {
    if (!tenantId) return;
    setLoading(true);
    try {
      await eliminarCompra(tenantId, id, user?.id || null);
      setSuccessMsg("Compra anulada exitosamente. Se ha revertido el stock.");
      setCompras((prev) => prev.filter((c) => c.id !== id));
      await cargarDatos();
    } catch (err: any) {
      setMessage("Error al anular compra: " + err.message);
    } finally {
      setLoading(false);
      setConfirmDelete({ open: false, id: "", payments: [] });
    }
  }
  async function exportFormato606(format: 'txt' | 'csv' = 'txt') {
    if (!tenantId) return;
    setExporting606(true);
    setMessage("");
    try {
      const selectedPeriod = periodMode606 === "month" ? period606 : from606.slice(0, 7);
      if (periodMode606 === "range" && (from606.slice(0, 7) !== to606.slice(0, 7) || from606 > to606)) {
        throw new Error("El Formato 606 se presenta por mes. Elige fechas dentro del mismo mes.");
      }
      const [year, month] = selectedPeriod.split("-");
      if (!year || !month) throw new Error("Selecciona un período válido.");
      const start = periodMode606 === "range" ? from606 : `${year}-${month}-01`;
      const end = periodMode606 === "range"
        ? new Date(`${to606}T00:00:00Z`).getTime() + 24 * 60 * 60 * 1000
        : new Date(Number(year), Number(month), 1).getTime();
      const endDate = new Date(end).toISOString().slice(0, 10);
      
      const useLocal = await shouldReadLocalFirst(tenantId, ["compra_fiscal", "tenants"]);
      let emitterRnc = "";
      let fiscalData: CompraFiscal606[] = [];

      if (useLocal) {
        const [localTenants, localFiscal] = await Promise.all([
          readLocalMirror<{ id: string; rnc: string | null }>(tenantId, "tenants"),
          readLocalMirror<CompraFiscal606 & { tenant_id: string; fecha_comprobante: string }>(tenantId, "compra_fiscal")
        ]);
        emitterRnc = localTenants.find(t => t.id === tenantId)?.rnc?.replace(/\D/g, "") || "";
        fiscalData = localFiscal
          .filter(f => f.tenant_id === tenantId && f.fecha_comprobante >= start && f.fecha_comprobante < endDate)
          .sort((a, b) => a.fecha_comprobante.localeCompare(b.fecha_comprobante));
      } else {
        const [tenantResult, fiscalResult] = await Promise.all([
          supabase.from("tenants").select("rnc").eq("id", tenantId).maybeSingle(),
          supabase.from("compra_fiscal").select("*").eq("tenant_id", tenantId).gte("fecha_comprobante", start).lt("fecha_comprobante", endDate).order("fecha_comprobante", { ascending: true }),
        ]);
        if (tenantResult.error) throw tenantResult.error;
        if (fiscalResult.error) throw fiscalResult.error;
        emitterRnc = tenantResult.data?.rnc?.replace(/\D/g, "") || "";
        fiscalData = (fiscalResult.data || []) as CompraFiscal606[];
      }

      if (!/^[0-9]{9,11}$/.test(emitterRnc)) {
        throw new Error("Falta el RNC de tu negocio. Configura el RNC o cédula de tu restaurante (el emisor del reporte) en la pantalla de Ajustes antes de exportar.");
      }
      const exportData = soloFiscales ? filterRecordsWithNcf(fiscalData) : fiscalData;
      const text = generateFormato606(emitterRnc, `${year}${month}`, exportData, format);
      const url = URL.createObjectURL(new Blob([text], { type: format === "csv" ? "text/csv;charset=utf-8" : "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `DGII-606-${year}${month}.${format}`;
      link.click();
      URL.revokeObjectURL(url);
      setSuccessMsg(`Formato 606 generado con ${exportData.length} compra(s).`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo generar el Formato 606.");
    } finally {
      setExporting606(false);
    }
  }

  return (
    <div className="flex-1 flex flex-col gap-6 p-6 min-h-0 bg-[#0c0c0c] text-white">
      {/* Header */}
      <div className="flex justify-between items-center pb-4 border-b border-[rgba(72,72,71,0.15)] shrink-0">
        <div>
          <h2 className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[24px] uppercase tracking-[0.5px] mt-0.5">
            Módulo de Compras
          </h2>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 mt-4 sm:mt-0">
          <div className="flex rounded-[10px] border border-[rgba(72,72,71,0.4)] bg-[#1a1a1a] p-1 shadow-sm">
            <button type="button" onClick={() => setPeriodMode606("all")} className={`rounded-[7px] px-3 py-1.5 text-[11px] font-bold uppercase transition-colors ${periodMode606 === "all" ? "bg-[#ff906d] text-[#460f00]" : "text-[#e5e7eb] hover:bg-[#2a2a2a]"}`}>Todas</button>
            <button type="button" onClick={() => setPeriodMode606("month")} className={`rounded-[7px] px-3 py-1.5 text-[11px] font-bold uppercase transition-colors ${periodMode606 === "month" ? "bg-[#ff906d] text-[#460f00]" : "text-[#e5e7eb] hover:bg-[#2a2a2a]"}`}>Mes</button>
            <button type="button" onClick={() => setPeriodMode606("range")} className={`rounded-[7px] px-3 py-1.5 text-[11px] font-bold uppercase transition-colors ${periodMode606 === "range" ? "bg-[#ff906d] text-[#460f00]" : "text-[#e5e7eb] hover:bg-[#2a2a2a]"}`}>Desde/Hasta</button>
          </div>
          {periodMode606 === "all" ? (
            <div className="flex items-center gap-2 rounded-[10px] border border-[rgba(72,72,71,0.4)] bg-[#1a1a1a] px-3 py-2 text-[12px] font-semibold text-[#adaaaa] shadow-sm">
              <span>Histórico Completo</span>
            </div>
          ) : periodMode606 === "month" ? (
            <div className="flex items-center gap-3 rounded-[10px] border border-[rgba(72,72,71,0.4)] bg-[#1a1a1a] px-4 py-2 shadow-sm">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#adaaaa]">Seleccionar mes:</span>
              <Select value={period606} onValueChange={(val) => setPeriod606(val)}>
                <SelectTrigger className="bg-[#222] border border-[rgba(72,72,71,0.3)] rounded-lg px-2 py-1.5 text-[13px] font-semibold capitalize text-white outline-none cursor-pointer h-[34px] min-w-[150px]">
                  <SelectValue placeholder="Seleccionar mes" />
                </SelectTrigger>
                <SelectContent className="bg-[#1a1a1a] border border-[rgba(72,72,71,0.4)] text-white">
                  {monthOptions606.map((option) => (
                    <SelectItem key={option.value} value={option.value} className="focus:bg-[#2a2a2a] focus:text-white cursor-pointer capitalize">
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-[10px] border border-[rgba(72,72,71,0.4)] bg-[#1a1a1a] px-4 py-2 text-[13px] font-medium text-white shadow-sm">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#adaaaa]">Desde:</span>
                <DatePicker
                  value={from606}
                  onChange={(val) => setFrom606(val)}
                  placeholder="Desde"
                  className="bg-[#222] border border-[rgba(72,72,71,0.3)] rounded-lg px-2 py-1.5 text-white h-[34px] w-[140px]"
                />
              </div>
              <div className="w-px h-4 bg-[rgba(72,72,71,0.4)]"></div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#adaaaa]">Hasta:</span>
                <DatePicker
                  value={to606}
                  onChange={(val) => setTo606(val)}
                  placeholder="Hasta"
                  className="bg-[#222] border border-[rgba(72,72,71,0.3)] rounded-lg px-2 py-1.5 text-white h-[34px] w-[140px]"
                />
              </div>
            </div>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => void exportFormato606('txt')} disabled={exporting606} className="flex items-center gap-2 rounded-[10px] bg-[rgba(255,144,109,0.15)] border border-[#ff906d]/50 px-4 py-2 text-[12px] font-bold uppercase text-[#ff906d] shadow-sm disabled:opacity-50 hover:bg-[#ff906d]/20 transition-colors cursor-pointer">
              <Download className="size-[15px]" /> TXT
            </button>
            <button type="button" onClick={() => void exportFormato606('csv')} disabled={exporting606} className="flex items-center gap-2 rounded-[10px] bg-[#1a1a1a] border border-[#22c55e]/50 px-4 py-2 text-[12px] font-bold uppercase text-[#22c55e] shadow-sm disabled:opacity-50 hover:bg-[#22c55e]/10 transition-colors cursor-pointer">
              <FileText className="size-[15px]" /> Excel
            </button>
          </div>
          <button
            type="button"
            onClick={() => void cargarDatos()}
            className="bg-[#1a1a1a] border border-[rgba(72,72,71,0.4)] hover:border-white text-white rounded-[10px] p-2.5 transition-colors cursor-pointer shadow-sm"
            title="Refrescar datos"
          >
            <RefreshCw className="size-[16px]" />
          </button>
        </div>
      </div>

      {/* KPIs Fiscales */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 shrink-0">
        <div className="bg-[#131313] border border-[rgba(72,72,71,0.2)] rounded-xl p-4 flex flex-col justify-center shadow-sm">
          <span className="text-[10px] text-[#adaaaa] font-semibold uppercase tracking-[0.5px]">Monto Total Facturado</span>
          <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[20px] mt-1">{RD(summaryStats.totalFacturado)}</span>
        </div>
        <div className="bg-[#131313] border border-[rgba(72,72,71,0.2)] rounded-xl p-4 flex flex-col justify-center shadow-sm">
          <span className="text-[10px] text-[#adaaaa] font-semibold uppercase tracking-[0.5px]">Monto en Servicios</span>
          <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[20px] mt-1">{RD(summaryStats.montoServicios)}</span>
        </div>
        <div className="bg-[#131313] border border-[rgba(72,72,71,0.2)] rounded-xl p-4 flex flex-col justify-center shadow-sm">
          <span className="text-[10px] text-[#adaaaa] font-semibold uppercase tracking-[0.5px]">ITBIS Facturado</span>
          <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#59ee50] text-[20px] mt-1">{RD(summaryStats.itbisFacturado)}</span>
        </div>
        <div className="bg-[#131313] border border-[rgba(72,72,71,0.2)] rounded-xl p-4 flex flex-col justify-center shadow-sm">
          <span className="text-[10px] text-[#adaaaa] font-semibold uppercase tracking-[0.5px]">ITBIS Retenido</span>
          <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#ff716c] text-[20px] mt-1">{RD(summaryStats.itbisRetenido)}</span>
        </div>
      </div>

      {/* Tabs Selector */}
      <div className="flex gap-2.5 shrink-0">
        <button
          onClick={() => setActiveTab('compras')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-[8px] font-['Space_Grotesk',sans-serif] font-bold text-[12px] uppercase tracking-[0.5px] border cursor-pointer transition-all duration-200 ${
            activeTab === 'compras'
              ? 'bg-[rgba(255,144,109,0.12)] border-[#ff906d] text-[#ff906d] shadow-[0_0_12px_rgba(255,144,109,0.1)]'
              : 'bg-transparent border-transparent text-[#adaaaa] hover:text-white'
          }`}
        >
          <FileText className="size-[15px]" />
          Facturas de Compra
        </button>
        <button
          onClick={() => setActiveTab('proveedores')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-[8px] font-['Space_Grotesk',sans-serif] font-bold text-[12px] uppercase tracking-[0.5px] border cursor-pointer transition-all duration-200 ${
            activeTab === 'proveedores'
              ? 'bg-[rgba(255,144,109,0.12)] border-[#ff906d] text-[#ff906d] shadow-[0_0_12px_rgba(255,144,109,0.1)]'
              : 'bg-transparent border-transparent text-[#adaaaa] hover:text-white'
          }`}
        >
          <Users className="size-[15px]" />
          Proveedores
        </button>
      </div>

      {/* Notifications */}
      {message && (
        <div className="bg-[rgba(255,113,108,0.06)] border border-[rgba(255,113,108,0.22)] rounded-[12px] px-4 py-3 shrink-0">
          <span className="font-['Inter',sans-serif] text-[#ff716c] text-[13px]">{message}</span>
        </div>
      )}
      {successMsg && (
        <div className="bg-[rgba(89,238,80,0.06)] border border-[rgba(89,238,80,0.22)] rounded-[12px] px-4 py-3 shrink-0">
          <span className="font-['Inter',sans-serif] text-[#59ee50] text-[13px]">{successMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="flex-1 flex items-center justify-center py-20">
          <span className="font-['Space_Grotesk',sans-serif] text-[#6b7280] text-[14px]">Cargando compras y proveedores...</span>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* TAB 1: Maestro Compras */}
          {activeTab === 'compras' && (
            <div className="flex flex-col gap-4 min-h-0 flex-1">
              <div className="flex justify-between items-center shrink-0">
                <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[15px] uppercase tracking-[0.5px]">
                  Registro de Facturas ({filteredCompras.length})
                </span>
                <div className="flex items-center gap-4">
                  <input
                    type="search"
                    value={proveedorFilter}
                    onChange={(e) => setProveedorFilter(e.target.value)}
                    placeholder="Filtrar proveedor"
                    className="w-40 rounded-[10px] border border-[rgba(72,72,71,0.3)] bg-[#1a1a1a] px-3 py-2 font-['Inter',sans-serif] text-[12px] text-white outline-none placeholder:text-[#6b7280] focus:border-[#ff906d]/60"
                  />
                  <label className="flex items-center gap-2 cursor-pointer text-[#adaaaa] hover:text-white transition-colors border border-[rgba(72,72,71,0.3)] bg-[#1a1a1a] rounded-[10px] px-3 py-1.5 shadow-sm">
                    <input 
                      type="checkbox" 
                      checked={soloFiscales} 
                      onChange={(e) => setSoloFiscales(e.target.checked)} 
                      className="accent-[#ff906d] cursor-pointer size-3.5" 
                    />
                    <span className="text-[11px] font-bold uppercase tracking-[0.5px] font-['Space_Grotesk',sans-serif] mt-0.5">Solo NCF</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowCompraModal(true)}
                    className="bg-[#ff906d] rounded-[10px] px-3.5 py-2 font-['Space_Grotesk',sans-serif] font-bold text-[#460f00] text-[11px] uppercase cursor-pointer border-none flex items-center gap-1.5 transition-transform hover:scale-[1.02] active:scale-95 shadow-sm"
                  >
                    <Plus className="size-[14px]" strokeWidth={3} /> Registrar Compra
                  </button>
                </div>
              </div>

              {filteredCompras.length === 0 ? (
                <div className="bg-[#131313] border border-[rgba(72,72,71,0.18)] rounded-[16px] p-12 text-center">
                  <p className="font-['Inter',sans-serif] text-[#6b7280] text-[13px]">
                    No se registran compras en este periodo.
                  </p>
                </div>
              ) : (
                <div className="flex-1 overflow-auto rounded-[16px] border border-[rgba(72,72,71,0.18)] min-h-0 bg-[#111]">
                  <table className="w-full border-collapse">
                    <thead className="sticky top-0 z-10 bg-[#1a1a1a]">
                      <tr className="text-left font-['Inter',sans-serif] text-[10px] uppercase tracking-[0.8px] text-[#adaaaa] border-b border-[rgba(72,72,71,0.18)]">
                        <th className="px-4 py-3.5">Fecha</th>
                        <th className="px-4 py-3.5">Factura</th>
                        <th className="px-4 py-3.5">Proveedor</th>
                        <th className="px-4 py-3.5">Tipo Pago</th>
                        <th className="px-4 py-3.5 text-right">Monto Total</th>
                        <th className="px-4 py-3.5 text-center">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="font-['Inter',sans-serif] text-[13px] text-white">
                      {filteredCompras.map((row) => {
                        const prov = proveedoresMap.get(row.proveedor_id || "");
                        return (
                          <tr key={row.id} className="border-t border-[rgba(72,72,71,0.12)] hover:bg-[#151515]">
                            <td className="px-4 py-3 text-[#adaaaa]">
                              {dateFormatter.format(new Date(row.fecha_compra))}
                            </td>
                            <td className="px-4 py-3 font-mono font-bold text-white">
                              {row.numero_factura || "S/N"}
                            </td>
                            <td className="px-4 py-3">{prov?.nombre || "Proveedor Desconocido"}</td>
                            <td className="px-4 py-3">
                              <span className={`px-2 py-0.5 rounded-[5px] text-[10px] font-bold uppercase ${
                                row.tipo_pago === "contado"
                                  ? "bg-[rgba(89,238,80,0.12)] text-[#59ee50]"
                                  : "bg-[rgba(255,144,109,0.12)] text-[#ff906d]"
                              }`}>
                                {row.tipo_pago}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-['Space_Grotesk',sans-serif] font-bold text-white">
                              {RD(row.total)}
                            </td>
                            <td className="px-4 py-3 text-center">
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedCompraForDetail(row)}
                                  className="bg-transparent border-none text-[#adaaaa] hover:text-[#ff906d] cursor-pointer p-1 transition-colors"
                                  title="Ver Detalles"
                                >
                                  <Eye className="size-[15px]" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingCompraFiscal(row)}
                                  className="bg-transparent border-none text-[#adaaaa] hover:text-sky-400 cursor-pointer p-1 transition-colors"
                                  title="Editar Datos Fiscales"
                                >
                                  <Edit className="size-[15px]" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openDeleteConfirm(row.id)}
                                  className="bg-transparent border-none text-[#adaaaa] hover:text-red-500 cursor-pointer p-1 transition-colors"
                                  title="Anular Compra (Revertir Stock)"
                                >
                                  <Trash2 className="size-[15px]" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: Maestro Proveedores */}
          {activeTab === 'proveedores' && (
            <div className="flex flex-col gap-4 flex-1">
              <div className="flex justify-between items-center">
                <span className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[15px] uppercase tracking-[0.5px]">
                  Fichas de Proveedores ({proveedores.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditingProveedor(null);
                    setShowProveedorModal(true);
                  }}
                  className="bg-[#ff906d] rounded-[10px] px-3.5 py-2 font-['Space_Grotesk',sans-serif] font-bold text-[#460f00] text-[11px] uppercase cursor-pointer border-none flex items-center gap-1.5 transition-transform hover:scale-[1.02] active:scale-95"
                >
                  <Plus className="size-[14px]" strokeWidth={3} /> Nuevo Proveedor
                </button>
              </div>

              {proveedores.length === 0 ? (
                <div className="bg-[#131313] border border-[rgba(72,72,71,0.18)] rounded-[16px] p-12 text-center">
                  <p className="font-['Inter',sans-serif] text-[#6b7280] text-[13px]">
                    No tienes proveedores registrados en el catálogo.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {proveedores.map((prov) => (
                    <div
                      key={prov.id}
                      className="bg-[#131313] border border-[rgba(72,72,71,0.18)] hover:border-[rgba(255,144,109,0.22)] rounded-[16px] p-4 flex flex-col gap-3 relative transition-all duration-300 group"
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <span className="font-['Inter',sans-serif] text-[9px] text-[#6b7280] uppercase tracking-[0.5px]">
                            RNC: {prov.rnc || "S/RNC"}
                          </span>
                          <h4 className="font-['Space_Grotesk',sans-serif] font-bold text-white text-[15px] mt-0.5 group-hover:text-[#ff906d] transition-colors">
                            {prov.nombre}
                          </h4>
                        </div>
                        <button
                          onClick={() => handleEditProveedor(prov)}
                          className="bg-transparent border-none text-[#adaaaa] hover:text-[#ff906d] cursor-pointer p-1 transition-colors"
                          title="Editar Proveedor"
                        >
                          <Edit className="size-[14px]" />
                        </button>
                      </div>

                      <div className="flex flex-col gap-1 text-[11.5px] font-['Inter',sans-serif] text-[#adaaaa] border-t border-[rgba(72,72,71,0.1)] pt-2.5">
                        {prov.telefono && (
                          <div className="flex justify-between">
                            <span>Teléfono:</span>
                            <span className="text-white font-medium">{prov.telefono}</span>
                          </div>
                        )}
                        {prov.email && (
                          <div className="flex justify-between">
                            <span>Email:</span>
                            <span className="text-white font-medium truncate max-w-[150px]" title={prov.email}>{prov.email}</span>
                          </div>
                        )}
                        {prov.direccion && (
                          <div className="text-[11px] text-[#8e8d8d] italic leading-tight mt-1">
                            {prov.direccion}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* REGISTRAR COMPRA MODAL */}
      <RegistrarCompraModal
        isOpen={showCompraModal}
        onClose={() => setShowCompraModal(false)}
        tenantId={tenantId}
        activeSucursalId={activeSucursalId}
        userId={user?.id || null}
        proveedores={proveedores}
        productos={productos}
        cicloAbierto={!!cicloAbierto}
        onSuccess={(msg) => {
          setSuccessMsg(msg);
          void cargarDatos();
        }}
        onError={(msg) => {
          setMessage(msg);
        }}
      />

      {/* PROVEEDOR MODAL */}
      <ProveedorModal
        isOpen={showProveedorModal}
        onClose={() => {
          setShowProveedorModal(false);
          setEditingProveedor(null);
        }}
        tenantId={tenantId}
        editingProveedor={editingProveedor}
        onSuccess={(msg) => {
          setSuccessMsg(msg);
          void cargarDatos();
        }}
        onError={(msg) => {
          setMessage(msg);
        }}
      />

      {/* EDITAR COMPRA FISCAL MODAL */}
      <EditarCompraFiscalModal
        isOpen={editingCompraFiscal !== null}
        onClose={() => setEditingCompraFiscal(null)}
        tenantId={tenantId}
        compra={editingCompraFiscal}
        proveedores={proveedores}
        onSuccess={(msg) => {
          setSuccessMsg(msg);
          void cargarDatos();
        }}
        onError={(msg) => setMessage(msg)}
      />

      {/* DETALLE COMPRA MODAL */}
      <DetalleCompraModal
        isOpen={selectedCompraForDetail !== null}
        onClose={() => setSelectedCompraForDetail(null)}
        tenantId={tenantId}
        compra={selectedCompraForDetail}
        proveedor={selectedCompraForDetail ? proveedoresMap.get(selectedCompraForDetail.proveedor_id || "") || null : null}
        productos={productos}
      />

      <ConfirmModal
        open={confirmDelete.open}
        title={confirmDelete.payments.length > 0 ? "Esta compra tiene pagos registrados" : "¿Anular y Revertir Compra?"}
        message={buildDeletePurchaseMessage(confirmDelete.payments)}
        onConfirm={() => void handleEliminarCompra(confirmDelete.id)}
        onCancel={() => setConfirmDelete({ open: false, id: "", payments: [] })}
        confirmLabel="Sí, Anular Compra"
        variant="danger"
      />
    </div>
  );
}
