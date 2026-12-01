import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { ConfirmModal } from "../../../shared/components/ConfirmModal";
import { ModifierGroupEditor } from "../components/options/ModifierGroupEditor";
import { ModifierGroupList } from "../components/options/ModifierGroupList";
import { OptionRecipePanel } from "../components/options/OptionRecipePanel";
import type { ModifierLibraryController } from "../hooks/useModifierLibrary";
import type { CatalogPlato } from "../lib/dishCatalogOps";
import type { ModifierGroupRow, ModifierOptionRow } from "../lib/modifierTypes";

export interface OpcionesTabProps {
  library?: ModifierLibraryController;
  platos?: readonly CatalogPlato[];
  formatMoney?: (amount: number) => string;
  currencySymbol?: string;
}

const DEFAULT_FORMAT_MONEY = (amount: number) =>
  `RD$ ${(Number.isFinite(amount) ? amount : 0).toFixed(2)}`;

export function OpcionesTab({
  library,
  platos = [],
  formatMoney = DEFAULT_FORMAT_MONEY,
  currencySymbol = "RD$",
}: OpcionesTabProps) {
  const [confirmState, setConfirmState] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({ open: false, title: "Confirmar", message: "", onConfirm: () => {} });

  if (!library) {
    return (
      <div className="p-8 rounded-[12px] border border-border bg-card flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <RefreshCw className="size-5 animate-spin text-primary" />
        <span className="text-xs font-semibold font-['Space_Grotesk']">
          Cargando biblioteca de opciones...
        </span>
      </div>
    );
  }

  if (library.loading) {
    return (
      <div className="p-8 m-4 sm:m-6 rounded-[12px] border border-border bg-card flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <RefreshCw className="size-5 animate-spin text-primary" />
        <span className="text-xs font-semibold font-['Space_Grotesk']">
          Cargando grupos de opciones...
        </span>
      </div>
    );
  }

  const handleRequestDeleteGroup = (group: ModifierGroupRow, dishCount: number) => {
    const message =
      dishCount > 0
        ? `¿Eliminar el grupo "${group.nombre}"?\n\nEstá asignado a ${dishCount} ${dishCount === 1 ? "plato" : "platos"} y dejará de mostrarse en ellos.`
        : `¿Eliminar el grupo "${group.nombre}"? Esta acción no se puede deshacer.`;

    setConfirmState({
      open: true,
      title: "Eliminar Grupo",
      message,
      onConfirm: () => {
        void library.removeGroup(group.id);
      },
    });
  };

  const handleRequestDeleteOption = (option: ModifierOptionRow) => {
    setConfirmState({
      open: true,
      title: "Eliminar Opción",
      message: `¿Eliminar la opción "${option.nombre}" y su receta asociada?`,
      onConfirm: () => {
        void library.removeOption(option.id);
      },
    });
  };

  const selectedOptionRecipes = library.selectedOption
    ? (library.optionRecipesByOptionId.get(library.selectedOption.id) ?? [])
    : [];

  return (
    <>
      <div className="flex-1 flex flex-col min-h-0">
        {/* Subheader matching Opciones.dc.html */}
        <div className="min-h-[64px] border-b border-border px-4 sm:px-5 py-2.5 flex flex-wrap items-center gap-3 bg-background shrink-0">
          <div className="min-w-0">
            <h2 className="font-['Space_Grotesk'] font-bold text-base text-foreground leading-tight">
              Opciones
            </h2>
            <p className="text-[11px] text-muted-foreground">
              Grupos reutilizables: carnes, adicionales, bebidas de combo…
            </p>
          </div>
          <div className="flex-1 min-w-[8px]" />
          <button
            type="button"
            disabled={library.saving}
            onClick={() => void library.createGroup()}
            className="h-[38px] px-4 rounded-[10px] bg-primary text-primary-foreground font-bold text-[13px] hover:opacity-90 disabled:opacity-50 transition-opacity cursor-pointer whitespace-nowrap"
          >
            + Grupo
          </button>
        </div>

        {library.error && (
          <div className="mx-4 sm:mx-5 mt-3 rounded-[10px] border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
            {library.error}
          </div>
        )}

        {/* 3-region body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
          <ModifierGroupList
            groups={library.sortedGroups}
            catalog={library.catalog}
            platos={platos}
            selectedGroupId={library.selectedGroupId}
            saving={library.saving}
            onSelectGroup={(id) => {
              library.setSelectedGroupId(id);
              library.setSelectedOptionId(null);
            }}
            onCreateGroup={() => void library.createGroup()}
          />

          <ModifierGroupEditor
            group={library.selectedGroup}
            options={library.selectedGroupOptions}
            catalog={library.catalog}
            platos={platos}
            optionRecipesByOptionId={library.optionRecipesByOptionId}
            insumosMap={library.insumosMap}
            selectedOptionId={library.selectedOptionId}
            currencySymbol={currencySymbol}
            formatMoney={formatMoney}
            saving={library.saving}
            onSelectOption={library.setSelectedOptionId}
            onSaveGroup={library.updateGroup}
            onRequestDeleteGroup={handleRequestDeleteGroup}
            onAddOption={(groupId) => void library.addOption(groupId)}
            onUpdateOption={library.updateOption}
            onReorderOption={(groupId, optionId, dir) =>
              void library.reorderOption(groupId, optionId, dir)
            }
            onRequestDeleteOption={handleRequestDeleteOption}
          />

          <OptionRecipePanel
            option={library.selectedOption}
            recipes={selectedOptionRecipes}
            insumos={library.insumos}
            insumosMap={library.insumosMap}
            formatMoney={formatMoney}
            saving={library.saving}
            onAddRecipeLine={({ optionId, insumoId, cantidad, unidad }) =>
              library.addOptionRecipeLine(optionId, insumoId, cantidad, unidad)
            }
            onUpdateRecipeLine={(recipeId, cantidad) =>
              library.updateOptionRecipeLine(recipeId, cantidad)
            }
            onRemoveRecipeLine={(recipeId) => library.removeOptionRecipeLine(recipeId)}
          />
        </div>
      </div>

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        onConfirm={() => {
          confirmState.onConfirm();
          setConfirmState((s) => ({ ...s, open: false }));
        }}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
        variant="danger"
      />
    </>
  );
}
