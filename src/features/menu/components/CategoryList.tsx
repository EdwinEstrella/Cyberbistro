import { useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { suggestCategoryColor } from "../../../shared/lib/menuCategories";
import type { CatalogPlato, MenuCategoryRow } from "../hooks/useDishCatalog";

export interface CategoryListProps {
  categories: string[];
  menuCategories: MenuCategoryRow[];
  platos: CatalogPlato[];
  activeFilter: string;
  getCatColor: (categoryName: string) => string;
  categoryDraft: string;
  onCategoryDraftChange: (value: string) => void;
  categoryColorDraft: string;
  onCategoryColorDraftChange: (value: string) => void;
  editingCategoryId: string | null;
  categorySuggestions: string[];
  categoryError: string;
  saving: boolean;
  onSelectCategory: (category: string) => void;
  onStartEditCategory: (category: MenuCategoryRow) => void;
  onResetCategoryForm: () => void;
  onSaveCategory: () => Promise<boolean>;
  onRequestDeleteCategory: (category: MenuCategoryRow, assignedCount: number) => void;
  onUseSuggestion: (name: string) => Promise<boolean>;
}

export function CategoryList({
  categories,
  menuCategories,
  platos,
  activeFilter,
  getCatColor,
  categoryDraft,
  onCategoryDraftChange,
  categoryColorDraft,
  onCategoryColorDraftChange,
  editingCategoryId,
  categorySuggestions,
  categoryError,
  saving,
  onSelectCategory,
  onStartEditCategory,
  onResetCategoryForm,
  onSaveCategory,
  onRequestDeleteCategory,
  onUseSuggestion,
}: CategoryListProps) {
  const [formOpen, setFormOpen] = useState(false);

  const isFormVisible = formOpen || editingCategoryId !== null;
  const rowByName = new Map(
    menuCategories.map((category) => [category.nombre.toLowerCase(), category])
  );

  const countFor = (categoryName: string) => {
    if (categoryName === "Todos") return platos.length;
    return platos.filter((p) => p.categoria === categoryName).length;
  };

  const handleSave = async () => {
    const ok = await onSaveCategory();
    if (ok) {
      setFormOpen(false);
    }
  };

  const handleCancel = () => {
    onResetCategoryForm();
    setFormOpen(false);
  };

  return (
    <aside
      aria-label="Categorías del menú"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3 shadow-sm h-full"
    >
      <div className="flex items-center justify-between gap-2 px-1">
        <h2 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
          Categorías
        </h2>
        <button
          type="button"
          onClick={() => {
            if (isFormVisible) {
              handleCancel();
            } else {
              onResetCategoryForm();
              setFormOpen(true);
            }
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/60 px-2 py-1 text-[11px] font-semibold text-foreground hover:bg-muted transition-colors cursor-pointer"
          aria-label={isFormVisible ? "Cerrar formulario de categoría" : "Nueva categoría"}
        >
          {isFormVisible ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
          <span>{isFormVisible ? "Cerrar" : "Nueva"}</span>
        </button>
      </div>

      {isFormVisible && (
        <div className="rounded-xl border border-border bg-muted/30 p-3 flex flex-col gap-2.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {editingCategoryId ? "Editar categoría" : "Nueva categoría"}
          </div>
          {categoryError && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
              {categoryError}
            </div>
          )}
          <input
            type="text"
            value={categoryDraft}
            onChange={(e) => {
              onCategoryDraftChange(e.target.value);
              if (!editingCategoryId) {
                onCategoryColorDraftChange(suggestCategoryColor(e.target.value));
              }
            }}
            placeholder="Ej. Parrilla"
            className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary"
          />
          <div className="flex items-center gap-2">
            <input
              type="color"
              value={categoryColorDraft}
              onChange={(e) => onCategoryColorDraftChange(e.target.value)}
              aria-label="Color de categoría"
              className="h-8 w-10 rounded-lg border border-border bg-transparent p-0.5 cursor-pointer"
            />
            <span className="text-[11px] font-mono text-muted-foreground">
              {categoryColorDraft}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="flex-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Guardando..." : editingCategoryId ? "Guardar" : "Crear"}
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Cancelar
            </button>
          </div>
          {!editingCategoryId && categorySuggestions.length > 0 && (
            <div className="pt-1 border-t border-border/60">
              <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                Sugeridas
              </div>
              <div className="flex flex-wrap gap-1">
                {categorySuggestions.slice(0, 8).map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => void onUseSuggestion(name)}
                    className="rounded-full border border-border bg-background px-2 py-0.5 text-[10px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    + {name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {!isFormVisible && categoryError && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive">
          {categoryError}
        </div>
      )}

      <div className="flex flex-col gap-1 overflow-y-auto pr-0.5">
        {categories.map((cat) => {
          const isAll = cat === "Todos";
          const isActive = activeFilter === cat;
          const count = countFor(cat);
          const color = isAll ? undefined : getCatColor(cat);
          const persistedRow = isAll ? undefined : rowByName.get(cat.toLowerCase());

          return (
            <div
              key={cat}
              className={`group flex items-center gap-1.5 rounded-xl px-2 py-1.5 transition-colors ${
                isActive
                  ? "bg-primary/10 text-primary border border-primary/25"
                  : "hover:bg-muted/60 text-foreground border border-transparent"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectCategory(cat)}
                className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer bg-transparent border-none p-0"
              >
                {color ? (
                  <span
                    className="size-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: color }}
                    aria-hidden
                  />
                ) : (
                  <span className="size-2.5 rounded-full shrink-0 bg-muted-foreground/40" aria-hidden />
                )}
                <span className="text-xs font-semibold truncate flex-1">{cat}</span>
                <span className="text-[11px] text-muted-foreground tabular-nums shrink-0">
                  {count}
                </span>
              </button>

              {persistedRow && (
                <div className="flex items-center gap-0.5 shrink-0 opacity-80 group-hover:opacity-100">
                  <button
                    type="button"
                    onClick={() => {
                      onStartEditCategory(persistedRow);
                      setFormOpen(true);
                    }}
                    aria-label={`Editar categoría ${persistedRow.nombre}`}
                    className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                  >
                    <Pencil className="size-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestDeleteCategory(persistedRow, count)}
                    aria-label={`Eliminar categoría ${persistedRow.nombre}`}
                    className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                  >
                    <Trash2 className="size-3" />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
