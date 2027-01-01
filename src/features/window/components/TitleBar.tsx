import { useEffect, useState } from "react";
import type { ElectronAPI, ThermalPrinterInfo } from "../../../shared/types/electron";
import svgPaths from "../../../imports/svg-h2gjocs89h";
import { useAuth } from "../../../shared/hooks/useAuth";
import { isPlanAtLeast, normalizePlan, PLAN_LABELS } from "../../../shared/lib/planFeatures";
import type { Sucursal } from "../../../app/context/SucursalContext";
import { SUPER_ADMIN_ROLE } from "../../../shared/lib/superAdmin";
import { Printer, RefreshCw } from "lucide-react";
import { useAppUpdateOptional } from "../../updates/AppUpdateContext";
import { getUpdateButtonState } from "../../updates/updateButtonState";
import { getThermalPrintSettings, saveThermalPrintSettings } from "../../../shared/lib/thermalStorage";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";

interface TitleBarProps {
  showSidebarToggle?: boolean;
  sidebarHidden?: boolean;
  onToggleSidebar?: () => void;
  onShowBranchUpsell?: () => void;
  onAddBranch?: () => void;
  branchContext?: {
    activeSucursalId: string | null;
    setActiveSucursalId: (id: string | null) => void;
    sucursales: Sucursal[];
    deleteSucursal: (id: string) => Promise<{ success: boolean; error?: string }>;
    loading: boolean;
  };
}

import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../../../shared/ui/select";
import { Switch } from "../../../shared/ui/switch";
import { toast } from "sonner";

