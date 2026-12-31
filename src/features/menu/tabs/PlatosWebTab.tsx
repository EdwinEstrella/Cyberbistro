import { useMemo, useState } from "react";
import { Copy, ImagePlus, Plus, Search } from "lucide-react";
import { EditDishDialog } from "../../digital-menu/components/public-menu/EditDishDialog";
import type { DishCustomFieldsInput, Plato } from "../../digital-menu/hooks/usePublicMenuDishes";
import { AddDishesDialog } from "../components/AddDishesDialog";
import { DigitalPriceInput } from "../components/DigitalPriceInput";
import { filterWebDishes, type WebDish, type WebDishFilter } from "../lib/webDishes";

const FILTERS: ReadonlyArray<{ id: WebDishFilter; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "no_photo", label: "Sin foto" },
];

export interface PlatosWebTabProps {
  /** Delivery has its own dish list and prices. */
  ownMenu: boolean;
  onOpenDelivery: () => void;
  dishes: readonly WebDish[];
  /** Local dishes that are not in the delivery menu yet. */
  missingDishes: readonly Plato[];
  copying: boolean;
  onCopyDishes: (dishes: readonly Plato[]) => Promise<unknown>;
  onRemoveDish: (platoId: number) => Promise<void>;
  onSavePrice: (plato: Plato, price: number) => Promise<boolean>;
  formatMoney: (amount: number) => string;
  hasCalendar: boolean;
  uploadingImage: boolean;
  onImageUpload: (file: File, platoId: number) => Promise<string | null>;
  onSaveCustomFields: (plato: Plato, values: DishCustomFieldsInput) => Promise<void>;
  onOpenLocalMenu: () => void;
}

export function PlatosWebTab({
  ownMenu,
  onOpenDelivery,
  dishes,
  missingDishes,
  copying,
  onCopyDishes,
  onRemoveDish,
  onSavePrice,
  formatMoney,
  hasCalendar,
  uploadingImage,
  onImageUpload,
  onSaveCustomFields,
  onOpenLocalMenu,
}: PlatosWebTabProps) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<WebDishFilter>("all");
  const [editingId, setEditingId] = useState<number | null>(null);

  const visibleDishes = useMemo(
    () => filterWebDishes(dishes, search, filter),
    [dishes, search, filter]
  );
  const [adding, setAdding] = useState(false);
  const editing = dishes.find((dish) => dish.plato.id === editingId) ?? null;

  const addDialog = (
    <AddDishesDialog
      open={adding}
      onOpenChange={setAdding}
      dishes={missingDishes}
      copying={copying}
      formatMoney={formatMoney}
      onAdd={onCopyDishes}
    />
  );

  if (dishes.length === 0) {
    return (
      <div className="rounded-[12px] border border-dashed border-border py-14 px-6 flex flex-col items-center gap-4 text-center">
        <div>
          <h2 className="font-['Space_Grotesk'] text-base font-bold text-foreground">
            {ownMenu ? "Tu menú de envío está vacío" : "Todavía no tienes platos"}
          </h2>
          <p className="mt-1 max-w-md text-xs text-muted-foreground">
            {ownMenu && missingDishes.length > 0
              ? "Copia los platos de tu menú local con sus precios. Después cambias aquí el precio que quieras, y en caja se queda igual."
              : "Crea tus platos en el Menú y aparecen aquí."}
          </p>
        </div>
        {ownMenu && missingDishes.length > 0 ? (
          <div className="flex flex-wrap justify-center gap-2">
            <button
              type="button"
              disabled={copying}
              onClick={() => void onCopyDishes(missingDishes)}
              className="inline-flex items-center gap-2 rounded-[10px] bg-primary px-4 py-2.5 text-[13px] font-bold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
            >
              <Copy className="size-4" aria-hidden />
              {copying ? "Copiando…" : `Copiar el menú local (${missingDishes.length})`}
            </button>
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="rounded-[10px] border border-border px-4 py-2.5 text-[13px] font-semibold text-foreground hover:bg-muted transition-colors cursor-pointer"
            >
              Elegir platos
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenLocalMenu}
            className="text-xs text-primary font-semibold hover:underline cursor-pointer"
          >
            Ir al Menú
          </button>
        )}
        {addDialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-xs text-muted-foreground flex-1 min-w-[240px]">
          {ownMenu
            ? "El precio que pones aquí lo paga solo el que pide con envío. En la mesa, en caja y al recoger se cobra el del Menú. "
            : "El menú digital usa los platos y precios de tu Menú. "}
          Toca un plato para cambiar su foto, nombre o descripción. Para quitar uno de todos lados,
          apágalo en el Menú.{" "}
          <button
            type="button"
            onClick={onOpenDelivery}
            className="text-xs font-semibold text-primary hover:underline cursor-pointer"
          >
            Cambiar cómo cobras el envío
          </button>
        </p>
        {ownMenu && missingDishes.length > 0 && (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-1.5 rounded-[10px] bg-primary px-3.5 py-2 text-xs font-bold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus className="size-4" aria-hidden />
            Agregar platos ({missingDishes.length})
          </button>
        )}
      </div>

      {hasCalendar && (
        <p className="rounded-[10px] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
          Tienes un menú por calendario: con envío y para recoger salen los platos de cada día. En la
          mesa se ve siempre el menú completo.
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
                  dish.plato.disponible ? "" : "opacity-55"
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
                    {dish.plato.disponible
                      ? `${dish.plato.categoria} · ${ownMenu ? "Local " : ""}${formatMoney(dish.plato.precio)}`
                      : "Apagado en el Menú: no se muestra"}
                  </span>
                </span>
              </button>
              {ownMenu && (
                <DigitalPriceInput
                  key={dish.price}
                  dishName={dish.name}
                  price={dish.price}
                  onSave={(price) => onSavePrice(dish.plato, price)}
                />
              )}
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
        onRemove={
          ownMenu
            ? async () => {
                if (!editing) return;
                await onRemoveDish(editing.plato.id);
                setEditingId(null);
              }
            : undefined
        }
        onSubmit={async (values) => {
          if (!editing) return;
          await onSaveCustomFields(editing.plato, values);
          setEditingId(null);
        }}
      />
      {addDialog}
    </div>
  );
}
