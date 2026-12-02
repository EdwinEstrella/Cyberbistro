import { useEffect, useState } from "react";
import { RefreshCw, Trash2 } from "lucide-react";
import type { InsumoRow, RecetaRow } from "../../inventario/lib/recipesRepo";
import type { CatalogPlato, DishEditorMode } from "../hooks/useDishCatalog";
import { InsumoRecipePicker } from "./options/InsumoRecipePicker";

export interface LinkedOptionRecipeInfo {
  optionName: string;
  summary: string;
}

export interface DishRecipePanelProps {
  mode: DishEditorMode;
  selected: CatalogPlato | null;
  recipes: readonly RecetaRow[];
  loading?: boolean;
  saving?: boolean;
  insumos: readonly InsumoRow[];
  insumosMap: ReadonlyMap<string, InsumoRow>;
  canUseModifiers?: boolean;
  linkedOptionRecipes?: readonly LinkedOptionRecipeInfo[];
  formatMoney: (amount: number) => string;
  onAddRecipeLine?: (input: {
    platoId: number;
    insumoId: string;
    cantidad: number;
    unidad: string;
  }) => Promise<boolean>;
  onUpdateRecipeLine?: (input: {
    id: string;
    platoId: number;
    insumoId: string;
    cantidad: number;
    unidad: string;
  }) => Promise<boolean>;
  onRemoveRecipeLine?: (id: string) => Promise<boolean>;
}

function DishRecipeLineRow({
  line,
  insumo,
  saving,
  onUpdateQty,
  onRemove,
}: {
  line: RecetaRow;
  insumo: InsumoRow | undefined;
  saving: boolean;
  onUpdateQty: (cantidad: number) => void;
  onRemove: () => void;
}) {
  const [qtyDraft, setQtyDraft] = useState(String(line.cantidad));

  useEffect(() => {
    setQtyDraft(String(line.cantidad));
  }, [line.id, line.cantidad]);

  const commitQty = () => {
    const parsed = Number(qtyDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setQtyDraft(String(line.cantidad));
      return;
    }
    if (parsed !== line.cantidad) {
      onUpdateQty(parsed);
    }
  };

  const insumoName = insumo?.nombre || "Insumo";
  const unitLabel = line.unidad || insumo?.unidad_base || "unidad";

  return (
    <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-[10px] bg-background border border-border">
      <span className="text-[13px] font-medium text-foreground truncate flex-1 min-w-0">
        {insumoName}
      </span>

      <div className="flex items-center gap-1.5 shrink-0">
        <input
          type="number"
          step="any"
          min="0"
          value={qtyDraft}
          onChange={(e) => setQtyDraft(e.target.value)}
          onBlur={commitQty}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
          disabled={saving}
          aria-label={`Cantidad de ${insumoName}`}
          className="w-[68px] h-7 rounded-[6px] border border-border bg-card px-2 text-right text-xs text-foreground tabular-nums focus:outline-none focus:border-primary"
        />
        <span className="text-xs text-muted-foreground min-w-[32px]">{unitLabel}</span>
        <button
          type="button"
          disabled={saving}
          onClick={onRemove}
          aria-label={`Quitar ${insumoName} de receta del plato`}
          className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

export function DishRecipePanel({
  mode,
  selected,
  recipes,
  loading = false,
  saving = false,
  insumos,
  insumosMap,
  canUseModifiers = true,
  linkedOptionRecipes = [],
  formatMoney,
  onAddRecipeLine,
  onUpdateRecipeLine,
  onRemoveRecipeLine,
}: DishRecipePanelProps) {
  if (mode === "add" || !selected) {
    return (
      <div className="rounded-[12px] border border-dashed border-border bg-background/40 p-6 text-center flex flex-col items-center gap-2">
        <h4 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
          Guarda el plato primero
        </h4>
        <p className="text-xs text-muted-foreground max-w-[280px]">
          Primero guarda este plato en Detalles para configurar su receta de inventario.
        </p>
      </div>
    );
  }

  const usedInsumoIds = new Set(recipes.map((r) => r.insumo_id));
  const totalCost = recipes.reduce((acc, line) => {
    const insumo = insumosMap.get(line.insumo_id);
    if (!insumo) return acc;
    return acc + (Number(line.cantidad) || 0) * (Number(insumo.costo_promedio) || 0);
  }, 0);

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-muted-foreground">
        Insumos base que se descuentan del inventario cada vez que vendes este plato.
      </p>

      {loading ? (
        <div className="rounded-[10px] border border-border bg-background p-4 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <RefreshCw className="size-4 animate-spin text-primary" />
          <span>Cargando receta del plato...</span>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {recipes.map((line) => (
            <DishRecipeLineRow
              key={line.id}
              line={line}
              insumo={insumosMap.get(line.insumo_id)}
              saving={saving}
              onUpdateQty={(cantidad) =>
                void onUpdateRecipeLine?.({
                  id: line.id,
                  platoId: selected.id,
                  insumoId: line.insumo_id,
                  cantidad,
                  unidad: line.unidad,
                })
              }
              onRemove={() => void onRemoveRecipeLine?.(line.id)}
            />
          ))}

          <InsumoRecipePicker
            insumos={insumos}
            excludeInsumoIds={usedInsumoIds}
            disabled={saving || !onAddRecipeLine}
            onAdd={({ insumoId, cantidad, unidad }) =>
              onAddRecipeLine
                ? onAddRecipeLine({
                    platoId: selected.id,
                    insumoId,
                    cantidad,
                    unidad,
                  })
                : false
            }
          />
        </div>
      )}

      {recipes.length > 0 && (
        <div className="rounded-[12px] bg-background border border-border p-3 flex items-center justify-between text-[13px]">
          <span className="text-muted-foreground">Costo receta base</span>
          <span className="font-bold text-foreground tabular-nums">
            {formatMoney(Math.round(totalCost * 100) / 100)}
          </span>
        </div>
      )}

      {canUseModifiers && (
        <div className="rounded-[12px] border border-border bg-background/60 p-3 flex flex-col gap-1.5">
          <p className="text-xs text-muted-foreground leading-relaxed">
            Además, al vender se descuentan las recetas de las opciones elegidas.
          </p>
          {linkedOptionRecipes.length > 0 && (
            <ul className="text-[11px] text-foreground/85 space-y-1 pl-3 list-disc">
              {linkedOptionRecipes.map((item) => (
                <li key={item.optionName}>
                  <span className="font-semibold">{item.optionName}:</span> {item.summary}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
