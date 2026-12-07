import { useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../../shared/ui/tooltip";
import type {
  DigitalMenuItem,
  DishCustomFieldsInput,
} from "../../digital-menu/hooks/usePublicMenuDishes";
import type { InsumoRow, RecetaRow } from "../../inventario/lib/recipesRepo";
import { CategoryList } from "../components/CategoryList";
import { DishEditor } from "../components/DishEditor";
import { DishList, type DishStatusFilter } from "../components/DishList";
import type { useDishCatalog } from "../hooks/useDishCatalog";
import { EMPTY_MODIFIER_CATALOG } from "../hooks/useModifierLibrary";
import type { CatalogPlato, MenuCategoryRow } from "../lib/dishCatalogOps";
import type { ModifierGroup } from "../lib/modifiers";
import { buildDishModifierGroups } from "../lib/modifiersRepo";
import type { ModifierCatalog } from "../lib/modifierTypes";

type MobileCatalogStep = "categories" | "dishes" | "editor";

const EMPTY_SOLD_OUT_SET = new Set<number>();
const EMPTY_INSUMOS_MAP = new Map<string, InsumoRow>();

export function filterCatalogDishes(params: {
  platos: readonly CatalogPlato[];
  activeCategory: string;
  searchQuery: string;
  statusFilter: DishStatusFilter;
  dishGroupsMap: ReadonlyMap<number, ModifierGroup[]>;
  soldOutTodayIds: ReadonlySet<number>;
}): CatalogPlato[] {
  const {
    platos,
    activeCategory,
    searchQuery,
    statusFilter,
    dishGroupsMap,
    soldOutTodayIds,
  } = params;
  const term = searchQuery.trim().toLowerCase();

  return platos.filter((plato) => {
    if (activeCategory !== "Todos" && plato.categoria !== activeCategory) {
      return false;
    }

    const groups = dishGroupsMap.get(plato.id) ?? [];

    if (statusFilter === "with_options" && groups.length === 0) {
      return false;
    }

    if (statusFilter === "sold_out" && plato.disponible && !soldOutTodayIds.has(plato.id)) {
      return false;
    }

    if (!term) return true;

    if (
      plato.nombre.toLowerCase().includes(term) ||
      plato.categoria.toLowerCase().includes(term)
    ) {
      return true;
    }

    return groups.some(
      (group) =>
        group.name.toLowerCase().includes(term) ||
        group.options.some((opt) => opt.name.toLowerCase().includes(term))
    );
  });
}

export interface MenuTabProps {
  catalog: ReturnType<typeof useDishCatalog>;
  formatMoney: (n: number) => string;
  currencySymbol: string;
  canUseDigitalMenu: boolean;
  canUseModifiers?: boolean;
  digitalMenuEnabled?: boolean;
  publicMenuUrl?: string;
  modifierCatalog?: ModifierCatalog;
  modifierSaving?: boolean;
  modifierError?: string;
  onLinkGroup?: (platoId: number, groupId: string) => Promise<boolean>;
  onUnlinkGroup?: (linkId: string) => Promise<boolean>;
  onReorderGroup?: (
    platoId: number,
    linkId: string,
    direction: "up" | "down"
  ) => Promise<boolean>;
  onCreateAndLinkGroup?: (platoId: number) => Promise<void>;
  onOpenOpcionesTab?: () => void;
  dishRecipes?: readonly RecetaRow[];
  dishRecipesLoading?: boolean;
  dishRecipesSaving?: boolean;
  dishRecipeError?: string;
  insumos?: readonly InsumoRow[];
  insumosMap?: ReadonlyMap<string, InsumoRow>;
  onAddDishRecipeLine?: (input: {
    platoId: number;
    insumoId: string;
    cantidad: number;
    unidad: string;
  }) => Promise<boolean>;
  onUpdateDishRecipeLine?: (input: {
    id: string;
    platoId: number;
    insumoId: string;
    cantidad: number;
    unidad: string;
  }) => Promise<boolean>;
  onRemoveDishRecipeLine?: (id: string) => Promise<boolean>;
  soldOutTodayIds?: ReadonlySet<number>;
  menuItems: DigitalMenuItem[];
  uploadingImage: boolean;
  onImageUpload: (file: File, platoId: number) => Promise<string | null>;
  onSaveDigitalCustomFields: (plato: CatalogPlato, values: DishCustomFieldsInput) => Promise<void>;
  onToggleDigitalVisibility: (platoId: number, visible: boolean) => Promise<void>;
  assignedMenuId: string | null;
  onOpenHorariosTab: () => void;
  onNavigateToMenuEditor: (menuId: string) => void;
}

export function MenuTab({
  catalog,
  formatMoney,
  currencySymbol,
  canUseDigitalMenu,
  canUseModifiers = false,
  digitalMenuEnabled = false,
  publicMenuUrl = "",
  modifierCatalog = EMPTY_MODIFIER_CATALOG,
  modifierSaving = false,
  modifierError = "",
  onLinkGroup,
  onUnlinkGroup,
  onReorderGroup,
  onCreateAndLinkGroup,
  onOpenOpcionesTab,
  dishRecipes = [],
  dishRecipesLoading = false,
  dishRecipesSaving = false,
  dishRecipeError = "",
  insumos = [],
  insumosMap = EMPTY_INSUMOS_MAP,
  onAddDishRecipeLine,
  onUpdateDishRecipeLine,
  onRemoveDishRecipeLine,
  soldOutTodayIds = EMPTY_SOLD_OUT_SET,
  menuItems,
  uploadingImage,
  onImageUpload,
  onSaveDigitalCustomFields,
  onToggleDigitalVisibility,
  assignedMenuId,
  onOpenHorariosTab,
  onNavigateToMenuEditor,
}: MenuTabProps) {
  const [mobileStep, setMobileStep] = useState<MobileCatalogStep>("categories");
  const [statusFilter, setStatusFilter] = useState<DishStatusFilter>("all");
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({ open: false, title: "Confirmar", message: "", onConfirm: () => {} });

  const dishGroupsMap = useMemo(() => {
    const map = new Map<number, ModifierGroup[]>();
    if (!canUseModifiers) return map;
    for (const plato of catalog.platos) {
      map.set(plato.id, buildDishModifierGroups(plato.id, modifierCatalog));
    }
    return map;
  }, [canUseModifiers, catalog.platos, modifierCatalog]);

  const menuItemByPlatoId = useMemo(() => {
    const map = new Map<number, DigitalMenuItem>();
    for (const item of menuItems) {
      map.set(item.plato_id, item);
    }
    return map;
  }, [menuItems]);

  const filteredDishes = useMemo(
    () =>
      filterCatalogDishes({
        platos: catalog.platos,
        activeCategory: catalog.activeFilter,
        searchQuery: catalog.searchQuery,
        statusFilter,
        dishGroupsMap,
        soldOutTodayIds,
      }),
    [
      catalog.platos,
      catalog.activeFilter,
      catalog.searchQuery,
      statusFilter,
      dishGroupsMap,
      soldOutTodayIds,
    ]
  );

  const canPreview = Boolean(canUseDigitalMenu && digitalMenuEnabled && publicMenuUrl);
  const previewDisabledTooltip = !canUseDigitalMenu
    ? "Disponible desde el plan Profesional con el menú digital activo"
    : !digitalMenuEnabled
      ? "Activa el menú digital en Apariencia para ver la vista previa"
      : "Configura el enlace público en Apariencia para ver la vista previa";

  const handleRequestDeleteDish = (plato: CatalogPlato) => {
    setConfirmState({
      open: true,
      title: "Eliminar Plato",
      message: `¿Estás seguro de eliminar "${plato.nombre}"? Esta acción no se puede deshacer.`,
      onConfirm: () => {
        void catalog.handleDelete(plato.id).then((ok) => {
          if (ok) {
            setMobileStep("dishes");
            toast.success(`Plato "${plato.nombre}" eliminado.`);
          }
        });
      },
    });
  };

  const handleRequestDeleteCategory = (category: MenuCategoryRow, assignedCount: number) => {
    if (assignedCount > 0 && category.nombre === "General") {
      catalog.setCategoryError("No puedes eliminar General mientras tenga platos asignados.");
      return;
    }
    const message =
      assignedCount > 0
        ? `¿Eliminar "${category.nombre}"?\n\n${assignedCount} plato(s) pasarán a General.`
        : `¿Eliminar categoría "${category.nombre}"?`;

    setConfirmState({
      open: true,
      title: "Eliminar Categoría",
      message,
      onConfirm: () => {
        void catalog.handleDeleteCategory(category);
      },
    });
  };

  if (catalog.loading) {
    return (
      <div className="p-10 m-4 sm:m-6 rounded-[12px] border border-border bg-card flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <RefreshCw className="size-5 animate-spin text-primary" />
        <span className="text-xs font-semibold font-['Space_Grotesk']">
          Cargando carta y categorías...
        </span>
      </div>
    );
  }

  const selectedDishGroups = catalog.selected
    ? (dishGroupsMap.get(catalog.selected.id) ?? [])
    : [];

  return (
    <>
      <div className="flex-1 flex flex-col min-h-0">
        {/* Workspace header row */}
        <div className="min-h-[64px] border-b border-border px-4 sm:px-5 py-2.5 flex flex-wrap items-center gap-3 bg-background shrink-0">
          <nav
            aria-label="Ruta del catálogo"
            className="text-xs text-muted-foreground flex items-center gap-1.5 min-w-0"
          >
            <span>Menú</span>
            <span className="text-muted-foreground/60" aria-hidden="true">
              ›
            </span>
            <span className="font-semibold text-foreground truncate">{catalog.activeFilter}</span>
          </nav>

          <div className="flex-1 min-w-[8px]" />

          <label className="flex items-center gap-2 w-full sm:w-[260px] h-[38px] rounded-[10px] border border-border bg-card px-3 text-muted-foreground focus-within:border-primary transition-colors">
            <Search className="size-4 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={catalog.searchQuery}
              onChange={(e) => catalog.setSearchQuery(e.target.value)}
              placeholder="Buscar plato u opción…"
              aria-label="Buscar plato u opción"
              className="w-full bg-transparent border-0 outline-none text-[13px] text-foreground placeholder:text-muted-foreground"
            />
          </label>

          {canPreview ? (
            <button
              type="button"
              onClick={() => window.open(publicMenuUrl, "_blank", "noopener,noreferrer")}
              className="h-[38px] px-3.5 rounded-[10px] border border-border bg-card hover:bg-muted text-foreground font-semibold text-[13px] transition-colors cursor-pointer whitespace-nowrap"
            >
              Vista previa
            </button>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={0} className="inline-flex">
                  <button
                    type="button"
                    disabled
                    title={previewDisabledTooltip}
                    aria-label={`Vista previa (${previewDisabledTooltip})`}
                    className="h-[38px] px-3.5 rounded-[10px] border border-border bg-card text-muted-foreground font-semibold text-[13px] opacity-55 cursor-not-allowed whitespace-nowrap"
                  >
                    Vista previa
                  </button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{previewDisabledTooltip}</TooltipContent>
            </Tooltip>
          )}

          <button
            type="button"
            onClick={() => {
              catalog.openAdd();
              setMobileStep("editor");
            }}
            className="h-[38px] px-4 rounded-[10px] bg-primary text-primary-foreground font-bold text-[13px] hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap"
          >
            + Plato
          </button>
        </div>

        {/* 3-column workspace */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <div
            className={`${
              mobileStep === "categories" ? "flex" : "hidden lg:flex"
            } flex-col lg:w-[200px] lg:border-r border-border shrink-0 min-h-0`}
          >
            <CategoryList
              categories={catalog.categories}
              menuCategories={catalog.menuCategories}
              platos={catalog.platos}
              activeFilter={catalog.activeFilter}
              categoryDraft={catalog.categoryDraft}
              onCategoryDraftChange={catalog.setCategoryDraft}
              categoryColorDraft={catalog.categoryColorDraft}
              onCategoryColorDraftChange={catalog.setCategoryColorDraft}
              editingCategoryId={catalog.editingCategoryId}
              categorySuggestions={catalog.categorySuggestions}
              categoryError={catalog.categoryError}
              saving={catalog.saving}
              onSelectCategory={(cat) => {
                catalog.setActiveFilter(cat);
                setMobileStep("dishes");
              }}
              onStartEditCategory={catalog.startEditCategory}
              onResetCategoryForm={catalog.resetCategoryForm}
              onSaveCategory={catalog.handleSaveCategory}
              onRequestDeleteCategory={handleRequestDeleteCategory}
              onUseSuggestion={catalog.handleUseCategorySuggestion}
            />
          </div>

          <div
            className={`${
              mobileStep === "dishes" ? "flex" : "hidden lg:flex"
            } flex-col flex-1 min-w-0 min-h-0`}
          >
            <DishList
              activeFilter={catalog.activeFilter}
              searchQuery={catalog.searchQuery}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              platos={filteredDishes}
              selectedId={catalog.selectedId}
              mode={catalog.mode}
              dishGroupsMap={dishGroupsMap}
              menuItemByPlatoId={menuItemByPlatoId}
              soldOutTodayIds={soldOutTodayIds}
              formatMoney={formatMoney}
              onSelectDish={(plato) => {
                catalog.openEdit(plato);
                setMobileStep("editor");
              }}
              onAddDish={() => {
                catalog.openAdd();
                setMobileStep("editor");
              }}
              onBackToCategories={() => setMobileStep("categories")}
            />
          </div>

          <div
            className={`${
              mobileStep === "editor" ? "flex" : "hidden lg:flex"
            } flex-col lg:w-[460px] lg:border-l border-border bg-card shrink-0 min-h-0`}
          >
            <DishEditor
              mode={catalog.mode}
              selected={catalog.selected}
              form={catalog.form}
              onFormChange={catalog.setForm}
              categoryOptions={catalog.categoryOptions}
              currencySymbol={currencySymbol}
              formatMoney={formatMoney}
              dishGroups={selectedDishGroups}
              canUseModifiers={canUseModifiers}
              modifierCatalog={modifierCatalog}
              modifierSaving={modifierSaving}
              modifierError={modifierError}
              onLinkGroup={onLinkGroup}
              onUnlinkGroup={onUnlinkGroup}
              onReorderGroup={onReorderGroup}
              onCreateAndLinkGroup={onCreateAndLinkGroup}
              onOpenOpcionesTab={onOpenOpcionesTab}
              dishRecipes={dishRecipes}
              dishRecipesLoading={dishRecipesLoading}
              dishRecipesSaving={dishRecipesSaving}
              dishRecipeError={dishRecipeError}
              insumos={insumos}
              insumosMap={insumosMap}
              onAddDishRecipeLine={onAddDishRecipeLine}
              onUpdateDishRecipeLine={onUpdateDishRecipeLine}
              onRemoveDishRecipeLine={onRemoveDishRecipeLine}
              saving={catalog.saving}
              error={catalog.error}
              onSave={catalog.handleSave}
              onRequestDelete={handleRequestDeleteDish}
              onClose={() => {
                catalog.closeEditor();
                setMobileStep("dishes");
              }}
              onBackToDishes={() => setMobileStep("dishes")}
              canUseDigitalMenu={canUseDigitalMenu}
              customItem={
                catalog.selected ? (menuItemByPlatoId.get(catalog.selected.id) ?? null) : null
              }
              uploadingImage={uploadingImage}
              onImageUpload={onImageUpload}
              onSaveDigitalCustomFields={onSaveDigitalCustomFields}
              onToggleDigitalVisibility={onToggleDigitalVisibility}
              assignedMenuId={assignedMenuId}
              onOpenHorariosTab={onOpenHorariosTab}
              onNavigateToMenuEditor={onNavigateToMenuEditor}
            />
          </div>
        </div>
      </div>

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        onConfirm={() => {
          confirmState.onConfirm();
          setConfirmState((s) => ({ ...s, open: false }));
        }}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
        variant="danger"
      />
    </>
  );
}
