import { useMemo, useState } from "react";
import { Calendar, ImagePlus, Search } from "lucide-react";
import { Switch } from "../../../shared/ui/switch";
import { EditDishDialog } from "../../digital-menu/components/public-menu/EditDishDialog";
import type { DishCustomFieldsInput, Plato } from "../../digital-menu/hooks/usePublicMenuDishes";
import type { WebDish } from "../lib/webDishes";

export type WebDishFilter = "all" | "no_photo" | "hidden";

const FILTERS: ReadonlyArray<{ id: WebDishFilter; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "no_photo", label: "Sin foto" },
  { id: "hidden", label: "Ocultos" },
];

export function filterWebDishes(
  dishes: readonly WebDish[],
  search: string,
  filter: WebDishFilter
): WebDish[] {
  const term = search.trim().toLowerCase();
  return dishes.filter((dish) => {
    if (filter === "no_photo" && dish.imageUrl) return false;
    if (filter === "hidden" && dish.visible) return false;
    if (!term) return true;
    return [dish.name, dish.plato.nombre, dish.plato.categoria ?? ""].some((text) =>
      text.toLowerCase().includes(term)
    );
  });
}

export interface PlatosWebTabProps {
  dishes: readonly WebDish[];
  formatMoney: (amount: number) => string;
  hasCalendar: boolean;
  uploadingImage: boolean;
  onImageUpload: (file: File, platoId: number) => Promise<string | null>;
  onSaveCustomFields: (plato: Plato, values: DishCustomFieldsInput) => Promise<void>;
  onToggleVisibility: (platoId: number, visible: boolean) => Promise<void>;
  onOpenSoldOutToday: () => void;
  onOpenLocalMenu: () => void;
}

export function PlatosWebTab({
  dishes,
  formatMoney,
  hasCalendar,
  uploadingImage,
  onImageUpload,
  onSaveCustomFields,
  onToggleVisibility,
  onOpenSoldOutToday,
  onOpenLocalMenu,
}: PlatosWebTabProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<WebDishFilter>("all");
  const [editingId, setEditingId] = useState<number | null>(null);

  const visibleDishes = useMemo(
    () => filterWebDishes(dishes, search, filter),
    [dishes, search, filter]
  );
  const editing = dishes.find((dish) => dish.plato.id === editingId) ?? null;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-xs text-muted-foreground flex-1 min-w-[240px]">
          Toca un plato para cambiar su foto, nombre público o descripción. El precio y la categoría
          se cambian en{" "}
          <button
            type="button"
            onClick={onOpenLocalMenu}
            className="text-xs text-primary font-semibold hover:underline cursor-pointer"
          >
            Menú
          </button>
          .
        </p>
        <button
          type="button"
          onClick={onOpenSoldOutToday}
          className="h-[38px] inline-flex items-center gap-1.5 px-3.5 rounded-[10px] border border-border bg-card hover:bg-muted text-foreground font-semibold text-xs cursor-pointer"
        >
          <Calendar className="size-3.5" aria-hidden />
          Marcar agotados de hoy
        </button>
      </div>

      {hasCalendar && (
        <p className="rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          Tienes un menú por calendario activo: los platos de cada día salen de Horarios. Mostrar u
          ocultar aquí solo aplica cuando no hay calendario.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 w-full sm:w-[280px] h-[38px] rounded-[10px] border border-border bg-card px-3 text-muted-foreground focus-within:border-primary">
          <Search className="size-4 shrink-0" aria-hidden />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar plato o categoría…"
            aria-label="Buscar plato o categoría"
            className="w-full bg-transparent border-0 outline-none text-[13px] text-foreground placeholder:text-muted-foreground"
          />
        </label>
        <div className="flex items-center gap-1.5" role="group" aria-label="Filtrar platos">
          {FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => setFilter(option.id)}
              className={`px-3 py-1.5 rounded-full text-xs border transition-colors cursor-pointer ${
                filter === option.id
                  ? "bg-primary/10 border-primary/40 text-primary font-bold"
                  : "border-border text-muted-foreground hover:text-foreground"
              }`}
            >
              {option.label} · {filterWebDishes(dishes, "", option.id).length}
            </button>
          ))}
        </div>
      </div>

      {visibleDishes.length === 0 ? (
        <p className="py-12 text-center text-xs text-muted-foreground rounded-[12px] border border-dashed border-border">
          No hay platos para mostrar con ese filtro.
        </p>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {visibleDishes.map((dish) => (
            <li
              key={dish.plato.id}
              className="flex items-center gap-3 rounded-[12px] border border-border bg-card p-3"
            >
              <button
                type="button"
                onClick={() => setEditingId(dish.plato.id)}
                aria-label={`Personalizar ${dish.name}`}
                className={`flex flex-1 min-w-0 items-center gap-3 text-left cursor-pointer ${
                  dish.visible ? "" : "opacity-55"
                }`}
              >
                <span className="size-14 rounded-[10px] bg-muted border border-border/60 shrink-0 overflow-hidden flex items-center justify-center text-muted-foreground">
                  {dish.imageUrl ? (
                    <img src={dish.imageUrl} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <ImagePlus className="size-5" aria-hidden />
                  )}
                </span>
                <span className="min-w-0 flex flex-col">
                  <span className="font-semibold text-[13px] text-foreground truncate">
                    {dish.name}
                  </span>
                  <span className="text-[11px] text-muted-foreground truncate">
                    {dish.plato.categoria} · {formatMoney(dish.plato.precio)}
                  </span>
                  {dish.soldOutToday && (
                    <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                      Agotado hoy
                    </span>
                  )}
                </span>
              </button>
              <Switch
                checked={dish.visible}
                onCheckedChange={(checked) => void onToggleVisibility(dish.plato.id, checked)}
                aria-label={`Mostrar ${dish.name} en el menú digital`}
                title={dish.visible ? "Visible para clientes" : "Oculto para clientes"}
                className="cursor-pointer"
              />
            </li>
          ))}
        </ul>
      )}

      <EditDishDialog
        editingPlato={editing?.plato ?? null}
        customItem={editing?.item}
        uploadingImage={uploadingImage}
        onImageUpload={editing ? (file) => onImageUpload(file, editing.plato.id) : undefined}
        onClose={() => setEditingId(null)}
        onSubmit={async (values) => {
          if (!editing) return;
          await onSaveCustomFields(editing.plato, values);
          setEditingId(null);
        }}
      />
    </div>
  );
}
