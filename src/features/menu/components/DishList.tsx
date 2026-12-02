import { ArrowLeft, Plus, UtensilsCrossed } from "lucide-react";
import type { DigitalMenuItem } from "../../digital-menu/hooks/usePublicMenuDishes";
import type { CatalogPlato, DishEditorMode } from "../hooks/useDishCatalog";
import type { ModifierGroup } from "../lib/modifiers";

export type DishStatusFilter = "all" | "with_options" | "sold_out";

const DISH_FILTER_PILLS: ReadonlyArray<{ id: DishStatusFilter; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "with_options", label: "Con opciones" },
  { id: "sold_out", label: "Agotados" },
];

export function formatDishGroupsSubtitle(groups: readonly ModifierGroup[]): string {
  if (groups.length === 0) return "Sin opciones";
  const countLabel = groups.length === 1 ? "1 grupo" : `${groups.length} grupos`;
  const requiredCount = groups.filter((g) => g.required).length;
  if (requiredCount === 0) return countLabel;
  const requiredLabel =
    requiredCount === 1 ? "1 obligatorio" : `${requiredCount} obligatorios`;
  return `${countLabel} · ${requiredLabel}`;
}

export interface DishListProps {
  activeFilter: string;
  searchQuery: string;
  statusFilter: DishStatusFilter;
  onStatusFilterChange: (filter: DishStatusFilter) => void;
  platos: CatalogPlato[];
  selectedId: number | null;
  mode: DishEditorMode;
  dishGroupsMap: ReadonlyMap<number, ModifierGroup[]>;
  menuItemByPlatoId: ReadonlyMap<number, DigitalMenuItem>;
  soldOutTodayIds: ReadonlySet<number>;
  formatMoney: (amount: number) => string;
  onSelectDish: (plato: CatalogPlato) => void;
  onAddDish: () => void;
  onBackToCategories?: () => void;
}

export function DishList({
  activeFilter,
  searchQuery,
  statusFilter,
  onStatusFilterChange,
  platos,
  selectedId,
  mode,
  dishGroupsMap,
  menuItemByPlatoId,
  soldOutTodayIds,
  formatMoney,
  onSelectDish,
  onAddDish,
  onBackToCategories,
}: DishListProps) {
  return (
    <section
      aria-label="Platos"
      className="flex flex-col gap-2.5 p-4 min-w-0 flex-1 overflow-y-auto"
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

      {/* Header row: title + filter pills */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
        <h2 className="font-['Space_Grotesk'] font-bold text-base text-foreground">
          {activeFilter}{" "}
          <span className="text-muted-foreground font-medium text-[13px]">
            · {platos.length} {platos.length === 1 ? "plato" : "platos"}
          </span>
        </h2>

        <div className="flex items-center gap-1.5" role="group" aria-label="Filtrar platos">
          {DISH_FILTER_PILLS.map((pill) => {
            const isActive = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                aria-pressed={isActive}
                onClick={() => onStatusFilterChange(pill.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] transition-colors cursor-pointer ${
                  isActive
                    ? "bg-card border border-border text-foreground font-semibold"
                    : "border border-transparent text-muted-foreground hover:text-foreground font-medium"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Dish cards */}
      {platos.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 py-12 text-center rounded-[12px] border border-dashed border-border bg-card/40">
          <p className="text-xs text-muted-foreground">
            {searchQuery.trim() || statusFilter !== "all"
              ? "No se encontraron platos con ese criterio."
              : "Sin platos en esta categoría."}
          </p>
          <button
            type="button"
            onClick={onAddDish}
            className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <Plus className="size-3.5" />
            <span>Agregar primer plato</span>
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {platos.map((plato) => {
            const isSelected = selectedId === plato.id && mode === "edit";
            const groups = dishGroupsMap.get(plato.id) ?? [];
            const subtitle = formatDishGroupsSubtitle(groups);
            const imageUrl = menuItemByPlatoId.get(plato.id)?.image_url;
            const isSoldOutToday = soldOutTodayIds.has(plato.id);
            const isUnavailable = !plato.disponible || isSoldOutToday;
            const statusText = !plato.disponible
              ? "○ No disponible"
              : isSoldOutToday
                ? "○ Agotado hoy"
                : "● Activo";

            return (
              <button
                key={plato.id}
                type="button"
                onClick={() => onSelectDish(plato)}
                className={`w-full text-left flex items-center gap-3 p-3 rounded-[12px] transition-colors cursor-pointer ${
                  isSelected
                    ? "bg-muted/60 border-[1.5px] border-primary"
                    : "bg-card border border-border hover:bg-muted/40"
                } ${isUnavailable ? "opacity-60" : ""}`}
              >
                <div className="w-[52px] h-[52px] rounded-[10px] bg-muted border border-border/60 shrink-0 overflow-hidden flex items-center justify-center">
                  {imageUrl ? (
                    <img
                      src={imageUrl}
                      alt={plato.nombre}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UtensilsCrossed
                      aria-hidden="true"
                      className="w-5 h-5 text-muted-foreground/70"
                    />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[14px] text-foreground truncate">
                    {plato.nombre}
                  </div>
                  <div className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</div>
                </div>

                <div className="text-right shrink-0">
                  <div className="font-bold text-[13px] text-foreground tabular-nums">
                    {formatMoney(plato.precio)}
                  </div>
                  <div
                    className={`text-[11px] font-medium mt-0.5 ${
                      isUnavailable
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {statusText}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
