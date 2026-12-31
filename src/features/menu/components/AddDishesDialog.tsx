import { useState } from "react";
import { Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../../../shared/ui/dialog";
import type { Plato } from "../../digital-menu/hooks/usePublicMenuDishes";

export interface AddDishesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Local dishes that are not in the digital menu yet. */
  dishes: readonly Plato[];
  copying: boolean;
  formatMoney: (amount: number) => string;
  onAdd: (dishes: readonly Plato[]) => Promise<void>;
}

export function AddDishesDialog({
  open,
  onOpenChange,
  dishes,
  copying,
  formatMoney,
  onAdd,
}: AddDishesDialogProps) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const shown = dishes.filter((plato) =>
    `${plato.nombre} ${plato.categoria ?? ""}`.toLowerCase().includes(term)
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Agregar platos del menú local</DialogTitle>
          <DialogDescription>
            Entran con su precio de caja. Después lo cambias en el menú digital.
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 h-[38px] rounded-[10px] border border-border px-3 text-muted-foreground focus-within:border-primary">
          <Search className="size-4 shrink-0" aria-hidden />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar plato o categoría…"
            aria-label="Buscar plato del menú local"
            className="w-full bg-transparent border-0 outline-none text-[13px] text-foreground placeholder:text-muted-foreground"
          />
        </label>
        {shown.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted-foreground">
            {dishes.length === 0
              ? "Todos tus platos ya están en el menú digital."
              : "No hay platos con ese nombre."}
          </p>
        ) : (
          <ul className="max-h-[45vh] overflow-y-auto divide-y divide-border">
            {shown.map((plato) => (
              <li key={plato.id} className="flex items-center gap-3 py-2.5">
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-[13px] font-semibold text-foreground">
                    {plato.nombre}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {plato.categoria} · {formatMoney(plato.precio)}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={copying}
                  aria-label={`Agregar ${plato.nombre} al menú digital`}
                  onClick={() => void onAdd([plato])}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted transition-colors cursor-pointer disabled:opacity-60"
                >
                  Agregar
                </button>
              </li>
            ))}
          </ul>
        )}
        {shown.length > 1 && (
          <button
            type="button"
            disabled={copying}
            onClick={() => void onAdd(shown)}
            className="rounded-[10px] bg-primary px-4 py-2.5 text-[13px] font-bold text-primary-foreground hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-60"
          >
            {copying ? "Copiando…" : `Agregar los ${shown.length}`}
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}
