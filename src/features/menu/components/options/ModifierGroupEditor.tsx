import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Switch } from "../../../../shared/ui/switch";
import type { InsumoRow } from "../../../inventario/lib/recipesRepo";
import type { CatalogPlato } from "../../lib/dishCatalogOps";
import {
  computeOptionRecipeCost,
  formatGroupRuleSentence,
  formatOptionRecipeSummary,
  getGroupUsage,
  validateGroupDraft,
} from "../../lib/modifierLibraryHelpers";
import type { GroupDraftValues } from "../../lib/modifierLibraryOps";
import type {
  ModifierCatalog,
  ModifierGroupRow,
  ModifierOptionRecipeRow,
  ModifierOptionRow,
} from "../../lib/modifierTypes";

export interface ModifierGroupEditorProps {
  group: ModifierGroupRow | null;
  options: readonly ModifierOptionRow[];
  catalog: Pick<ModifierCatalog, "platoGroups">;
  platos: readonly Pick<CatalogPlato, "id" | "nombre">[];
  optionRecipesByOptionId: ReadonlyMap<string, ModifierOptionRecipeRow[]>;
  insumosMap: ReadonlyMap<string, InsumoRow>;
  selectedOptionId: string | null;
  currencySymbol: string;
  formatMoney: (amount: number) => string;
  saving?: boolean;
  onSelectOption: (optionId: string) => void;
  onSaveGroup: (groupId: string, values: GroupDraftValues) => Promise<boolean>;
  onRequestDeleteGroup: (group: ModifierGroupRow, dishCount: number) => void;
  onAddOption: (groupId: string) => void;
  onUpdateOption: (
    optionId: string,
    patch: Partial<Pick<ModifierOptionRow, "nombre" | "precio_extra" | "disponible">>
  ) => Promise<boolean>;
  onReorderOption: (groupId: string, optionId: string, direction: "up" | "down") => void;
  onRequestDeleteOption: (option: ModifierOptionRow) => void;
}

interface OptionRowInlineProps {
  option: ModifierOptionRow;
  index: number;
  total: number;
  isSelected: boolean;
  recipeSummary: string;
  recipeCost: number | null;
  currencySymbol: string;
  formatMoney: (amount: number) => string;
  saving: boolean;
  onSelect: () => void;
  onUpdate: (
    patch: Partial<Pick<ModifierOptionRow, "nombre" | "precio_extra" | "disponible">>
  ) => Promise<boolean>;
  onReorder: (direction: "up" | "down") => void;
  onDelete: () => void;
}

