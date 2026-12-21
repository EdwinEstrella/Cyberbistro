import { useCallback, useEffect, useState, type KeyboardEvent } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { Lock, RefreshCw } from "lucide-react";
import { useAuth } from "../../shared/hooks/useAuth";
import { useSucursal } from "../../app/context/SucursalContext";
import { useTenantCurrency } from "../../shared/hooks/useTenantCurrency";
import { canUseFeature, isPlanAtLeast, type Feature } from "../../shared/lib/planFeatures";
import { usePublicMenuAdminData } from "../digital-menu/hooks/usePublicMenuAdminData";
import { usePublicMenuSettings } from "../digital-menu/hooks/usePublicMenuSettings";
import { collectDeliverySurchargeCategories } from "../digital-menu/lib/deliverySurcharges";
import { usePublicMenuCalendar } from "../digital-menu/hooks/usePublicMenuCalendar";
import { usePublicMenuDishes } from "../digital-menu/hooks/usePublicMenuDishes";
import { usePublicMenuShare } from "../digital-menu/hooks/usePublicMenuShare";
import { usePublicMenuTableQrs } from "../digital-menu/hooks/usePublicMenuTableQrs";
import { getBusinessToday } from "../menu-links/lib/menuBusinessDate";
import { fetchSoldOutForDate } from "../menu-links/lib/menuLinksRepo";
import { LockedTabPanel } from "./components/LockedTabPanel";
import { useDishCatalog } from "./hooks/useDishCatalog";
import { useDishRecipe } from "./hooks/useDishRecipe";
import { useModifierLibrary } from "./hooks/useModifierLibrary";
import { AparienciaTab } from "./tabs/AparienciaTab";
import { EnlaceTab } from "./tabs/EnlaceTab";
import { HorariosTab } from "./tabs/HorariosTab";
import { MenuTab } from "./tabs/MenuTab";
import { OpcionesTab } from "./tabs/OpcionesTab";
import { PedidosTab } from "./tabs/PedidosTab";
import { ResumenTab } from "./tabs/ResumenTab";

export type MenuWorkspaceTabId =
  | "resumen"
  | "menu"
  | "opciones"
  | "horarios"
  | "apariencia"
  | "enlace"
  | "pedidos";

interface MenuWorkspaceTabDef {
  id: MenuWorkspaceTabId;
  label: string;
  feature?: Feature;
}

export const MENU_WORKSPACE_TABS: readonly MenuWorkspaceTabDef[] = [
  { id: "resumen", label: "Resumen" },
  { id: "menu", label: "Menú" },
  { id: "opciones", label: "Opciones", feature: "menu_modifiers" },
  { id: "horarios", label: "Horarios", feature: "digital_menu" },
  { id: "apariencia", label: "Apariencia", feature: "digital_menu" },
  { id: "enlace", label: "Enlace y QR", feature: "digital_menu" },
  { id: "pedidos", label: "Pedidos online", feature: "digital_menu" },
];

const DEFAULT_TAB: MenuWorkspaceTabId = "menu";

export function resolveMenuWorkspaceTab(rawTab: string | null): MenuWorkspaceTabId {
  if (rawTab && MENU_WORKSPACE_TABS.some((t) => t.id === rawTab)) {
    return rawTab as MenuWorkspaceTabId;
  }
  return DEFAULT_TAB;
}

