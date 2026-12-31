import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Trash2, UtensilsCrossed, X } from "lucide-react";
import { toast } from "sonner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../../../shared/ui/select";
import type { InsumoRow, RecetaRow } from "../../inventario/lib/recipesRepo";
import type { CatalogPlato, DishEditorMode, DishFormState } from "../hooks/useDishCatalog";
import { EMPTY_MODIFIER_CATALOG } from "../hooks/useModifierLibrary";
import { formatOptionRecipeSummary } from "../lib/modifierLibraryHelpers";
import { priceRangeForDish, type ModifierGroup } from "../lib/modifiers";
import type { ModifierCatalog } from "../lib/modifierTypes";
import { DishOptionsPanel } from "./DishOptionsPanel";
import { DishRecipePanel, type LinkedOptionRecipeInfo } from "./DishRecipePanel";

export type DishEditorTab = "detalles" | "opciones" | "receta";

const DISH_EDITOR_TABS: ReadonlyArray<{ id: DishEditorTab; label: string }> = [
  { id: "detalles", label: "Detalles" },
  { id: "opciones", label: "Opciones" },
  { id: "receta", label: "Receta" },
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
}: DishEditorProps) {
  const [innerTab, setInnerTab] = useState<DishEditorTab>(initialInnerTab);
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);

  const handleSave = async () => {
    try {
      if (await onSave()) setNewCategoryOpen(false);
    } catch {
      toast.error("No se pudo guardar el plato. Intenta de nuevo.");
    }
  };

  useEffect(() => {
    setInnerTab(initialInnerTab);
    setNewCategoryOpen(false);
  }, [selected?.id, mode, initialInnerTab]);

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
            {form.disponible ? "Activo" : "Apagado"}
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

      {/* Inner tabs */}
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
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold">
                    Categoría
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onFormChange((f) => ({
                        ...f,
                        categoria: newCategoryOpen
                          ? (selected?.categoria ?? categoryOptions[0] ?? "General")
                          : "",
                      }));
                      setNewCategoryOpen(!newCategoryOpen);
                    }}
                    className="text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {newCategoryOpen ? "Elegir existente" : "+ Nueva"}
                  </button>
                </div>
                {newCategoryOpen ? (
                  <input
                    type="text"
                    autoFocus
                    value={form.categoria}
                    onChange={(e) => onFormChange((f) => ({ ...f, categoria: e.target.value }))}
                    placeholder="Ej. Parrilla"
                    aria-label="Nombre de la categoría nueva"
                    className="w-full h-[42px] px-3 rounded-[10px] bg-background border border-border text-foreground text-[13px] font-medium focus:outline-none focus:border-primary"
                  />
                ) : (
                  <Select
                    value={form.categoria}
                    onValueChange={(val) => onFormChange((f) => ({ ...f, categoria: val }))}
                  >
                    <SelectTrigger className="w-full rounded-[10px] border-border bg-background text-[13px] h-[42px]">
                      <SelectValue placeholder="Seleccionar categoría" />
                    </SelectTrigger>
                    <SelectContent className="rounded-[10px] max-h-[320px]">
                      {categorySelectItems.map((c) => (
                        <SelectItem key={c} value={c}>
                          {c}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-[12px] border border-border bg-background/60 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-semibold text-foreground">Activo</div>
                <div className="text-[11px] text-muted-foreground">
                  Apagado no sale en caja, en mesas ni en la web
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
          onClick={() => void handleSave()}
          className="h-10 px-[18px] rounded-[10px] bg-primary text-primary-foreground font-bold text-[13px] hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0 transition-opacity"
        >
          {saving ? "Guardando..." : "Guardar"}
        </button>
      </div>
    </aside>
  );
}
