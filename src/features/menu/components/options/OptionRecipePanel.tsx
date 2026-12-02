import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { InsumoRow } from "../../../inventario/lib/recipesRepo";
import { computeOptionRecipeCost } from "../../lib/modifierLibraryHelpers";
import type { ModifierOptionRecipeRow, ModifierOptionRow } from "../../lib/modifierTypes";
import { InsumoRecipePicker } from "./InsumoRecipePicker";

export interface OptionRecipePanelProps {
  option: ModifierOptionRow | null;
  recipes: readonly ModifierOptionRecipeRow[];
  insumos: readonly InsumoRow[];
  insumosMap: ReadonlyMap<string, InsumoRow>;
  formatMoney: (amount: number) => string;
  saving?: boolean;
  onAddRecipeLine: (input: {
    optionId: string;
    insumoId: string;
    cantidad: number;
    unidad: string | null;
  }) => Promise<boolean>;
  onUpdateRecipeLine: (recipeId: string, cantidad: number) => Promise<boolean>;
  onRemoveRecipeLine: (recipeId: string) => Promise<boolean>;
}

function OptionRecipeLineRow({
  line,
  insumo,
  saving,
  onUpdateQty,
  onRemove,
}: {
  line: ModifierOptionRecipeRow;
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

  const unitLabel = line.unidad || insumo?.unidad_base || "unid";
  const insumoName = insumo?.nombre || "Insumo";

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
          aria-label={`Quitar ${insumoName} de receta`}
          className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

export function OptionRecipePanel({
  option,
  recipes,
  insumos,
  insumosMap,
  formatMoney,
  saving = false,
  onAddRecipeLine,
  onUpdateRecipeLine,
  onRemoveRecipeLine,
}: OptionRecipePanelProps) {
  if (!option) {
    return (
      <section
        aria-label="Receta de la opción"
        className="w-full lg:w-[360px] lg:border-l border-t lg:border-t-0 border-border bg-card p-5 flex flex-col gap-3 shrink-0"
      >
        <div>
          <div className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold">
            Receta de la opción
          </div>
          <p className="text-xs text-muted-foreground mt-2">
            Selecciona o agrega una opción para configurar los insumos que se descuentan del inventario.
          </p>
        </div>
      </section>
    );
  }

  const recipeCost = computeOptionRecipeCost(recipes, insumosMap);
  const usedInsumoIds = new Set(recipes.map((r) => r.insumo_id));
  const primaryInsumo = recipes
    .map((line) => insumosMap.get(line.insumo_id))
    .find((item): item is InsumoRow => Boolean(item));

  const primaryStockHealthy = primaryInsumo
    ? primaryInsumo.stock_actual > primaryInsumo.stock_minimo
    : true;

  return (
    <section
      aria-label="Receta de la opción"
      className="w-full lg:w-[360px] lg:border-l border-t lg:border-t-0 border-border bg-card p-5 flex flex-col gap-3.5 shrink-0 overflow-y-auto"
    >
      <div>
        <div className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold">
          Receta de la opción
        </div>
        <h3 className="font-['Space_Grotesk'] font-bold text-lg text-foreground mt-1 truncate">
          {option.nombre}
        </h3>
        <p className="text-xs text-muted-foreground mt-1">
          Se descuenta junto con la receta del plato cada vez que se cobra.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        {recipes.map((line) => (
          <OptionRecipeLineRow
            key={line.id}
            line={line}
            insumo={insumosMap.get(line.insumo_id)}
            saving={saving}
            onUpdateQty={(cantidad) => void onUpdateRecipeLine(line.id, cantidad)}
            onRemove={() => void onRemoveRecipeLine(line.id)}
          />
        ))}

        <InsumoRecipePicker
          insumos={insumos}
          excludeInsumoIds={usedInsumoIds}
          disabled={saving}
          onAdd={({ insumoId, cantidad, unidad }) =>
            onAddRecipeLine({
              optionId: option.id,
              insumoId,
              cantidad,
              unidad,
            })
          }
        />
      </div>

      <div className="rounded-[12px] bg-background border border-border p-3.5 flex flex-col gap-2 text-[13px]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Costo de la opción</span>
          <span className="font-bold text-foreground tabular-nums">
            {recipeCost !== null ? formatMoney(recipeCost) : "—"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Precio extra</span>
          <span className="font-bold text-foreground tabular-nums">
            {formatMoney(option.precio_extra)}
          </span>
        </div>
        {primaryInsumo && (
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground truncate">
              Stock de {primaryInsumo.nombre}
            </span>
            <span
              className={`font-bold tabular-nums shrink-0 ${
                primaryStockHealthy
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {primaryInsumo.stock_actual} {primaryInsumo.unidad_base}
            </span>
          </div>
        )}
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">
        Ejemplo: Arroz blanco + Pollo horneado descuenta arroz (receta del plato) y ¼ de pollo + adobo (receta de la opción).
      </p>
    </section>
  );
}
