import { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { RECIPE_UNITS, type InsumoRow } from "../../../inventario/lib/recipesRepo";

export interface InsumoRecipePickerProps {
  insumos: readonly InsumoRow[];
  excludeInsumoIds?: ReadonlySet<string>;
  disabled?: boolean;
  buttonLabel?: string;
  onAdd: (input: { insumoId: string; cantidad: number; unidad: string }) => Promise<boolean> | boolean;
}

export function InsumoRecipePicker({
  insumos,
  excludeInsumoIds,
  disabled = false,
  buttonLabel = "+ Insumo del inventario",
  onAdd,
}: InsumoRecipePickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedInsumo, setSelectedInsumo] = useState<InsumoRow | null>(null);
  const [cantidad, setCantidad] = useState("");
  const [unidad, setUnidad] = useState("unidad");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const availableInsumos = useMemo(() => {
    const term = search.trim().toLowerCase();
    return insumos.filter((item) => {
      if (!item.activo) return false;
      if (excludeInsumoIds?.has(item.id)) return false;
      if (!term) return true;
      return (
        item.nombre.toLowerCase().includes(term) ||
        item.categoria.toLowerCase().includes(term)
      );
    });
  }, [insumos, excludeInsumoIds, search]);

  const unitOptions = useMemo(() => {
    const base = selectedInsumo?.unidad_base?.trim();
    return Array.from(new Set([base, ...RECIPE_UNITS].filter((u): u is string => Boolean(u))));
  }, [selectedInsumo]);

  const reset = () => {
    setOpen(false);
    setSearch("");
    setSelectedInsumo(null);
    setCantidad("");
    setUnidad("unidad");
    setError("");
  };

  const handleSelectInsumo = (insumo: InsumoRow) => {
    setSelectedInsumo(insumo);
    setUnidad(insumo.unidad_base || "unidad");
    setError("");
  };

  const handleConfirmAdd = async () => {
    if (!selectedInsumo) {
      setError("Selecciona un insumo del inventario.");
      return;
    }
    const qty = Number(cantidad);
    if (!Number.isFinite(qty) || qty <= 0) {
      setError("Ingresa una cantidad mayor a 0.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const ok = await onAdd({
        insumoId: selectedInsumo.id,
        cantidad: qty,
        unidad: unidad || selectedInsumo.unidad_base || "unidad",
      });
      if (ok) {
        reset();
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="w-full h-[38px] rounded-[10px] border border-dashed border-border bg-transparent px-3 text-[13px] font-medium text-foreground hover:border-primary/60 hover:bg-muted/40 disabled:opacity-50 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
      >
        <Plus className="size-3.5" aria-hidden="true" />
        <span>{buttonLabel.replace(/^\+\s*/, "")}</span>
      </button>
    );
  }

  return (
    <div className="rounded-[10px] border border-border bg-background p-3 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
          Agregar insumo
        </span>
        <button
          type="button"
          onClick={reset}
          aria-label="Cerrar selector de insumo"
          className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {!selectedInsumo ? (
        <>
          <label className="flex items-center gap-2 h-9 rounded-[8px] border border-border bg-card px-2.5 text-muted-foreground focus-within:border-primary">
            <Search className="size-3.5 shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar insumo..."
              aria-label="Buscar insumo"
              className="w-full bg-transparent border-0 outline-none text-xs text-foreground placeholder:text-muted-foreground"
            />
          </label>

          {availableInsumos.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2 text-center">
              {insumos.length === 0
                ? "No hay insumos activos en el inventario."
                : "No hay más insumos disponibles con ese filtro."}
            </p>
          ) : (
            <div className="max-h-40 overflow-y-auto flex flex-col gap-1 pr-0.5">
              {availableInsumos.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectInsumo(item)}
                  className="w-full text-left px-2.5 py-2 rounded-[8px] border border-transparent hover:border-border hover:bg-muted/60 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors"
                >
                  <span className="font-medium text-foreground truncate">{item.nombre}</span>
                  <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                    {item.stock_actual} {item.unidad_base}
                  </span>
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 rounded-[8px] border border-border bg-card px-2.5 py-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-foreground truncate">
                {selectedInsumo.nombre}
              </div>
              <div className="text-[11px] text-muted-foreground">
                Stock: {selectedInsumo.stock_actual} {selectedInsumo.unidad_base}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedInsumo(null)}
              className="text-[11px] font-semibold text-primary hover:underline cursor-pointer shrink-0"
            >
              Cambiar
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                Cantidad
              </span>
              <input
                type="number"
                step="any"
                min="0"
                value={cantidad}
                onChange={(e) => {
                  setCantidad(e.target.value);
                  setError("");
                }}
                placeholder="Ej: 0.25"
                aria-label="Cantidad de insumo"
                className="h-9 rounded-[8px] border border-border bg-card px-2.5 text-xs text-foreground focus:outline-none focus:border-primary tabular-nums"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                Unidad
              </span>
              <select
                value={unidad}
                onChange={(e) => setUnidad(e.target.value)}
                aria-label="Unidad de insumo"
                className="h-9 rounded-[8px] border border-border bg-card px-2 text-xs text-foreground focus:outline-none focus:border-primary"
              >
                {unitOptions.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {error && <p className="text-[11px] text-destructive font-medium">{error}</p>}

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={submitting || disabled}
              onClick={() => void handleConfirmAdd()}
              className="flex-1 h-8 rounded-[8px] bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "Agregando..." : "Agregar"}
            </button>
            <button
              type="button"
              onClick={reset}
              className="h-8 px-3 rounded-[8px] border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
