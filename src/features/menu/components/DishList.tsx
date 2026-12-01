import { ArrowLeft, Plus, Search } from "lucide-react";
import type { CatalogPlato, DishEditorMode } from "../hooks/useDishCatalog";

export interface DishListProps {
  activeFilter: string;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  platos: CatalogPlato[];
  selectedId: number | null;
  mode: DishEditorMode;
  getCatColor: (categoryName: string) => string;
  formatMoney: (amount: number) => string;
  onSelectDish: (plato: CatalogPlato) => void;
  onAddDish: () => void;
  onBackToCategories?: () => void;
}

export function DishList({
  activeFilter,
  searchQuery,
  onSearchQueryChange,
  platos,
  selectedId,
  mode,
  getCatColor,
  formatMoney,
  onSelectDish,
  onAddDish,
  onBackToCategories,
}: DishListProps) {
  return (
    <section
      aria-label="Lista de platos"
      className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm min-w-0 h-full"
    >
      {/* Mobile back button */}
      {onBackToCategories && (
        <div className="flex items-center justify-between lg:hidden pb-2 border-b border-border">
          <button
            type="button"
            onClick={onBackToCategories}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
          >
            <ArrowLeft className="size-3.5" />
            <span>Categorías</span>
          </button>
          <span className="text-xs font-bold text-foreground truncate">{activeFilter}</span>
        </div>
      )}

      {/* Search & New Dish CTA */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Buscar plato o categoría..."
            aria-label="Buscar plato o categoría"
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-muted/50 border border-border text-xs text-foreground focus:outline-none focus:border-primary"
          />
        </div>
        <button
          type="button"
          onClick={onAddDish}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 font-['Space_Grotesk'] text-xs font-bold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer shrink-0 shadow-sm"
        >
          <Plus className="size-3.5" />
          <span>Nuevo plato</span>
        </button>
      </div>

      {/* Category summary header */}
      <div className="flex items-center justify-between text-xs text-muted-foreground px-0.5">
        <span className="font-semibold text-foreground">{activeFilter}</span>
        <span>
          {platos.length} {platos.length === 1 ? "plato" : "platos"}
        </span>
      </div>

      {/* Dish cards */}
      {platos.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 py-12 text-center rounded-xl border border-dashed border-border bg-muted/20">
          <p className="text-xs text-muted-foreground">
            {searchQuery.trim()
              ? "No se encontraron platos con ese criterio."
              : "Sin platos en esta categoría."}
          </p>
          <button
            type="button"
            onClick={onAddDish}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>Agregar primer plato</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5 overflow-y-auto pr-0.5 content-start">
          {platos.map((plato) => {
            const isSelected = selectedId === plato.id && mode === "edit";
            const cc = getCatColor(plato.categoria);
            return (
              <button
                key={plato.id}
                type="button"
                onClick={() => onSelectDish(plato)}
                className={`text-left rounded-xl border p-3 flex flex-col justify-between gap-2 transition-all cursor-pointer bg-card hover:bg-muted/30 ${
                  isSelected
                    ? "border-primary ring-2 ring-primary/20"
                    : "border-border"
                } ${!plato.disponible ? "opacity-60" : ""}`}
                style={{ borderTopWidth: "3px", borderTopColor: cc }}
              >
                <div className="flex flex-col gap-1.5 w-full">
                  <div className="flex items-center gap-1 flex-wrap">
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                      style={{ backgroundColor: `${cc}18`, color: cc }}
                    >
                      {plato.categoria}
                    </span>
                    {!plato.va_a_cocina && (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase bg-green-500/10 text-green-600 dark:text-green-400">
                        Directo
                      </span>
                    )}
                    {plato.is_extra && (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase bg-primary/10 text-primary">
                        Extra
                      </span>
                    )}
                    {!plato.disponible && (
                      <span className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase bg-destructive/10 text-destructive">
                        Agotado
                      </span>
                    )}
                  </div>
                  <span className="font-['Space_Grotesk'] text-xs font-bold text-foreground line-clamp-2 leading-snug">
                    {plato.nombre}
                  </span>
                </div>
                <span className="font-['Space_Grotesk'] text-sm font-bold" style={{ color: cc }}>
                  {formatMoney(plato.precio)}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
