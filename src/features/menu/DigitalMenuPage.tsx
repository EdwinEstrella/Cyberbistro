import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router";
import { ExternalLink, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { FeatureGuard } from "../../app/components/FeatureGuard";
import { useSucursal } from "../../app/context/SucursalContext";
import { useAuth } from "../../shared/hooks/useAuth";
import { useTenantCurrency } from "../../shared/hooks/useTenantCurrency";
import { isPlanAtLeast } from "../../shared/lib/planFeatures";
import { usePublicMenuAdminData } from "../digital-menu/hooks/usePublicMenuAdminData";
import { usePublicMenuCalendar } from "../digital-menu/hooks/usePublicMenuCalendar";
import { usePublicMenuDishes } from "../digital-menu/hooks/usePublicMenuDishes";
import { usePublicMenuSettings } from "../digital-menu/hooks/usePublicMenuSettings";
import { usePublicMenuShare } from "../digital-menu/hooks/usePublicMenuShare";
import { usePublicMenuTableQrs } from "../digital-menu/hooks/usePublicMenuTableQrs";
import { getBusinessToday } from "../menu-links/lib/menuBusinessDate";
import {
  fetchSoldOutForDate,
  normalizeRepoError,
  togglePlatoSoldOut,
} from "../menu-links/lib/menuLinksRepo";
import { parseDeliveryPricing } from "../digital-menu/lib/deliveryPricing";
import { WorkspaceHeader } from "./components/WorkspaceHeader";
import { DIGITAL_MENU_TABS, resolveDigitalMenuTab, type DigitalMenuTabId } from "./lib/digitalMenuTabs";
import { buildWebDishes, dishesNotInDigitalMenu } from "./lib/webDishes";
import { AparienciaTab } from "./tabs/AparienciaTab";
import { EnlaceTab } from "./tabs/EnlaceTab";
import { EnvioTab } from "./tabs/EnvioTab";
import { HorariosTab } from "./tabs/HorariosTab";
import { PedidosTab } from "./tabs/PedidosTab";
import { PlatosWebTab } from "./tabs/PlatosWebTab";
import { ResumenTab } from "./tabs/ResumenTab";

/** What customers see from their phone. Dishes are created in /carta; here they get photos and, if wanted, a delivery price. */
export function DigitalMenuPage() {
  const [searchParams] = useSearchParams();
  const tab = searchParams.get("tab");

  // Both screens used to live here; keep old links and bookmarks working on every plan.
  if (tab === "menu" || tab === "opciones") {
    return <Navigate to={`/carta?tab=${tab}`} replace />;
  }
  return (
    <FeatureGuard feature="digital_menu">
      <DigitalMenuWorkspace />
    </FeatureGuard>
  );
}

function DigitalMenuWorkspace() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { tenantId, plan } = useAuth();
  const { activeSucursalId } = useSucursal();
  const { formatMoney } = useTenantCurrency();
  const activeTab = resolveDigitalMenuTab(searchParams.get("tab"));

  const [soldOutTodayIds, setSoldOutTodayIds] = useState<ReadonlySet<number>>(() => new Set());
  const [soldOutVersion, setSoldOutVersion] = useState(0);

  const adminData = usePublicMenuAdminData({
    tenantId: tenantId ?? "",
    sucursalId: activeSucursalId,
  });
  const settingsHook = usePublicMenuSettings({
    tenantId: tenantId ?? "",
    sucursalId: activeSucursalId,
    initialSettings: adminData.data.settings,
  });
  const calendarHook = usePublicMenuCalendar({
    tenantId: tenantId ?? "",
    sucursalId: activeSucursalId,
    initialMenus: adminData.data.menus,
    settings: settingsHook.settings,
    onSettingsUpdated: settingsHook.setSettings,
  });
  const dishesHook = usePublicMenuDishes({
    tenantId: tenantId ?? "",
    initialPlatos: adminData.data.platos,
    initialMenuItems: adminData.data.menuItems,
  });
  const shareHook = usePublicMenuShare({ slug: settingsHook.form.slug });
  const tableQrsHook = usePublicMenuTableQrs({
    slug: settingsHook.form.slug,
    tableCount: adminData.data.tableCount,
    businessName: settingsHook.form.title || "Restaurante",
  });

  useEffect(() => {
    let active = true;
    if (!tenantId) return;
    fetchSoldOutForDate(tenantId, getBusinessToday())
      .then((ids) => {
        if (active) setSoldOutTodayIds(new Set(ids));
      })
      .catch(() => {
        if (active) setSoldOutTodayIds(new Set());
      });
    return () => {
      active = false;
    };
  }, [tenantId, soldOutVersion]);

  const handleToggleSoldOutToday = async (platoId: number, soldOut: boolean) => {
    if (!tenantId) return;
    try {
      await togglePlatoSoldOut(tenantId, platoId, getBusinessToday(), soldOut);
      setSoldOutTodayIds((prev) => {
        const next = new Set(prev);
        if (soldOut) next.add(platoId);
        else next.delete(platoId);
        return next;
      });
      toast.success(soldOut ? "Agotado por hoy. Mañana vuelve solo." : "Disponible otra vez.");
    } catch (err) {
      toast.error(normalizeRepoError(err, "No se pudo cambiar el agotado de hoy.").message);
    }
  };

  const pricing = parseDeliveryPricing(settingsHook.settings?.delivery_pricing);
  const webDishes = useMemo(
    () => buildWebDishes(dishesHook.platos, dishesHook.menuItems, soldOutTodayIds, pricing),
    [dishesHook.platos, dishesHook.menuItems, soldOutTodayIds, pricing]
  );

  const missingDishes = useMemo(
    () => dishesNotInDigitalMenu(dishesHook.platos, dishesHook.menuItems),
    [dishesHook.platos, dishesHook.menuItems]
  );

  const setActiveTab = useCallback(
    (tabId: DigitalMenuTabId) => {
      const next = new URLSearchParams(searchParams);
      next.set("tab", tabId);
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams]
  );

  if (!tenantId) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm font-['Space_Grotesk'] p-8">
        Inicia sesión para administrar el menú digital.
      </div>
    );
  }

  const enabled = settingsHook.form.enabled;
  const publicMenuUrl = enabled && shareHook.resolvedSlug ? shareHook.qrUrl : "";
  const openMenuEditor = (menuId: string) => navigate(`/menu-links/menus/${menuId}`);

  const renderTab = () => {
    switch (activeTab) {
      case "resumen":
        return (
          <ResumenTab
            dishes={webDishes}
            digitalMenuEnabled={enabled}
            onSelectTab={setActiveTab}
            onOpenLocalMenu={() => navigate("/carta")}
          />
        );
      case "envio":
        return (
          <EnvioTab
            key={settingsHook.settings?.id ?? "none"}
            settings={settingsHook.settings}
            onSaved={settingsHook.setSettings}
            missingCount={missingDishes.length}
            ownDishCount={dishesHook.menuItems.filter((item) => item.precio != null).length}
            onOpenDishes={() => setActiveTab("platos")}
            onOpenAppearance={() => setActiveTab("apariencia")}
          />
        );
      case "platos":
        return (
          <PlatosWebTab
            ownMenu={pricing === "menu"}
            onOpenDelivery={() => setActiveTab("envio")}
            dishes={webDishes}
            missingDishes={missingDishes}
            copying={dishesHook.copyingDishes}
            onCopyDishes={dishesHook.handleCopyFromLocalMenu}
            onRemoveDish={dishesHook.handleRemoveDish}
            onSavePrice={dishesHook.handleUpdateDishPrice}
            formatMoney={formatMoney}
            hasCalendar={Boolean(calendarHook.assignedMenu)}
            uploadingImage={dishesHook.uploadingImage}
            onImageUpload={dishesHook.handleImageUpload}
            onSaveCustomFields={dishesHook.handleUpdateDishCustomFields}
            onToggleVisibility={dishesHook.handleToggleDishVisibility}
            onToggleSoldOutToday={handleToggleSoldOutToday}
            onOpenLocalMenu={() => navigate("/carta")}
          />
        );
      case "horarios":
        return (
          <HorariosTab
            assignedMenu={calendarHook.assignedMenu}
            menus={calendarHook.menus}
            selectedCalendarMenuId={calendarHook.selectedCalendarMenuId}
            onSelectedCalendarMenuIdChange={calendarHook.setSelectedCalendarMenuId}
            updatingCalendar={calendarHook.updatingCalendar}
            creatingMenu={calendarHook.creatingMenu}
            hasSettingsId={Boolean(settingsHook.settings?.id)}
            onAssignCalendar={calendarHook.handleAssignCalendar}
            onRemoveCalendar={calendarHook.handleRemoveCalendar}
            onEditCalendar={calendarHook.handleEditCalendar}
            onCreateAndAssignMenu={calendarHook.handleCreateAndAssignMenu}
            onNavigateToMenuEditor={openMenuEditor}
          />
        );
      case "apariencia":
        return (
          <AparienciaTab
            form={settingsHook.form}
            onUpdateField={settingsHook.updateField}
            contactErrors={settingsHook.contactErrors}
            savingSettings={settingsHook.savingSettings}
            onSubmit={settingsHook.handleSaveSettings}
          />
        );
      case "enlace":
        return (
          <EnlaceTab
            tenantId={tenantId}
            sucursalId={activeSucursalId}
            enabled={enabled}
            canUseCompanyLinks={isPlanAtLeast(plan, "empresarial")}
            qrCodeDataUrl={shareHook.qrCodeDataUrl}
            qrUrl={shareHook.qrUrl}
            copiedLink={shareHook.copiedLink}
            onCopyLink={shareHook.handleCopyLink}
            onDownloadQR={shareHook.handleDownloadQR}
            tableCount={adminData.data.tableCount}
            tableQrItems={tableQrsHook.items}
            tableQrOpen={tableQrsHook.isOpen}
            onToggleTableQrOpen={tableQrsHook.handleToggleOpen}
            tableQrGenerating={tableQrsHook.generating}
            onDownloadTableQr={tableQrsHook.handleDownloadTableQr}
            onPrintAllTableQrs={tableQrsHook.handlePrintAll}
          />
        );
      case "pedidos":
        return (
          <PedidosTab
            enabled={enabled}
            slug={settingsHook.form.slug}
            whatsapp={settingsHook.form.whatsapp}
            onGoToPedidos={() => navigate("/pedidos")}
            onOpenApariencia={() => setActiveTab("apariencia")}
          />
        );
    }
  };

  const previewHint = enabled
    ? "Configura el enlace público en Apariencia para ver la vista previa"
    : "Activa el menú digital en Apariencia para ver la vista previa";

  return (
    <div className="flex-1 min-w-0 flex flex-col min-h-0 bg-background overflow-y-auto">
      <WorkspaceHeader
        title="Menú digital"
        subtitle="Lo que ven tus clientes desde su teléfono"
        tabsLabel="Secciones del menú digital"
        tabs={DIGITAL_MENU_TABS}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onReload={() => {
          void adminData.loadData();
          setSoldOutVersion((version) => version + 1);
        }}
        actions={
          <button
            type="button"
            disabled={!publicMenuUrl}
            title={publicMenuUrl ? "Abrir el menú como lo ve el cliente" : previewHint}
            onClick={() => window.open(publicMenuUrl, "_blank", "noopener,noreferrer")}
            className="h-[34px] inline-flex items-center gap-1.5 px-3 rounded-[10px] border border-border bg-card hover:bg-muted text-foreground font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ExternalLink className="size-3.5" aria-hidden />
            Vista previa
          </button>
        }
      />
      <div
        id={`menu-tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`menu-tab-${activeTab}`}
        className="flex-1 p-4 sm:p-6 w-full"
      >
        {adminData.loading ? (
          <div className="p-8 rounded-2xl border border-border bg-card flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <RefreshCw className="size-6 animate-spin text-primary" />
            <span className="text-xs font-semibold font-['Space_Grotesk']">
              Cargando configuración del menú digital...
            </span>
          </div>
        ) : (
          renderTab()
        )}
      </div>
    </div>
  );
}
