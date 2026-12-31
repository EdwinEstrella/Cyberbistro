import { useCallback } from "react";
import { useSearchParams } from "react-router";
import { useAuth } from "../../shared/hooks/useAuth";
import { useSucursal } from "../../app/context/SucursalContext";
import { useTenantCurrency } from "../../shared/hooks/useTenantCurrency";
import { canUseFeature } from "../../shared/lib/planFeatures";
import { LockedTabPanel } from "./components/LockedTabPanel";
import { WorkspaceHeader } from "./components/WorkspaceHeader";
import { useDishCatalog } from "./hooks/useDishCatalog";
import { useDishRecipe } from "./hooks/useDishRecipe";
import { useModifierLibrary } from "./hooks/useModifierLibrary";
import { MenuTab } from "./tabs/MenuTab";
import { OpcionesTab } from "./tabs/OpcionesTab";

export type MenuWorkspaceTabId = "menu" | "opciones";

export function resolveMenuWorkspaceTab(rawTab: string | null): MenuWorkspaceTabId {
  return rawTab === "opciones" ? "opciones" : "menu";
}

/** The restaurant's own menu: what the POS, the waiters and the kitchen work with. */
export function MenuWorkspacePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { tenantId, plan, loading: authLoading } = useAuth();
  const { activeSucursalId, loading: sucursalLoading } = useSucursal();
  const { formatMoney, currencySymbol } = useTenantCurrency();

  const activeTab = resolveMenuWorkspaceTab(searchParams.get("tab"));
  const canUseModifiers = canUseFeature(plan, "menu_modifiers");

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

  const setActiveTab = useCallback(
    (tabId: MenuWorkspaceTabId) => {
      const next = new URLSearchParams(searchParams);
      next.set("tab", tabId);
      setSearchParams(next, { replace: false });
    },
    [searchParams, setSearchParams]
  );

  if (!tenantId) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm font-['Space_Grotesk'] p-8">
        Inicia sesión para administrar el menú.
      </div>
    );
  }

  const handleCreateAndLinkGroup = async (platoId: number) => {
    const createdId = await modifierLibrary.createGroup({ linkToPlatoId: platoId });
    if (createdId) setActiveTab("opciones");
  };

  const renderPanel = () => {
    if (activeTab === "menu") {
      return (
        <MenuTab
          catalog={catalog}
          formatMoney={formatMoney}
          currencySymbol={currencySymbol}
          canUseModifiers={canUseModifiers}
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
        />
      );
    }
    if (authLoading) {
      return (
        <div className="p-8 text-center text-muted-foreground text-xs font-['Space_Grotesk']">
          Verificando permisos de plan...
        </div>
      );
    }
    if (!canUseModifiers) {
      return (
        <div className="p-4 sm:p-6">
          <LockedTabPanel />
        </div>
      );
    }
    return (
      <OpcionesTab
        library={modifierLibrary}
        platos={catalog.platos}
        formatMoney={formatMoney}
        currencySymbol={currencySymbol}
      />
    );
  };

  return (
    <div className="flex-1 min-w-0 flex flex-col min-h-0 bg-background overflow-y-auto">
      <WorkspaceHeader
        title="Menú"
        subtitle="Los platos que vendes en caja, mesas y cocina"
        tabsLabel="Secciones del menú"
        tabs={[
          { id: "menu", label: "Platos y categorías" },
          { id: "opciones", label: "Opciones", locked: !canUseModifiers },
        ]}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onReload={() => {
          void catalog.reload();
          void modifierLibrary.reload();
          void dishRecipe.reload();
        }}
      />
      <div
        id={`menu-tabpanel-${activeTab}`}
        role="tabpanel"
        aria-labelledby={`menu-tab-${activeTab}`}
        className="flex-1 flex flex-col min-h-0 w-full"
      >
        {renderPanel()}
      </div>
    </div>
  );
}