export function TitleBar({
  showSidebarToggle = false,
  sidebarHidden = false,
  onToggleSidebar,
  onShowBranchUpsell,
  onAddBranch,
  branchContext,
}: TitleBarProps) {
  const [isMaximized, setIsMaximized] = useState(false);
  
  const { plan, isAuthenticated, rol } = useAuth();
  const appUpdate = useAppUpdateOptional();
  const updateButton = appUpdate
    ? getUpdateButtonState({
        phase: appUpdate.phase,
        downloadPercent: appUpdate.downloadPercent,
        hasAlert: appUpdate.hasUpdateBellAlert,
      })
    : null;
  const activeSucursalId = branchContext?.activeSucursalId ?? null;
  const setActiveSucursalId = branchContext?.setActiveSucursalId;
  const sucursales = branchContext?.sucursales ?? [];
  const deleteSucursal = branchContext?.deleteSucursal;
  const sucursalesLoading = branchContext?.loading ?? true;
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [printerDropdownOpen, setPrinterDropdownOpen] = useState(false);
  const [printers, setPrinters] = useState<ThermalPrinterInfo[]>([]);
  const [selectedPrinterName, setSelectedPrinterName] = useState("");
  const [kitchenPrinterName, setKitchenPrinterName] = useState("");
  const [salesPrinterName, setSalesPrinterName] = useState("");
  const [printComandas, setPrintComandas] = useState(false);
  const [autoLaunchSupported, setAutoLaunchSupported] = useState(false);
  const [autoLaunchEnabled, setAutoLaunchEnabled] = useState(false);
  const [autoLaunchLoading, setAutoLaunchLoading] = useState(false);

  const [confirmState, setConfirmState] = useState<{ open: boolean; message: string; onConfirm: () => void, title?: string, variant?: "danger" | "primary" }>({ open: false, message: "", onConfirm: () => {} });
  const showConfirm = (message: string, onConfirm: () => void, title = "Confirmar", variant: "danger" | "primary" = "danger") => setConfirmState({ open: true, message, onConfirm, title, variant });

  useEffect(() => {
    const s = getThermalPrintSettings();
    setSelectedPrinterName(s.printerName);
    setKitchenPrinterName(s.kitchenPrinterName || "");
    setSalesPrinterName(s.salesPrinterName || "");
    setPrintComandas(s.printComandas || false);
  }, []);

  useEffect(() => {
    if (printerDropdownOpen && window.electronAPI?.listPrinters) {
      window.electronAPI.listPrinters()
        .then((list) => {
          setPrinters(list);
        })
        .catch((err) => console.error("Error listing printers:", err));
    }
  }, [printerDropdownOpen]);

  const handleSelectPrinter = (type: "general" | "kitchen" | "sales", name: string) => {
    const settings = getThermalPrintSettings();
    if (type === "general") {
      settings.printerName = name === "none" ? "" : name;
      setSelectedPrinterName(name === "none" ? "" : name);
    } else if (type === "kitchen") {
      settings.kitchenPrinterName = name === "none" ? "" : name;
      setKitchenPrinterName(name === "none" ? "" : name);
    } else if (type === "sales") {
      settings.salesPrinterName = name === "none" ? "" : name;
      setSalesPrinterName(name === "none" ? "" : name);
    }
    saveThermalPrintSettings(settings);
  };

  const handleToggleComandas = (checked: boolean) => {
    const settings = getThermalPrintSettings();
    settings.printComandas = checked;
    setPrintComandas(checked);
    saveThermalPrintSettings(settings);
  };

  useEffect(() => {
    if (typeof window !== "undefined" && window.electronAPI?.getOpenAtLogin) {
      window.electronAPI.getOpenAtLogin()
        .then((res) => {
          setAutoLaunchSupported(Boolean(res?.supported));
          setAutoLaunchEnabled(Boolean(res?.enabled));
        })
        .catch((err) => {
          console.error("Error reading openAtLogin setting:", err);
        });
    }
  }, []);

  const handleToggleAutoLaunch = async (checked: boolean) => {
    if (!window.electronAPI?.setOpenAtLogin || autoLaunchLoading) return;
    const previous = autoLaunchEnabled;
    setAutoLaunchEnabled(checked);
    setAutoLaunchLoading(true);
    try {
      const res = await window.electronAPI.setOpenAtLogin(checked);
      if (!res?.supported) {
        setAutoLaunchEnabled(previous);
        toast.error("No se pudo configurar el inicio automático con Windows.");
      } else {
        setAutoLaunchEnabled(res.enabled);
      }
    } catch {
      setAutoLaunchEnabled(previous);
      toast.error("No se pudo configurar el inicio automático con Windows.");
    } finally {
      setAutoLaunchLoading(false);
    }
  };

  const activeSucursal = sucursales.find(s => s.id === activeSucursalId);
  const shouldShowBranchControls = Boolean(branchContext) && isAuthenticated && rol !== SUPER_ADMIN_ROLE;

  useEffect(() => {
    // Listen for maximize/unmaximize events from main process
    if (window.electronAPI) {
      const api = window.electronAPI as ElectronAPI;
      if (api.onWindowMaximized) {
        const cleanup = api.onWindowMaximized((maximized: boolean) => {
          setIsMaximized(maximized);
        });
        return cleanup;
      }
    }
  }, []);

  const handleMinimize = () => {
    console.log('[TitleBar] minimize clicked, electronAPI:', window.electronAPI);
    if (window.electronAPI) {
      window.electronAPI.minimize();
    }
  };

  const handleMaximize = () => {
    console.log('[TitleBar] maximize clicked, electronAPI:', window.electronAPI);
    if (window.electronAPI) {
      window.electronAPI.maximize();
    }
  };

  const handleClose = () => {
    console.log('[TitleBar] close clicked, electronAPI:', window.electronAPI);
    if (window.electronAPI) {
      window.electronAPI.close();
    }
  };

  return (
    <div
      className="flex items-center justify-between h-9 bg-sidebar border-b border-black/10 dark:border-white/10 select-none transition-colors duration-300"
      style={{ WebkitAppRegion: 'drag' as any }}
    >
      {/* Left side - Title/Logo */}
      <div className="flex items-center gap-2 px-3">
        <div className="h-[30px] w-[22.5px] flex items-center justify-center">
          <svg className="w-full h-full" fill="none" preserveAspectRatio="none" viewBox="0 0 22.5 30">
            <path d={svgPaths.p280a6f80} fill="#FF906D" />
          </svg>
        </div>
        <div className="flex flex-col">
          <span className="font-['Space_Grotesk',sans-serif] font-bold text-[#ff906d] text-[10px] tracking-[-0.5px] uppercase leading-tight">
            Cloudix
          </span>
          <span className="font-['Inter',sans-serif] text-foreground/60 text-[8px] tracking-[0.8px] uppercase leading-tight">
            v{__APP_VERSION__}
          </span>
        </div>
        {showSidebarToggle ? (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="w-8 h-8 rounded-[8px] inline-flex items-center justify-center bg-transparent hover:bg-sidebar-accent transition-colors shrink-0 ml-1 p-0"
            style={{ WebkitAppRegion: "no-drag" as any }}
            aria-label={sidebarHidden ? "Mostrar barra lateral" : "Ocultar barra lateral"}
            title={sidebarHidden ? "Mostrar sidebar" : "Ocultar sidebar"}
          >
            {sidebarHidden ? (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="2"
                  ry="2"
                  stroke="#FF906D"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <line
                  x1="9"
                  y1="3"
                  x2="9"
                  y2="21"
                  stroke="#FF906D"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
                <rect
                  x="3"
                  y="3"
                  width="18"
                  height="18"
                  rx="2"
                  ry="2"
                  stroke="#FF906D"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <line
                  x1="9"
                  y1="3"
                  x2="9"
                  y2="21"
                  stroke="#FF906D"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </button>
        ) : null}

        {/* Basic plan branch display with add button */}
        {shouldShowBranchControls && !isPlanAtLeast(plan, "profesional") && (
          <div className="flex items-center gap-1 ml-2" style={{ WebkitAppRegion: "no-drag" as any }}>
            <button
              type="button"
              onClick={onShowBranchUpsell}
              className="flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] bg-white/5 hover:bg-white/10 dark:bg-white/5 dark:hover:bg-white/10 border border-black/10 dark:border-white/10 text-[11px] font-['Space_Grotesk',sans-serif] font-medium text-foreground/80 transition-all cursor-pointer select-none"
            >
              <svg className="size-[12px] text-muted-foreground shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
              </svg>
              <span>Matriz (Única)</span>
            </button>
            <button
              type="button"
              onClick={onShowBranchUpsell}
              className="flex items-center justify-center size-7 rounded-[6px] bg-white/5 hover:bg-[#ff906d]/20 dark:bg-white/5 dark:hover:bg-[#ff906d]/20 border border-black/10 dark:border-white/10 text-[#ff906d] transition-all cursor-pointer font-bold select-none"
              title="Agregar Sucursal"
            >
              <svg className="size-[14px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          </div>
        )}

        {/* Professional/Empresarial plan branch dropdown + plus button */}
        {shouldShowBranchControls && isPlanAtLeast(plan, "profesional") && !sucursalesLoading && sucursales.length === 0 && (
          <div className="flex items-center gap-1 ml-2" style={{ WebkitAppRegion: "no-drag" as any }}>
            <button
              type="button"
              onClick={onAddBranch}
              className="flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] bg-[#ff906d]/10 hover:bg-[#ff906d]/20 border border-[rgba(255,144,109,0.3)] text-[11px] font-['Space_Grotesk',sans-serif] font-bold text-[#ff906d] transition-all cursor-pointer select-none"
              title="Crear primera sucursal"
            >
              <svg className="size-[12px] text-[#ff906d] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
              </svg>
              <span>Crear sucursal</span>
            </button>
          </div>
        )}

        {shouldShowBranchControls && isPlanAtLeast(plan, "profesional") && sucursales.length > 0 && (
          <div className="flex items-center gap-1 ml-2" style={{ WebkitAppRegion: "no-drag" as any }}>
            <div className="relative">
              <button
                type="button"
                onClick={() => setDropdownOpen(!dropdownOpen)}
                className="flex items-center gap-1.5 h-7 px-2.5 rounded-[6px] bg-[#ff906d]/10 hover:bg-[#ff906d]/20 border border-[rgba(255,144,109,0.3)] text-[11px] font-['Space_Grotesk',sans-serif] font-bold text-[#ff906d] transition-all cursor-pointer select-none"
              >
                <svg className="size-[12px] text-[#ff906d] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                </svg>
                <span>{activeSucursal?.nombre || "Cargando sucursal..."}</span>
                <svg className={`size-[10px] text-[#ff906d] transition-transform duration-200 shrink-0 ${dropdownOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {dropdownOpen && (
                <>
                  <div className="fixed inset-0 z-40 cursor-default" onClick={() => setDropdownOpen(false)} />
                  <div className="absolute left-0 top-full mt-1.5 w-[200px] z-50 bg-[#131313] border border-white/10 rounded-[10px] shadow-[0px_8px_24px_rgba(0,0,0,0.5)] p-1.5 flex flex-col gap-0.5 animate-in fade-in slide-in-from-top-1 duration-150">
                    <span className="text-[9px] uppercase tracking-[0.5px] text-[#ff906d] font-bold px-2 py-1 font-['Space_Grotesk',sans-serif]">
                      Cambiar Sucursal
                    </span>
                    <div className="h-px bg-white/5 my-0.5" />
                    {sucursales.map((suc) => {
                      const isSelected = suc.id === activeSucursalId;
                      return (
                        <div
                          key={suc.id}
                          className="flex items-center justify-between w-full rounded-[6px] transition-colors hover:bg-white/5 group"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveSucursalId?.(suc.id);
                              setDropdownOpen(false);
                            }}
                            className={`flex-1 text-left px-2.5 py-1.5 font-['Space_Grotesk',sans-serif] text-[11px] transition-colors cursor-pointer border-none bg-transparent ${
                              isSelected
                                ? "text-[#ff906d] font-bold"
                                : "text-[#adaaaa] group-hover:text-white"
                            }`}
                          >
                            {suc.nombre}
                          </button>
                          
                          <div className="flex items-center pr-2">
                            {isSelected && (
                              <svg className="size-[12px] text-[#ff906d] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                              </svg>
                            )}
                            
                            {!isSelected && sucursales.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDropdownOpen(false);
                                  showConfirm(`¿Estás seguro de que quieres eliminar la sucursal "${suc.nombre}"?`, async () => {
                                    const res = deleteSucursal
                                      ? await deleteSucursal(suc.id)
                                      : { success: false, error: "No hay contexto de sucursal disponible." };
                                    if (!res.success) {
                                      toast.error(res.error ?? "No se pudo eliminar la sucursal.");
                                    }
                                  }, "Eliminar Sucursal");
                                }}
                                className="size-5 rounded-[4px] bg-transparent hover:bg-white/10 text-[#666] hover:text-[#ff716c] transition-colors flex items-center justify-center cursor-pointer ml-2 opacity-0 group-hover:opacity-100"
                                title="Eliminar Sucursal"
                              >
                                <svg className="size-[12px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
                                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                </svg>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={
                !isPlanAtLeast(plan, "empresarial") && sucursales.length >= 3
                  ? onShowBranchUpsell
                  : onAddBranch
              }
              className="flex items-center justify-center size-7 rounded-[6px] bg-white/5 hover:bg-[#ff906d]/20 dark:bg-white/5 dark:hover:bg-[#ff906d]/20 border border-black/10 dark:border-white/10 text-[#ff906d] transition-all cursor-pointer font-bold select-none"
              title="Agregar Sucursal"
            >
              <svg className="size-[14px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
            </button>
          </div>
        )}

        {/* Plan Badge */}
        {isAuthenticated && plan && (
          <div className="flex items-center ml-2" style={{ WebkitAppRegion: "no-drag" as any }}>
            <span 
              className="text-[10px] font-['Space_Grotesk',sans-serif] font-bold uppercase px-2 py-0.5 rounded-[4px] tracking-[0.5px] whitespace-nowrap"
              style={{ 
                backgroundColor: 'rgba(89, 238, 80, 0.12)',
                color: '#59ee50',
                border: '1px solid rgba(89, 238, 80, 0.25)'
              }}
            >
              Plan {PLAN_LABELS[normalizePlan(plan)]}
            </span>
          </div>
        )}
      </div>

      {/* Center - Empty drag area */}
      <div className="flex-1" style={{ WebkitAppRegion: 'drag' as any }} />

      {/* Right side - Window controls */}
      <div
        className="flex items-center h-full gap-1"
        style={{ WebkitAppRegion: 'no-drag' as any }}
      >
        {/* App update button */}
        {Boolean(window.electronAPI) && appUpdate && updateButton && (
          <button
            type="button"
            onClick={() => (updateButton.action === "install" ? appUpdate.installUpdate() : appUpdate.showUpdateBellToast())}
            className="relative h-full px-3 flex items-center justify-center hover:bg-sidebar-accent border-none bg-transparent cursor-pointer transition-all gap-1.5"
            title={updateButton.title}
            aria-label={updateButton.title}
          >
            <RefreshCw
              size={13}
              className={`${updateButton.tone === "accent" ? "text-[#ff906d]" : "text-[#ADAAAA] hover:text-[#ff906d]"} transition-colors ${updateButton.spinning ? "animate-spin" : ""}`}
            />
            {updateButton.label && (
              <span className="font-['Space_Grotesk',sans-serif] text-[10px] text-[#ff906d] font-bold uppercase tracking-[-0.2px]">
                {updateButton.label}
              </span>
            )}
            {updateButton.showDot && (
              <span
                className="absolute top-[10px] right-[6px] size-[7px] rounded-full bg-[#ffb020] shadow-[0_0_8px_rgba(255,176,32,0.85)] pointer-events-none motion-safe:animate-pulse"
                aria-hidden
              />
            )}
          </button>
        )}

        {/* Printer Selection Dropdown */}
        {Boolean(window.electronAPI) && isAuthenticated && (
          <div className="relative h-full flex items-center">
            <button
              type="button"
              onClick={() => setPrinterDropdownOpen(!printerDropdownOpen)}
              className="h-full px-3 flex items-center justify-center hover:bg-sidebar-accent border-none bg-transparent cursor-pointer text-foreground transition-all gap-1.5"
              title="Seleccionar Impresora"
            >
              <Printer size={13} className="text-[#ADAAAA] hover:text-[#ff906d] transition-colors" />
              <span className="hidden sm:inline font-['Space_Grotesk',sans-serif] text-[10px] text-[#ADAAAA] truncate max-w-[90px] font-bold uppercase tracking-[-0.2px]">
                {selectedPrinterName || "Predeterminada"}
              </span>
            </button>

            {printerDropdownOpen && (
              <>
                <div className="fixed inset-0 z-40 cursor-default" onClick={() => setPrinterDropdownOpen(false)} />
                <div className="absolute right-0 top-full mt-1.5 w-[240px] z-50 bg-[#131313] border border-white/10 rounded-[10px] shadow-[0px_8px_24px_rgba(0,0,0,0.5)] p-2 flex flex-col gap-2 animate-in fade-in slide-in-from-top-1 duration-150">
                  <span className="text-[9px] uppercase tracking-[0.5px] text-[#ff906d] font-bold px-1 font-['Space_Grotesk',sans-serif]">
                    Impresoras
                  </span>
                  
                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-white/70 px-1 font-['Space_Grotesk',sans-serif]">General (Por defecto)</label>
                    <Select value={selectedPrinterName || "none"} onValueChange={(val) => handleSelectPrinter("general", val)}>
                      <SelectTrigger className="w-full bg-white/5 border border-white/10 rounded-[6px] px-2 py-1.5 text-[11px] text-white outline-none cursor-pointer h-7">
                        <SelectValue placeholder="Diálogo del sistema" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Diálogo del sistema</SelectItem>
                        {printers.map((p) => (
                          <SelectItem key={p.name} value={p.name}>
                            {p.displayName || p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-white/70 px-1 font-['Space_Grotesk',sans-serif]">Ventas (Tickets)</label>
                    <Select value={salesPrinterName || "none"} onValueChange={(val) => handleSelectPrinter("sales", val)}>
                      <SelectTrigger className="w-full bg-white/5 border border-white/10 rounded-[6px] px-2 py-1.5 text-[11px] text-white outline-none cursor-pointer h-7">
                        <SelectValue placeholder="Usar General" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Usar General</SelectItem>
                        {printers.map((p) => (
                          <SelectItem key={p.name} value={p.name}>
                            {p.displayName || p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[10px] text-white/70 px-1 font-['Space_Grotesk',sans-serif]">Cocina (Comandas)</label>
                    <Select value={kitchenPrinterName || "none"} onValueChange={(val) => handleSelectPrinter("kitchen", val)}>
                      <SelectTrigger className="w-full bg-white/5 border border-white/10 rounded-[6px] px-2 py-1.5 text-[11px] text-white outline-none cursor-pointer h-7">
                        <SelectValue placeholder="Usar General" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">Usar General</SelectItem>
                        {printers.map((p) => (
                          <SelectItem key={p.name} value={p.name}>
                            {p.displayName || p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  
                  <div className="h-[1px] bg-white/10 my-1 w-full" />
                  
                  <div className="flex items-center justify-between px-1">
                    <label className="text-[10px] text-white/70 font-['Space_Grotesk',sans-serif]">Imprimir comanda / papelito de pedido</label>
                    <Switch
                      checked={printComandas}
                      onCheckedChange={handleToggleComandas}
                      className="scale-75 origin-right"
                    />
                  </div>

                  {autoLaunchSupported && (
                    <>
                      <div className="h-[1px] bg-white/10 my-1 w-full" />
                      
                      <div className="flex items-center justify-between px-1">
                        <label className="text-[10px] text-white/70 font-['Space_Grotesk',sans-serif]">
                          Abrir Cloudix al iniciar Windows
                        </label>
                        <Switch
                          checked={autoLaunchEnabled}
                          disabled={autoLaunchLoading}
                          onCheckedChange={handleToggleAutoLaunch}
                          className="scale-75 origin-right"
                        />
                      </div>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {Boolean(window.electronAPI) && (
          <>
            {/* Minimize Button */}
            <button
              onClick={handleMinimize}
              className="w-11 h-full flex items-center justify-center hover:bg-white/5 transition-colors"
              aria-label="Minimizar"
              type="button"
            >
              <svg width="12" height="1" viewBox="0 0 12 1" fill="none">
                <rect width="12" height="1" fill="currentColor" />
              </svg>
            </button>

            {/* Maximize/Restore Button */}
            <button
              onClick={handleMaximize}
              className="w-11 h-full flex items-center justify-center hover:bg-white/5 transition-colors"
              aria-label={isMaximized ? "Restaurar" : "Maximizar"}
              type="button"
            >
              {isMaximized ? (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <path
                    d="M1 4V1H4M6 1H9V4M9 6V9H6M4 9H1V6"
                    stroke="currentColor"
                    strokeWidth="1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              ) : (
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                  <rect
                    x="0.5"
                    y="0.5"
                    width="9"
                    height="9"
                    stroke="currentColor"
                    strokeWidth="1"
                    fill="none"
                  />
                </svg>
              )}
            </button>

            {/* Close Button */}
            <button
              onClick={handleClose}
              className="w-11 h-full flex items-center justify-center hover:bg-[#e81123] transition-colors group"
              aria-label="Cerrar"
              type="button"
            >
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none" className="group-hover:stroke-white">
                <path
                  d="M1 1L9 9M9 1L1 9"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </>
        )}
      </div>

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title ?? "Confirmar"}
        message={confirmState.message}
        onConfirm={() => {
          confirmState.onConfirm();
          setConfirmState(s => ({ ...s, open: false }));
        }}
        onCancel={() => setConfirmState(s => ({ ...s, open: false }))}
        variant={confirmState.variant}
      />
    </div>
  );
}