export function MenuWorkspacePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { tenantId, plan, loading: authLoading } = useAuth();
  const { activeSucursalId, loading: sucursalLoading } = useSucursal();
  const { formatMoney, currencySymbol } = useTenantCurrency();

  const activeTab = resolveMenuWorkspaceTab(searchParams.get("tab"));
  const canUseDigitalMenu = canUseFeature(plan, "digital_menu");
  const canUseModifiers = canUseFeature(plan, "menu_modifiers");
  const canUseCompanyLinks = isPlanAtLeast(plan, "empresarial");

  const [soldOutTodayIds, setSoldOutTodayIds] = useState<Set<number>>(() => new Set());

  const catalog = useDishCatalog({
    tenantId,
    sucursalId: activeSucursalId,
    authLoading,
    sucursalLoading,
  });

  const modifierLibrary = useModifierLibrary({
    tenantId,
    sucursalId: activeSucursalId,
    enabled: canUseModifiers,
    authLoading,
    sucursalLoading,
  });

  const dishRecipe = useDishRecipe({
    tenantId,
    sucursalId: activeSucursalId,
    platoId: catalog.mode === "edit" ? (catalog.selected?.id ?? null) : null,
    authLoading,
    sucursalLoading,
    sharedInsumos: modifierLibrary.insumos,
  });

  const adminData = usePublicMenuAdminData({
    tenantId: tenantId && canUseDigitalMenu ? tenantId : "",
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

  const shareHook = usePublicMenuShare({
    slug: settingsHook.form.slug,
  });

  const tableQrsHook = usePublicMenuTableQrs({
    slug: settingsHook.form.slug,
    tableCount: adminData.data.tableCount,
    businessName: settingsHook.form.title || "Restaurante",
  });

  const reloadSoldOutToday = useCallback(async () => {
    if (!tenantId || !canUseDigitalMenu) {
      setSoldOutTodayIds(new Set());
      return;
    }
    try {
      const ids = await fetchSoldOutForDate(tenantId, getBusinessToday());
      setSoldOutTodayIds(new Set(ids));
    } catch {
      setSoldOutTodayIds(new Set());
    }
  }, [tenantId, canUseDigitalMenu]);

  useEffect(() => {
    let active = true;
    if (!tenantId || !canUseDigitalMenu) {
      setSoldOutTodayIds(new Set());
      return;
    }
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
  }, [tenantId, canUseDigitalMenu]);

  const setActiveTab = useCallback(
    (tabId: MenuWorkspaceTabId) => {
      const next = new URLSearchParams(searchParams);
      next.set("tab", tabId);
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams]
  );

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let targetIndex: number | null = null;
    if (e.key === "ArrowRight") targetIndex = (currentIndex + 1) % MENU_WORKSPACE_TABS.length;
    else if (e.key === "ArrowLeft")
      targetIndex = (currentIndex - 1 + MENU_WORKSPACE_TABS.length) % MENU_WORKSPACE_TABS.length;
    else if (e.key === "Home") targetIndex = 0;
    else if (e.key === "End") targetIndex = MENU_WORKSPACE_TABS.length - 1;

    if (targetIndex !== null) {
      e.preventDefault();
      const targetTab = MENU_WORKSPACE_TABS[targetIndex];
      setActiveTab(targetTab.id);
      const btn = document.getElementById(`menu-tab-${targetTab.id}`);
      btn?.focus();
    }
  };

  if (!tenantId) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm font-['Space_Grotesk'] p-8">
        Inicia sesión para administrar el menú.
      </div>
    );
  }

  const activeDishCount = catalog.platos.filter((p) => p.disponible).length;
  const soldOutDishCount = catalog.platos.filter((p) => !p.disponible).length;
  const categoryCount = catalog.menuCategories.length;
  const modifierGroupCount = modifierLibrary.catalog.groups.length;
  const publicMenuUrl = shareHook.resolvedSlug ? shareHook.qrUrl : "";

  const handleCreateAndLinkGroup = async (platoId: number) => {
    const createdId = await modifierLibrary.createGroup({ linkToPlatoId: platoId });
    if (createdId) {
      setActiveTab("opciones");
    }
  };

  const activeTabDef = MENU_WORKSPACE_TABS.find((t) => t.id === activeTab) ?? MENU_WORKSPACE_TABS[1];
  const panelId = `menu-tabpanel-${activeTab}`;
  const tabId = `menu-tab-${activeTab}`;
  const isTabLocked = Boolean(activeTabDef.feature && !canUseFeature(plan, activeTabDef.feature));

  const renderTabContent = () => {
    switch (activeTab) {
      case "resumen":
        return (
          <ResumenTab
            activeDishCount={activeDishCount}
            soldOutDishCount={soldOutDishCount}
            categoryCount={categoryCount}
            modifierGroupCount={modifierGroupCount}
            canUseDigitalMenu={canUseDigitalMenu}
            digitalMenuEnabled={settingsHook.form.enabled}
            onSelectTab={setActiveTab}
          />
        );
      case "menu":
        return (
          <MenuTab
            catalog={catalog}
            formatMoney={formatMoney}
            currencySymbol={currencySymbol}
            canUseDigitalMenu={canUseDigitalMenu}
            canUseModifiers={canUseModifiers}
            digitalMenuEnabled={settingsHook.form.enabled}
            publicMenuUrl={publicMenuUrl}
            modifierCatalog={modifierLibrary.catalog}
            modifierSaving={modifierLibrary.saving}
            modifierError={modifierLibrary.error}
            onLinkGroup={modifierLibrary.linkGroupToDish}
            onUnlinkGroup={modifierLibrary.unlinkGroupFromDish}
            onReorderGroup={modifierLibrary.reorderDishGroup}
            onCreateAndLinkGroup={handleCreateAndLinkGroup}
            onOpenOpcionesTab={() => setActiveTab("opciones")}
            dishRecipes={dishRecipe.recipes}
            dishRecipesLoading={dishRecipe.loading}
            dishRecipesSaving={dishRecipe.saving}
            dishRecipeError={dishRecipe.error}
            insumos={dishRecipe.insumos}
            insumosMap={dishRecipe.insumosMap}
            onAddDishRecipeLine={dishRecipe.addLine}
            onUpdateDishRecipeLine={dishRecipe.updateLine}
            onRemoveDishRecipeLine={dishRecipe.removeLine}
            soldOutTodayIds={soldOutTodayIds}
            menuItems={dishesHook.menuItems}
            uploadingImage={dishesHook.uploadingImage}
            onImageUpload={dishesHook.handleImageUpload}
            onSaveDigitalCustomFields={dishesHook.handleUpdateDishCustomFields}
            onToggleDigitalVisibility={dishesHook.handleToggleDishVisibility}
            assignedMenuId={calendarHook.assignedMenu?.id ?? null}
            onOpenHorariosTab={() => setActiveTab("horarios")}
            onNavigateToMenuEditor={(menuId) => navigate(`/menu-links/menus/${menuId}`)}
          />
        );
      case "opciones":
        return (
          <OpcionesTab
            library={modifierLibrary}
            platos={catalog.platos}
            formatMoney={formatMoney}
            currencySymbol={currencySymbol}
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
            onNavigateToMenuEditor={(menuId) => navigate(`/menu-links/menus/${menuId}`)}
          />
        );
      case "apariencia":
        return (
          <AparienciaTab
            form={settingsHook.form}
            onUpdateField={settingsHook.updateField}
            contactErrors={settingsHook.contactErrors}
            deliverySurchargeErrors={settingsHook.deliverySurchargeErrors}
            categories={collectDeliverySurchargeCategories(catalog.platos)}
            savingSettings={settingsHook.savingSettings}
            onSubmit={settingsHook.handleSaveSettings}
          />
        );
      case "enlace":
        return (
          <EnlaceTab
            tenantId={tenantId}
            sucursalId={activeSucursalId}
            enabled={settingsHook.form.enabled}
            canUseCompanyLinks={canUseCompanyLinks}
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
            enabled={settingsHook.form.enabled}
            slug={settingsHook.form.slug}
            whatsapp={settingsHook.form.whatsapp}
            onGoToPedidos={() => navigate("/pedidos")}
            onOpenApariencia={() => setActiveTab("apariencia")}
          />
        );
    }
  };

  const renderPanel = () => {
    if (activeTabDef.feature) {
      if (authLoading) {
        return (
          <div className="p-8 rounded-2xl border border-border bg-card flex items-center justify-center text-muted-foreground text-xs font-['Space_Grotesk']">
            Verificando permisos de plan...
          </div>
        );
      }
      if (isTabLocked) {
        return <LockedTabPanel />;
      }
      if (adminData.loading && activeTab !== "opciones") {
        return (
          <div className="p-8 rounded-2xl border border-border bg-card flex flex-col items-center justify-center gap-3 text-muted-foreground">
            <RefreshCw className="size-6 animate-spin text-primary" />
            <span className="text-xs font-semibold font-['Space_Grotesk']">
              Cargando configuración del menú digital...
            </span>
          </div>
        );
      }
    }
    return renderTabContent();
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-background overflow-y-auto">
      {/* Page Header */}
      <header className="px-4 sm:px-6 pt-5 pb-0 border-b border-border bg-card/60 backdrop-blur-sm shrink-0">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold font-['Space_Grotesk'] tracking-tight text-foreground">
              Menú
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Platos, opciones y menú digital
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void catalog.reload();
              void modifierLibrary.reload();
              void dishRecipe.reload();
              void reloadSoldOutToday();
              if (canUseDigitalMenu) void adminData.loadData();
            }}
            className="p-2 rounded-[10px] border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            title="Recargar datos"
            aria-label="Recargar datos"
          >
            <RefreshCw className="size-4" />
          </button>
        </div>

        {/* Top Tabs */}
        <div
          role="tablist"
          aria-label="Secciones del menú"
          className="mt-4 flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {MENU_WORKSPACE_TABS.map((tab, index) => {
            const isActive = activeTab === tab.id;
            const isLocked = Boolean(tab.feature && !canUseFeature(plan, tab.feature));

            return (
              <button
                key={tab.id}
                id={`menu-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={`menu-tabpanel-${tab.id}`}
                tabIndex={isActive ? 0 : -1}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-xs sm:text-sm font-['Space_Grotesk'] font-bold border-b-2 transition-colors cursor-pointer bg-transparent shrink-0 ${
                  isActive
                    ? "border-primary text-primary"
                    : "border-transparent text-muted-foreground hover:text-foreground"
                }`}
              >
                <span>{tab.label}</span>
                {isLocked && (
                  <span
                    className="inline-flex items-center justify-center rounded px-1 py-0.5 bg-primary/10 text-primary"
                    title="Requiere plan superior"
                  >
                    <Lock className="size-3" aria-hidden />
                    <span className="sr-only">Bloqueado</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={tabId}
        className={
          (activeTab === "menu" || activeTab === "opciones") && !isTabLocked
            ? "flex-1 flex flex-col min-h-0 w-full"
            : "flex-1 p-4 sm:p-6 w-full"
        }
      >
        {renderPanel()}
      </div>
    </div>
  );
}