function OptionRowInline({
  option,
  index,
  total,
  isSelected,
  recipeSummary,
  recipeCost,
  currencySymbol,
  formatMoney,
  saving,
  onSelect,
  onUpdate,
  onReorder,
  onDelete,
}: OptionRowInlineProps) {
  const [nameDraft, setNameDraft] = useState(option.nombre);
  const [priceDraft, setPriceDraft] = useState(String(option.precio_extra));

  useEffect(() => {
    setNameDraft(option.nombre);
    setPriceDraft(String(option.precio_extra));
  }, [option.id, option.nombre, option.precio_extra]);

  const commitName = () => {
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setNameDraft(option.nombre);
      return;
    }
    if (trimmed !== option.nombre) {
      void onUpdate({ nombre: trimmed });
    }
  };

  const commitPrice = () => {
    const parsed = Number(priceDraft);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setPriceDraft(String(option.precio_extra));
      return;
    }
    const rounded = Math.round(parsed * 100) / 100;
    if (rounded !== option.precio_extra) {
      void onUpdate({ precio_extra: rounded });
    }
  };

  return (
    <tr
      onClick={onSelect}
      className={`border-t border-border transition-colors cursor-pointer ${
        isSelected ? "bg-primary/[0.06]" : "hover:bg-muted/30"
      }`}
    >
      <td className="px-2 py-2.5 w-16" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={saving || index === 0}
            onClick={() => onReorder("up")}
            aria-label={`Subir opción ${option.nombre}`}
            className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <ArrowUp className="size-3.5" />
          </button>
          <button
            type="button"
            disabled={saving || index === total - 1}
            onClick={() => onReorder("down")}
            aria-label={`Bajar opción ${option.nombre}`}
            className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
          >
            <ArrowDown className="size-3.5" />
          </button>
        </div>
      </td>

      <td className="px-2 py-2.5 min-w-[140px]">
        <input
          type="text"
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onFocus={onSelect}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur();
            }
          }}
          aria-label={`Nombre de opción ${option.nombre}`}
          className="w-full min-w-[120px] h-8 rounded-[8px] border border-transparent hover:border-border focus:border-primary bg-transparent focus:bg-background px-2 text-[13px] font-semibold text-foreground outline-none transition-colors"
        />
      </td>

      <td className="px-2 py-2.5 w-[135px]">
        <div className="flex items-center gap-1 rounded-[8px] border border-transparent hover:border-border focus-within:border-primary focus-within:bg-background px-2 h-8">
          <span
            className={`text-xs font-bold shrink-0 ${
              option.precio_extra > 0 ? "text-primary" : "text-muted-foreground"
            }`}
          >
            {option.precio_extra > 0 ? `+ ${currencySymbol}` : currencySymbol}
          </span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={priceDraft}
            onChange={(e) => setPriceDraft(e.target.value)}
            onFocus={onSelect}
            onBlur={commitPrice}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
            aria-label={`Precio extra de ${option.nombre}`}
            className={`w-full min-w-[72px] bg-transparent border-0 outline-none text-[13px] tabular-nums ${
              option.precio_extra > 0
                ? "text-primary font-bold"
                : "text-foreground font-medium"
            }`}
          />
        </div>
      </td>

      <td className="px-3 py-2.5 text-xs min-w-[170px]">
        {recipeSummary ? (
          <span className="text-foreground/80">{recipeSummary}</span>
        ) : (
          <span className="text-amber-600 dark:text-amber-400 font-medium">
            Sin receta — no descuenta
          </span>
        )}
      </td>

      <td className="px-3 py-2.5 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
        {recipeCost !== null ? formatMoney(recipeCost) : "—"}
      </td>

      <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
        <Switch
          checked={option.disponible}
          onCheckedChange={(checked) => void onUpdate({ disponible: checked })}
          aria-label={`Disponible ${option.nombre}`}
          disabled={saving}
        />
      </td>

      <td className="px-2 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          disabled={saving}
          onClick={onDelete}
          aria-label={`Eliminar opción ${option.nombre}`}
          className="p-1.5 rounded-[8px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="size-3.5" />
        </button>
      </td>
    </tr>
  );
}

