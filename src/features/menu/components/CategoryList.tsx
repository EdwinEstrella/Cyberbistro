import { useState } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { suggestCategoryColor } from "../../../shared/lib/menuCategories";
import type { CatalogPlato, MenuCategoryRow } from "../hooks/useDishCatalog";
import { sameCategory } from "../lib/dishCatalogOps";
import { DISH_DRAG_TYPE } from "./DishList";

export interface CategoryListProps {
  categories: string[];
  allCategories: MenuCategoryRow[];
  platos: CatalogPlato[];
  activeFilter: string;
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
  onDropDish?: (platoId: number, category: string) => void;
}

export function CategoryList({
  categories,
  allCategories,
  platos,
  activeFilter,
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
  onDropDish,
}: CategoryListProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const isFormVisible = formOpen || editingCategoryId !== null;
  const rowByName = new Map(
    allCategories.map((category) => [category.nombre.toLowerCase(), category])
  );

  const countFor = (categoryName: string) => {
    if (categoryName === "Todos") return platos.length;
    return platos.filter((p) => sameCategory(p.categoria, categoryName)).length;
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
      className="flex flex-col gap-1 px-2.5 py-4 h-full overflow-y-auto"
    >
      <div className="text-[10px] tracking-[0.1em] uppercase text-muted-foreground font-bold px-2 pb-2">
        Categorías
      </div>

      {categoryError && !isFormVisible && (
        <div className="rounded-[10px] border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-[11px] text-destructive mb-1">
          {categoryError}
        </div>
      )}

      <div className="flex flex-col gap-1">
        {categories.map((cat) => {
          const isAll = cat === "Todos";
          const isActive = activeFilter === cat;
          const count = countFor(cat);
          const row = isAll ? undefined : rowByName.get(cat.toLowerCase());

          return (
            <div
              key={cat}
              onDragOver={(e) => {
                if (isAll || !onDropDish || !e.dataTransfer.types.includes(DISH_DRAG_TYPE)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setDropTarget(cat);
              }}
              onDragLeave={() => setDropTarget((current) => (current === cat ? null : current))}
              onDrop={(e) => {
                const platoId = Number(e.dataTransfer.getData(DISH_DRAG_TYPE));
                setDropTarget(null);
                if (isAll || !onDropDish || !platoId) return;
                e.preventDefault();
                onDropDish(platoId, cat);
              }}
              className={`group flex items-center gap-1 rounded-[10px] px-2.5 py-2.5 transition-colors ${
                dropTarget === cat
                  ? "bg-primary/15 border border-primary text-foreground"
                  : isActive
                  ? "bg-card border border-border font-semibold text-foreground"
                  : "border border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/40"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectCategory(cat)}
                className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer bg-transparent border-none p-0 text-[13px]"
              >
                <span className="flex items-center gap-2 min-w-0">
                  {row && (
                    <span
                      aria-hidden="true"
                      className="size-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: row.color }}
                    />
                  )}
                  <span className="truncate">{cat}</span>
                </span>
                <span
                  className={`text-xs tabular-nums shrink-0 ${
                    isActive ? "text-muted-foreground font-medium" : "text-muted-foreground/70"
                  }`}
                >
                  {count}
                </span>
              </button>

              {row && (
                <div className="flex items-center gap-0.5 shrink-0 opacity-60 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={() => {
                      onStartEditCategory(row);
                      setFormOpen(true);
                    }}
                    aria-label={`Editar categoría ${row.nombre}`}
                    className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                  >
                    <Pencil className="size-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRequestDeleteCategory(row, count)}
                    aria-label={`Eliminar categoría ${row.nombre}`}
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
        className="mt-2 h-9 w-full rounded-[10px] border border-dashed border-border bg-transparent px-2.5 text-[13px] font-medium text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors cursor-pointer"
      >
        + Categoría
      </button>

      <p className="hidden lg:block px-2 pt-2 text-[11px] leading-snug text-muted-foreground">
        Arrastra un plato hasta una categoría para moverlo.
      </p>

      {isFormVisible && (
        <div className="mt-2 rounded-[10px] border border-border bg-card p-2.5 flex flex-col gap-2">
          {categoryError && (
            <div className="rounded-[8px] border border-destructive/30 bg-destructive/10 px-2 py-1 text-[11px] text-destructive">
              {categoryError}
            </div>
          )}
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={categoryDraft}
              onChange={(e) => {
                onCategoryDraftChange(e.target.value);
                if (!editingCategoryId) {
                  onCategoryColorDraftChange(suggestCategoryColor(e.target.value));
                }
              }}
              aria-label={editingCategoryId ? "Nombre de categoría" : "Nueva categoría"}
              placeholder="Ej. Parrilla"
              className="flex-1 min-w-0 h-8 rounded-[8px] border border-border bg-background px-2 text-xs text-foreground focus:outline-none focus:border-primary"
            />
            <input
              type="color"
              value={categoryColorDraft}
              onChange={(e) => onCategoryColorDraftChange(e.target.value)}
              aria-label="Color de categoría"
              className="size-8 shrink-0 rounded-[8px] border border-border bg-transparent p-0.5 cursor-pointer"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="flex-1 h-7 rounded-[8px] bg-primary px-2 text-[11px] font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Guardando..." : editingCategoryId ? "Guardar" : "Crear"}
            </button>
            <button
              type="button"
              onClick={handleCancel}
              className="h-7 rounded-[8px] border border-border bg-background px-2 text-[11px] font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Cancelar
            </button>
          </div>
          {!editingCategoryId && categorySuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-1 border-t border-border/60">
              {categorySuggestions.slice(0, 6).map((name) => (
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
          )}
        </div>
      )}
    </aside>
  );
}
