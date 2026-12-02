import { Layers, Plus } from "lucide-react";
import type { CatalogPlato } from "../../lib/dishCatalogOps";
import { getGroupUsage } from "../../lib/modifierLibraryHelpers";
import type {
  ModifierCatalog,
  ModifierGroupRow,
} from "../../lib/modifierTypes";

export interface ModifierGroupListProps {
  groups: readonly ModifierGroupRow[];
  catalog: Pick<ModifierCatalog, "options" | "platoGroups">;
  platos: readonly Pick<CatalogPlato, "id" | "nombre">[];
  selectedGroupId: string | null;
  saving?: boolean;
  onSelectGroup: (groupId: string) => void;
  onCreateGroup: () => void;
}

export function ModifierGroupList({
  groups,
  catalog,
  platos,
  selectedGroupId,
  saving = false,
  onSelectGroup,
  onCreateGroup,
}: ModifierGroupListProps) {
  const optionCountByGroup = new Map<string, number>();
  for (const option of catalog.options) {
    optionCountByGroup.set(option.group_id, (optionCountByGroup.get(option.group_id) ?? 0) + 1);
  }

  return (
    <section
      aria-label="Grupos"
      className="w-full lg:w-[320px] lg:border-r border-b lg:border-b-0 border-border p-4 flex flex-col gap-2 shrink-0 overflow-y-auto"
    >
      {groups.length === 0 ? (
        <div className="rounded-[12px] border border-dashed border-border bg-card/50 p-5 text-center flex flex-col items-center gap-3 my-auto">
          <div className="size-10 rounded-full bg-primary/10 text-primary flex items-center justify-center">
            <Layers className="size-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h3 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
              Sin grupos de opciones
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Crea grupos reutilizables como <span className="font-semibold text-foreground">&ldquo;Elige tu carne&rdquo;</span> o <span className="font-semibold text-foreground">&ldquo;Adicionales&rdquo;</span> y vincúlalos a tus platos.
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onCreateGroup}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-[10px] bg-primary text-primary-foreground text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span>Crear primer grupo</span>
          </button>
        </div>
      ) : (
        groups.map((group) => {
          const isSelected = group.id === selectedGroupId;
          const optionCount = optionCountByGroup.get(group.id) ?? 0;
          const { dishCount } = getGroupUsage(group.id, catalog, platos);
          const optionLabel = optionCount === 1 ? "1 opción" : `${optionCount} opciones`;
          const dishLabel = dishCount === 1 ? "1 plato" : `${dishCount} platos`;

          return (
            <button
              key={group.id}
              type="button"
              onClick={() => onSelectGroup(group.id)}
              className={`w-full text-left p-3 rounded-[12px] transition-colors cursor-pointer ${
                isSelected
                  ? "bg-muted/60 border-[1.5px] border-primary"
                  : "bg-card border border-border hover:bg-muted/40"
              } ${!group.activo ? "opacity-65" : ""}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[13px] text-foreground truncate">
                  {group.nombre}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {!group.activo && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-semibold">
                      Inactivo
                    </span>
                  )}
                  <span
                    className={`text-[11px] font-semibold ${
                      group.obligatorio ? "text-primary" : "text-muted-foreground"
                    }`}
                  >
                    {group.obligatorio ? "Oblig." : "Opc."}
                  </span>
                </div>
              </div>
              <div className="text-xs text-muted-foreground mt-1">
                {optionLabel} · usado en {dishLabel}
              </div>
            </button>
          );
        })
      )}
    </section>
  );
}
