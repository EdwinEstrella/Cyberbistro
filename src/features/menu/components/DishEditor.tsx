import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Calendar, ExternalLink, Sparkles, Trash2, UtensilsCrossed, X } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";
import { DishDigitalFields } from "../../digital-menu/components/public-menu/DishDigitalFields";
import type {
  DigitalMenuItem,
  DishCustomFieldsInput,
} from "../../digital-menu/hooks/usePublicMenuDishes";
import type { InsumoRow, RecetaRow } from "../../inventario/lib/recipesRepo";
import type { CatalogPlato, DishEditorMode, DishFormState } from "../hooks/useDishCatalog";
import { EMPTY_MODIFIER_CATALOG } from "../hooks/useModifierLibrary";
import { formatOptionRecipeSummary } from "../lib/modifierLibraryHelpers";
import { priceRangeForDish, type ModifierGroup } from "../lib/modifiers";
import type { ModifierCatalog } from "../lib/modifierTypes";
import { DishOptionsPanel } from "./DishOptionsPanel";
import { DishRecipePanel, type LinkedOptionRecipeInfo } from "./DishRecipePanel";

export type DishEditorTab = "detalles" | "opciones" | "receta" | "disponibilidad";

const DISH_EDITOR_TABS: ReadonlyArray<{ id: DishEditorTab; label: string }> = [
  { id: "detalles", label: "Detalles" },
  { id: "opciones", label: "Opciones" },
  { id: "receta", label: "Receta" },
  { id: "disponibilidad", label: "Disponibilidad" },
];

const EMPTY_INSUMOS_MAP = new Map<string, InsumoRow>();
const EMPTY_MODIFIER_GROUPS: readonly ModifierGroup[] = [];

export interface DishEditorProps {
  mode: DishEditorMode;
  selected: CatalogPlato | null;
  form: DishFormState;
  onFormChange: (updater: (prev: DishFormState) => DishFormState) => void;
  categoryOptions: string[];
  currencySymbol: string;
  formatMoney?: (amount: number) => string;
  dishGroups?: readonly ModifierGroup[];
  canUseModifiers?: boolean;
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
  initialInnerTab?: DishEditorTab;
  saving: boolean;
  error: string;
  onSave: () => Promise<CatalogPlato | null>;
  onRequestDelete: (plato: CatalogPlato) => void;
  onClose: () => void;
  onBackToDishes?: () => void;
  // Optional digital-menu fields reuse
  canUseDigitalMenu: boolean;
  customItem?: DigitalMenuItem | null;
  uploadingImage?: boolean;
  onImageUpload?: (file: File, platoId: number) => Promise<string | null>;
  onSaveDigitalCustomFields?: (plato: CatalogPlato, values: DishCustomFieldsInput) => Promise<void>;
  onToggleDigitalVisibility?: (platoId: number, visible: boolean) => Promise<void>;
  assignedMenuId?: string | null;
  onOpenHorariosTab?: () => void;
  onNavigateToMenuEditor?: (menuId: string) => void;
}