export function ModifierGroupEditor({
  group,
  options,
  catalog,
  platos,
  optionRecipesByOptionId,
  insumosMap,
  selectedOptionId,
  currencySymbol,
  formatMoney,
  saving = false,
  onSelectOption,
  onSaveGroup,
  onRequestDeleteGroup,
  onAddOption,
  onUpdateOption,
  onReorderOption,
  onRequestDeleteOption,
}: ModifierGroupEditorProps) {
  const [nombre, setNombre] = useState("");
  const [obligatorio, setObligatorio] = useState(false);
  const [minSelectRaw, setMinSelectRaw] = useState("0");
  const [maxSelectRaw, setMaxSelectRaw] = useState("1");
  const [activo, setActivo] = useState(true);

  useEffect(() => {
    if (!group) return;
    setNombre(group.nombre);
    setObligatorio(group.obligatorio);
    setMinSelectRaw(String(group.min_select));
    setMaxSelectRaw(String(group.max_select));
    setActivo(group.activo);
  }, [
    group?.id,
    group?.nombre,
    group?.obligatorio,
    group?.min_select,
    group?.max_select,
    group?.activo,
  ]);

  const parsedMin = minSelectRaw.trim() === "" ? NaN : Number(minSelectRaw);
  const parsedMax = maxSelectRaw.trim() === "" ? NaN : Number(maxSelectRaw);

  const validation = useMemo(
    () =>
      validateGroupDraft({
        nombre,
        obligatorio,
        min_select: parsedMin,
        max_select: parsedMax,
      }),
    [nombre, obligatorio, parsedMin, parsedMax]
  );

  if (!group) {
    return (
      <section
        aria-label="Editor del grupo"
        className="flex-1 min-w-0 p-6 flex items-center justify-center text-center"
      >
        <p className="text-xs text-muted-foreground max-w-sm">
          Selecciona un grupo de la lista o crea uno nuevo con <span className="font-semibold text-foreground">+ Grupo</span> para editar sus reglas y opciones.
        </p>
      </section>
    );
  }

  const usage = getGroupUsage(group.id, catalog, platos);
  const ruleSentence = formatGroupRuleSentence({
    obligatorio,
    min_select: Number.isInteger(parsedMin) ? parsedMin : group.min_select,
    max_select: Number.isInteger(parsedMax) ? parsedMax : group.max_select,
  });

  const isDirty =
    nombre.trim() !== group.nombre ||
    obligatorio !== group.obligatorio ||
    parsedMin !== group.min_select ||
    parsedMax !== group.max_select ||
    activo !== group.activo;

  const handleToggleType = (nextRequired: boolean) => {
    setObligatorio(nextRequired);
    if (nextRequired) {
      const currentMin = Number.isInteger(parsedMin) ? parsedMin : 0;
      const currentMax = Number.isInteger(parsedMax) ? parsedMax : 1;
      if (currentMin < 1) setMinSelectRaw("1");
      if (currentMax < 1) setMaxSelectRaw("1");
    }
  };

  const handleSave = () => {
    if (!validation.valid) return;
    void onSaveGroup(group.id, {
      nombre,
      obligatorio,
      min_select: parsedMin,
      max_select: parsedMax,
      activo,
    });
  };

  return (
    <section
      aria-label="Editor del grupo"
      className="flex-1 min-w-0 p-5 sm:p-6 flex flex-col gap-4 overflow-y-auto"
    >
      {/* Top configuration fields */}
      <div className="flex flex-wrap items-end gap-3.5">
        <label className="flex-1 min-w-[200px] flex flex-col gap-1.5">
          <span className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold">
            Nombre del grupo
          </span>
          <input
            type="text"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            aria-invalid={Boolean(validation.errors.nombre)}
            className={`h-[42px] rounded-[10px] border bg-card px-3 text-[15px] font-semibold text-foreground outline-none transition-colors ${
              validation.errors.nombre
                ? "border-destructive focus:border-destructive"
                : "border-border focus:border-primary"
            }`}
          />
        </label>

        <div className="flex flex-col gap-1.5">
          <span className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold">
            Tipo
          </span>
          <div
            role="group"
            aria-label="Tipo de grupo"
            className="flex border border-border rounded-[10px] overflow-hidden h-[42px]"
          >
            <button
              type="button"
              aria-pressed={obligatorio}
              onClick={() => handleToggleType(true)}
              className={`px-3.5 text-[13px] cursor-pointer transition-colors ${
                obligatorio
                  ? "bg-primary text-primary-foreground font-bold"
                  : "bg-card text-muted-foreground hover:text-foreground font-medium"
              }`}
            >
              Obligatorio
            </button>
            <button
              type="button"
              aria-pressed={!obligatorio}
              onClick={() => handleToggleType(false)}
              className={`px-3.5 text-[13px] cursor-pointer transition-colors ${
                !obligatorio
                  ? "bg-primary text-primary-foreground font-bold"
                  : "bg-card text-muted-foreground hover:text-foreground font-medium"
              }`}
            >
              Opcional
            </button>
          </div>
        </div>

        <label className="flex flex-col gap-1.5 w-[90px]">
          <span className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold">
            Mínimo
          </span>
          <input
            type="number"
            min="0"
            step="1"
            value={minSelectRaw}
            onChange={(e) => setMinSelectRaw(e.target.value)}
            aria-invalid={Boolean(validation.errors.min_select || validation.errors.range)}
            className={`h-[42px] rounded-[10px] border bg-card px-2 text-center text-[13px] font-semibold text-foreground outline-none tabular-nums ${
              validation.errors.min_select || validation.errors.range
                ? "border-destructive focus:border-destructive"
                : "border-border focus:border-primary"
            }`}
          />
        </label>

        <label className="flex flex-col gap-1.5 w-[90px]">
          <span className="text-[10px] tracking-[0.1em] uppercase text-primary font-bold">
            Máximo
          </span>
          <input
            type="number"
            min="1"
            step="1"
            value={maxSelectRaw}
            onChange={(e) => setMaxSelectRaw(e.target.value)}
            aria-invalid={Boolean(validation.errors.max_select || validation.errors.range)}
            className={`h-[42px] rounded-[10px] border bg-card px-2 text-center text-[13px] font-semibold text-foreground outline-none tabular-nums ${
              validation.errors.max_select || validation.errors.range
                ? "border-destructive focus:border-destructive"
                : "border-border focus:border-primary"
            }`}
          />
        </label>
      </div>

      {/* Inline validation errors */}
      {!validation.valid && (
        <div
          role="alert"
          className="rounded-[10px] border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive flex flex-col gap-0.5"
        >
          {validation.messages.map((msg) => (
            <span key={msg}>{msg}</span>
          ))}
        </div>
      )}

      {/* Rule helper + usage + actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground flex-1 min-w-[240px]">
          {ruleSentence} {usage.summary}
        </p>

        <div className="flex items-center gap-3 shrink-0">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <Switch
              checked={activo}
              onCheckedChange={setActivo}
              aria-label="Grupo activo"
            />
            <span className="text-xs font-medium text-foreground">Activo</span>
          </label>

          <button
            type="button"
            disabled={!validation.valid || !isDirty || saving}
            onClick={handleSave}
            className="h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed transition-opacity"
          >
            {saving ? "Guardando..." : "Guardar"}
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => onRequestDeleteGroup(group, usage.dishCount)}
            aria-label={`Eliminar grupo ${group.nombre}`}
            className="h-9 px-2.5 rounded-[10px] border border-destructive/25 bg-destructive/10 text-destructive text-xs font-semibold hover:bg-destructive/20 cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Eliminar</span>
          </button>
        </div>
      </div>

      {/* Options table */}
      <div className="border border-border rounded-[12px] overflow-hidden bg-card">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-muted/50 text-[10px] tracking-[0.08em] uppercase text-muted-foreground font-bold">
                <th className="px-2 py-2.5 w-16">
                  <span className="sr-only">Orden</span>
                </th>
                <th className="px-2 py-2.5">Opción</th>
                <th className="px-2 py-2.5">Precio extra</th>
                <th className="px-3 py-2.5">Receta (descuenta inventario)</th>
                <th className="px-3 py-2.5">Costo</th>
                <th className="px-3 py-2.5">Disponible</th>
                <th className="px-2 py-2.5 w-10">
                  <span className="sr-only">Eliminar</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {options.length === 0 ? (
                <tr className="border-t border-border">
                  <td colSpan={7} className="px-4 py-6 text-center text-xs text-muted-foreground">
                    Este grupo aún no tiene opciones. Agrega la primera opción abajo.
                  </td>
                </tr>
              ) : (
                options.map((option, index) => {
                  const recipes = optionRecipesByOptionId.get(option.id) ?? [];
                  const recipeSummary = formatOptionRecipeSummary(recipes, insumosMap);
                  const recipeCost = computeOptionRecipeCost(recipes, insumosMap);

                  return (
                    <OptionRowInline
                      key={option.id}
                      option={option}
                      index={index}
                      total={options.length}
                      isSelected={option.id === selectedOptionId}
                      recipeSummary={recipeSummary}
                      recipeCost={recipeCost}
                      currencySymbol={currencySymbol}
                      formatMoney={formatMoney}
                      saving={saving}
                      onSelect={() => onSelectOption(option.id)}
                      onUpdate={(patch) => onUpdateOption(option.id, patch)}
                      onReorder={(dir) => onReorderOption(group.id, option.id, dir)}
                      onDelete={() => onRequestDeleteOption(option)}
                    />
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-3.5 py-2.5 border-t border-border">
          <button
            type="button"
            disabled={saving}
            onClick={() => onAddOption(group.id)}
            className="h-[34px] px-3 rounded-[8px] border border-dashed border-border bg-transparent text-[13px] font-medium text-foreground hover:border-primary/60 hover:bg-muted/40 disabled:opacity-50 cursor-pointer inline-flex items-center gap-1.5"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Agregar opción</span>
          </button>
        </div>
      </div>
    </section>
  );
}
