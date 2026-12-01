import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";
import type {
  DigitalMenuItem,
  DishCustomFieldsInput,
} from "../../digital-menu/hooks/usePublicMenuDishes";
import { CategoryList } from "../components/CategoryList";
import { DishEditor } from "../components/DishEditor";
import { DishList } from "../components/DishList";
import type { useDishCatalog } from "../hooks/useDishCatalog";
import type { CatalogPlato, MenuCategoryRow } from "../lib/dishCatalogOps";

type MobileCatalogStep = "categories" | "dishes" | "editor";

export interface MenuTabProps {
  catalog: ReturnType<typeof useDishCatalog>;
  formatMoney: (n: number) => string;
  currencySymbol: string;
  canUseDigitalMenu: boolean;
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
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({ open: false, title: "Confirmar", message: "", onConfirm: () => {} });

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
      <div className="p-10 rounded-2xl border border-border bg-card flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <RefreshCw className="size-5 animate-spin text-primary" />
        <span className="text-xs font-semibold font-['Space_Grotesk']">
          Cargando carta y categorías...
        </span>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)_440px] gap-4 items-start">
        <div className={mobileStep === "categories" ? "block" : "hidden lg:block"}>
          <CategoryList
            categories={catalog.categories}
            menuCategories={catalog.menuCategories}
            platos={catalog.platos}
            activeFilter={catalog.activeFilter}
            getCatColor={catalog.getCatColor}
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

        <div className={mobileStep === "dishes" ? "block" : "hidden lg:block"}>
          <DishList
            activeFilter={catalog.activeFilter}
            searchQuery={catalog.searchQuery}
            onSearchQueryChange={catalog.setSearchQuery}
            platos={catalog.filteredPlatos}
            selectedId={catalog.selectedId}
            mode={catalog.mode}
            getCatColor={catalog.getCatColor}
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

        <div className={mobileStep === "editor" ? "block" : "hidden lg:block"}>
          <DishEditor
            mode={catalog.mode}
            selected={catalog.selected}
            form={catalog.form}
            onFormChange={catalog.setForm}
            categoryOptions={catalog.categoryOptions}
            currencySymbol={currencySymbol}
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
              catalog.selected
                ? menuItems.find((mi) => mi.plato_id === catalog.selected?.id)
                : null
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