export function DishEditor({
  mode,
  selected,
  form,
  onFormChange,
  categoryOptions,
  currencySymbol,
  formatMoney,
  dishGroups = [],
  canUseModifiers = false,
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
  initialInnerTab = "detalles",
  saving,
  error,
  onSave,
  onRequestDelete,
  onClose,
  onBackToDishes,
  canUseDigitalMenu,
  customItem,
  uploadingImage = false,
  onImageUpload,
  onSaveDigitalCustomFields,
  onToggleDigitalVisibility,
  assignedMenuId,
  onOpenHorariosTab,
  onNavigateToMenuEditor,
}: DishEditorProps) {
  const [innerTab, setInnerTab] = useState<DishEditorTab>(initialInnerTab);
  const [displayName, setDisplayName] = useState("");
  const [description, setDescription] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [savingCustom, setSavingCustom] = useState(false);

  useEffect(() => {
    setInnerTab(initialInnerTab);
  }, [selected?.id, mode, initialInnerTab]);

  useEffect(() => {
    if (selected) {
      setDisplayName(customItem?.display_name || selected.nombre);
      setDescription(customItem?.description || "");
      setImageUrl(customItem?.image_url || "");
    } else {
      setDisplayName("");
      setDescription("");
      setImageUrl("");
    }
  }, [selected, customItem]);

  const formatAmount = useMemo(
    () =>
      formatMoney ??
      ((amount: number) => `${currencySymbol} ${(Number.isFinite(amount) ? amount : 0).toFixed(2)}`),
    [formatMoney, currencySymbol]
  );

  const effectiveDishGroups = canUseModifiers ? dishGroups : EMPTY_MODIFIER_GROUPS;

  const linkedOptionRecipes = useMemo<LinkedOptionRecipeInfo[]>(() => {
    if (effectiveDishGroups.length === 0 || modifierCatalog.optionRecipes.length === 0) return [];
    const recipesByOption = new Map<string, typeof modifierCatalog.optionRecipes>();
    for (const row of modifierCatalog.optionRecipes) {
      const list = recipesByOption.get(row.option_id) ?? [];
      list.push(row);
      recipesByOption.set(row.option_id, list);
    }

    const result: LinkedOptionRecipeInfo[] = [];
    for (const group of effectiveDishGroups) {
      for (const option of group.options) {
        const optionRecipes = recipesByOption.get(option.id);
        if (!optionRecipes || optionRecipes.length === 0) continue;
        const summary = formatOptionRecipeSummary(optionRecipes, insumosMap);
        if (summary) {
          result.push({ optionName: option.name, summary });
        }
      }
    }
    return result;
  }, [effectiveDishGroups, modifierCatalog.optionRecipes, insumosMap]);

  if (mode === null) {
    return (
      <aside
        aria-label="Editor del plato"
        className="flex-1 bg-card p-6 flex flex-col items-center justify-center text-center gap-3 min-h-[320px]"
      >
        <div className="size-11 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
          <UtensilsCrossed className="size-5" />
        </div>
        <div className="space-y-1">
          <h3 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
            Selecciona un plato
          </h3>
          <p className="text-xs text-muted-foreground max-w-[260px]">
            Elige un plato de la lista para editar sus detalles o crea uno nuevo.
          </p>
        </div>
      </aside>
    );
  }

  const categorySelectItems = Array.from(
    new Set([...categoryOptions, form.categoria, form.is_extra ? "Extras" : ""])
  ).filter(Boolean);

  const handleSaveCustomFields = async () => {
    if (!selected || !onSaveDigitalCustomFields) return;
    setSavingCustom(true);
    try {
      await onSaveDigitalCustomFields(selected, {
        displayName,
        description,
        imageUrl,
      });
    } finally {
      setSavingCustom(false);
    }
  };

  const isDigitalVisible = customItem ? customItem.visible : form.disponible;
  const parsedPrice = Number.isFinite(parseFloat(form.precio))
    ? Math.max(0, parseFloat(form.precio))
    : (selected?.precio ?? 0);
  const priceRange = priceRangeForDish(parsedPrice, effectiveDishGroups);
  const priceRangeDisplay =
    effectiveDishGroups.length === 0 || priceRange.min === priceRange.max
      ? formatAmount(priceRange.min)
      : `${formatAmount(priceRange.min)} – ${formatAmount(priceRange.max)}`;
  const dishTitle =
    mode === "add"
      ? form.nombre.trim() || "Nuevo plato"
      : selected?.nombre || form.nombre || "Editar plato";
  const thumbnailUrl = imageUrl || customItem?.image_url || "";

  return (
    <aside aria-label="Editor del plato" className="flex-1 bg-card flex flex-col min-h-0">
      {/* Header */}
      <div className="px-5 pt-[18px] pb-0 flex items-center gap-3.5 shrink-0">
        {onBackToDishes && (
          <button
            type="button"
            onClick={onBackToDishes}
            className="lg:hidden p-1.5 rounded-[10px] border border-border text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
            aria-label="Volver a platos"
          >
            <ArrowLeft className="size-4" />
          </button>
        )}

        <div className="w-16 h-16 rounded-[12px] bg-muted border border-border/60 shrink-0 overflow-hidden flex items-center justify-center">
          {thumbnailUrl ? (
            <img src={thumbnailUrl} alt={dishTitle} className="w-full h-full object-cover" />
          ) : (
            <UtensilsCrossed
              aria-hidden="true"
              className="w-6 h-6 text-muted-foreground/70"
            />
          )}
        </div>

        <div className="flex-1 min-w-0">
          <h3 className="font-['Space_Grotesk'] font-bold text-[20px] leading-tight text-foreground truncate">
            {dishTitle}
          </h3>
          <div className="text-xs text-muted-foreground mt-0.5 truncate">
            Precio base {formatAmount(parsedPrice)} · {form.categoria || "General"}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
              form.disponible
                ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                : "bg-amber-500/12 text-amber-600 dark:text-amber-400"
            }`}
          >
            {form.disponible ? "Activo" : "Inactivo"}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar editor"
            className="p-1.5 rounded-[10px] text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {/* Inner Tabs: Detalles | Opciones | Receta | Disponibilidad */}
      <div
        role="tablist"
        aria-label="Secciones del plato"
        className="flex items-center gap-1 px-5 pt-4 border-b border-border overflow-x-auto no-scrollbar shrink-0"
      >
        {DISH_EDITOR_TABS.map((tab) => {
          const isActive = innerTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setInnerTab(tab.id)}
              className={`whitespace-nowrap px-3 py-2.5 text-[13px] border-b-2 transition-colors cursor-pointer bg-transparent ${
                isActive
                  ? "border-primary text-primary font-bold"
                  : "border-transparent text-muted-foreground hover:text-foreground font-medium"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col gap-4">
        {(error || (innerTab === "receta" && dishRecipeError)) && (
          <div className="rounded-[10px] border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
            {error || dishRecipeError}
          </div>
        )}

        {innerTab === "detalles" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="dish-name"
                className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold"
              >
                Nombre
              </label>
              <input
                id="dish-name"
                type="text"
                value={form.nombre}
                onChange={(e) => onFormChange((f) => ({ ...f, nombre: e.target.value }))}
                placeholder="Nombre del plato"
                className="w-full h-[42px] px-3 rounded-[10px] bg-background border border-border text-foreground text-[13px] font-medium focus:outline-none focus:border-primary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="dish-price"
                  className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold"
                >
                  {`Precio (${currencySymbol})`}
                </label>
                <input
                  id="dish-price"
                  type="number"
                  step="0.01"
                  value={form.precio}
                  onChange={(e) => onFormChange((f) => ({ ...f, precio: e.target.value }))}
                  placeholder="0.00"
                  className="w-full h-[42px] px-3 rounded-[10px] bg-background border border-border text-foreground text-[13px] font-medium focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold">
                  Categoría
                </span>
                <Select
                  value={form.categoria}
                  onValueChange={(val) => onFormChange((f) => ({ ...f, categoria: val }))}
                >
                  <SelectTrigger className="w-full rounded-[10px] border-border bg-background text-[13px] h-[42px]">
                    <SelectValue placeholder="Seleccionar categoría" />
                  </SelectTrigger>
                  <SelectContent className="rounded-[10px]">
                    {categorySelectItems.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-[12px] border border-border bg-background/60 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-semibold text-foreground">Disponible</div>
                <div className="text-[11px] text-muted-foreground">
                  Visible para venta en POS y pedidos
                </div>
              </div>
              <button
                type="button"
                onClick={() => onFormChange((f) => ({ ...f, disponible: !f.disponible }))}
                className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase cursor-pointer border transition-colors ${
                  form.disponible
                    ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                    : "bg-muted border-border text-muted-foreground"
                }`}
              >
                {form.disponible ? "Sí" : "No"}
              </button>
            </div>

            <div className="flex items-center justify-between rounded-[12px] border border-border bg-background/60 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-semibold text-foreground">Cocina</div>
                <div className="text-[11px] text-muted-foreground">
                  ¿Pasa por pedido de cocina?
                </div>
              </div>
              <button
                type="button"
                onClick={() => onFormChange((f) => ({ ...f, va_a_cocina: !f.va_a_cocina }))}
                className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase cursor-pointer border transition-colors ${
                  form.va_a_cocina
                    ? "bg-primary/10 border-primary/30 text-primary"
                    : "bg-muted border-border text-muted-foreground"
                }`}
              >
                {form.va_a_cocina ? "Sí" : "No"}
              </button>
            </div>

            <label className="flex items-center gap-3 rounded-[12px] border border-border bg-background/60 px-3.5 py-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.is_extra}
                onChange={(e) => {
                  const checked = e.target.checked;
                  onFormChange((f) => ({
                    ...f,
                    is_extra: checked,
                    categoria:
                      checked && (!f.categoria || f.categoria.trim() === "")
                        ? "Extras"
                        : f.categoria,
                  }));
                }}
                className="size-4 rounded accent-primary"
              />
              <div className="flex flex-col">
                <span className="text-xs font-semibold text-foreground">
                  Es un extra (se agrega a otros platos)
                </span>
                <span className="text-[11px] text-muted-foreground">
                  Disponible como adición en links con extras
                </span>
              </div>
            </label>

            {/* Reuse digital-menu customization fields when editing an existing dish */}
            {mode === "edit" && selected && canUseDigitalMenu && onSaveDigitalCustomFields && (
              <div className="rounded-[12px] border border-border bg-background/60 p-3.5 flex flex-col gap-3">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-primary" />
                  <span className="font-['Space_Grotesk'] text-xs font-bold text-foreground">
                    Personalización en menú digital
                  </span>
                </div>
                <DishDigitalFields
                  displayName={displayName}
                  onDisplayNameChange={setDisplayName}
                  displayNamePlaceholder={selected.nombre}
                  description={description}
                  onDescriptionChange={setDescription}
                  imageUrl={imageUrl}
                  uploadingImage={uploadingImage}
                  onImageUpload={
                    onImageUpload ? (file) => onImageUpload(file, selected.id) : undefined
                  }
                  onImageUrlChange={setImageUrl}
                />
                <button
                  type="button"
                  disabled={savingCustom || uploadingImage}
                  onClick={() => void handleSaveCustomFields()}
                  className="w-full h-9 rounded-[10px] border border-border bg-card hover:bg-muted px-3 text-xs font-bold text-foreground cursor-pointer disabled:opacity-50 transition-colors"
                >
                  {savingCustom ? "Guardando personalización..." : "Guardar personalización web"}
                </button>
              </div>
            )}

            {mode === "edit" && selected && (
              <button
                type="button"
                onClick={() => onRequestDelete(selected)}
                className="w-full h-10 inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-destructive/20 bg-destructive/10 text-xs font-bold text-destructive hover:bg-destructive/20 cursor-pointer transition-colors"
              >
                <Trash2 className="size-3.5" />
                <span>Eliminar Plato</span>
              </button>
            )}
          </div>
        )}

        {innerTab === "opciones" && (
          <DishOptionsPanel
            mode={mode}
            selected={selected}
            canUseModifiers={canUseModifiers}
            modifierCatalog={modifierCatalog}
            saving={modifierSaving}
            errorMessage={modifierError}
            onLinkGroup={onLinkGroup}
            onUnlinkGroup={onUnlinkGroup}
            onReorderGroup={onReorderGroup}
            onCreateAndLinkGroup={onCreateAndLinkGroup}
            onOpenOpcionesTab={onOpenOpcionesTab}
          />
        )}

        {innerTab === "receta" && (
          <DishRecipePanel
            mode={mode}
            selected={selected}
            recipes={dishRecipes}
            loading={dishRecipesLoading}
            saving={dishRecipesSaving}
            insumos={insumos}
            insumosMap={insumosMap}
            canUseModifiers={canUseModifiers}
            linkedOptionRecipes={linkedOptionRecipes}
            formatMoney={formatAmount}
            onAddRecipeLine={onAddDishRecipeLine}
            onUpdateRecipeLine={onUpdateDishRecipeLine}
            onRemoveRecipeLine={onRemoveDishRecipeLine}
          />
        )}

        {innerTab === "disponibilidad" && (
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between rounded-[12px] border border-border bg-background/60 p-3.5">
              <div>
                <div className="text-xs font-semibold text-foreground">Estado general</div>
                <div className="text-[11px] text-muted-foreground">
                  Controla si el plato está disponible en el catálogo
                </div>
              </div>
              <button
                type="button"
                onClick={() => onFormChange((f) => ({ ...f, disponible: !f.disponible }))}
                className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase cursor-pointer border ${
                  form.disponible
                    ? "bg-emerald-500/12 border-emerald-500/30 text-emerald-600 dark:text-emerald-400"
                    : "bg-muted border-border text-muted-foreground"
                }`}
              >
                {form.disponible ? "Disponible" : "No disponible"}
              </button>
            </div>

            {mode === "edit" && selected && canUseDigitalMenu && onToggleDigitalVisibility && (
              <div className="flex items-center justify-between rounded-[12px] border border-border bg-background/60 p-3.5">
                <div>
                  <div className="text-xs font-semibold text-foreground">Visible en menú web</div>
                  <div className="text-[11px] text-muted-foreground">
                    Muestra u oculta el plato en la carta pública tradicional
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isDigitalVisible}
                  onChange={(e) => void onToggleDigitalVisibility(selected.id, e.target.checked)}
                  aria-label="Visible en menú web"
                  className="size-4 rounded accent-primary cursor-pointer"
                />
              </div>
            )}

            {canUseDigitalMenu && (
              <div className="rounded-[12px] border border-border bg-background/60 p-3.5 flex flex-col gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <Calendar className="size-3.5 text-primary" />
                  <span>Agotado hoy (menú digital)</span>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Para marcar un plato como agotado solo por el servicio de hoy en el menú programado, abre el editor de calendario.
                </p>
                {assignedMenuId && onNavigateToMenuEditor ? (
                  <button
                    type="button"
                    onClick={() => onNavigateToMenuEditor(assignedMenuId)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                  >
                    <ExternalLink className="size-3.5" />
                    <span>Ir a Agotado hoy</span>
                  </button>
                ) : (
                  onOpenHorariosTab && (
                    <button
                      type="button"
                      onClick={onOpenHorariosTab}
                      className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-border bg-card px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                    >
                      <Calendar className="size-3.5" />
                      <span>Configurar en Horarios</span>
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Sticky Footer */}
      <div className="sticky bottom-0 mt-auto border-t border-border bg-card px-5 py-3.5 flex items-center gap-3 shrink-0">
        <div className="flex-1 min-w-0">
          <div className="text-[11px] text-muted-foreground">El cliente paga</div>
          <div className="font-bold text-[15px] text-foreground tabular-nums truncate">
            {priceRangeDisplay}
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void onSave()}
          className="h-10 px-[18px] rounded-[10px] bg-primary text-primary-foreground font-bold text-[13px] hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0 transition-opacity"
        >
          {saving ? "Guardando..." : "Guardar"}
        </button>
      </div>
    </aside>
  );
}
