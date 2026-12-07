import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import type { CatalogPlato, DishEditorMode } from "../hooks/useDishCatalog";
import {
  getAvailableGroupsForDish,
  getLinkedGroupEntriesForDish,
} from "../lib/modifierLibraryHelpers";
import type { ModifierCatalog } from "../lib/modifierTypes";
import { LockedTabPanel } from "./LockedTabPanel";

export interface DishOptionsPanelProps {
  mode: DishEditorMode;
  selected: CatalogPlato | null;
  canUseModifiers: boolean;
  modifierCatalog: ModifierCatalog;
  saving?: boolean;
  /** Last failed link/unlink/reorder, shown here so a failed click is never silent. */
  errorMessage?: string;
  initialPickerOpen?: boolean;
  onLinkGroup?: (platoId: number, groupId: string) => Promise<boolean>;
  onUnlinkGroup?: (linkId: string) => Promise<boolean>;
  onReorderGroup?: (
    platoId: number,
    linkId: string,
    direction: "up" | "down"
  ) => Promise<boolean>;
  onCreateAndLinkGroup?: (platoId: number) => Promise<void>;
  onOpenOpcionesTab?: () => void;
}

export function DishOptionsPanel({
  mode,
  selected,
  canUseModifiers,
  modifierCatalog,
  saving = false,
  errorMessage = "",
  initialPickerOpen = false,
  onLinkGroup,
  onUnlinkGroup,
  onReorderGroup,
  onCreateAndLinkGroup,
  onOpenOpcionesTab,
}: DishOptionsPanelProps) {
  const [pickerOpen, setPickerOpen] = useState(initialPickerOpen);

  const linkedEntries = useMemo(
    () => (selected ? getLinkedGroupEntriesForDish(selected.id, modifierCatalog) : []),
    [selected, modifierCatalog]
  );

  const availableGroups = useMemo(
    () => (selected ? getAvailableGroupsForDish(selected.id, modifierCatalog) : []),
    [selected, modifierCatalog]
  );

  if (!canUseModifiers) {
    return (
      <LockedTabPanel
        description="Los grupos de opciones y adicionales están disponibles desde el plan Profesional."
      />
    );
  }

  if (mode === "add" || !selected) {
    return (
      <div className="rounded-[12px] border border-dashed border-border bg-background/40 p-6 text-center flex flex-col items-center gap-2">
        <h4 className="font-['Space_Grotesk'] text-sm font-bold text-foreground">
          Guarda el plato primero
        </h4>
        <p className="text-xs text-muted-foreground max-w-[280px]">
          Primero guarda este plato en Detalles para poder vincular grupos de opciones.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-[10px] border border-destructive/20 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
        >
          {errorMessage}
        </div>
      )}
      {linkedEntries.length === 0 ? (
        <div className="rounded-[12px] border border-dashed border-border bg-background/40 p-5 text-center text-xs text-muted-foreground">
          Este plato aún no tiene grupos de opciones vinculados.
        </div>
      ) : (
        linkedEntries.map(({ link, group, options }, index) => {
          const ruleBadge = group.obligatorio
            ? `Obligatorio · ${
                group.min_select === group.max_select
                  ? group.min_select
                  : `${group.min_select}–${group.max_select}`
              }`
            : `Opcional · hasta ${group.max_select}`;

          return (
            <div
              key={link.id}
              className="border border-border rounded-[12px] bg-background p-3.5"
            >
              <div className="flex items-center gap-1.5">
                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={saving || index === 0 || !onReorderGroup}
                    onClick={() => void onReorderGroup?.(selected.id, link.id, "up")}
                    aria-label={`Subir grupo ${group.nombre}`}
                    className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowUp className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={saving || index === linkedEntries.length - 1 || !onReorderGroup}
                    onClick={() => void onReorderGroup?.(selected.id, link.id, "down")}
                    aria-label={`Bajar grupo ${group.nombre}`}
                    className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <ArrowDown className="size-3.5" />
                  </button>
                </div>

                <div className="flex-1 min-w-0 font-bold text-[14px] text-foreground truncate">
                  {group.nombre}
                </div>

                {!group.activo && (
                  <span className="px-2 py-0.5 rounded-[6px] bg-muted text-muted-foreground text-[10px] font-semibold shrink-0">
                    Inactivo
                  </span>
                )}

                <span
                  className={`px-2 py-0.5 rounded-[6px] text-[11px] shrink-0 ${
                    group.obligatorio
                      ? "bg-primary/15 text-primary font-bold"
                      : "bg-muted text-muted-foreground font-semibold"
                  }`}
                >
                  {ruleBadge}
                </span>

                <button
                  type="button"
                  disabled={saving || !onUnlinkGroup}
                  onClick={() => void onUnlinkGroup?.(link.id)}
                  aria-label={`Desvincular grupo ${group.nombre}`}
                  className="p-1 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer disabled:opacity-40 shrink-0"
                >
                  <X className="size-3.5" />
                </button>
              </div>

              {options.length === 0 ? (
                <p className="text-[11px] text-muted-foreground mt-2.5">
                  Sin opciones configuradas en este grupo.
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 mt-2.5">
                  {options.map((opt) => (
                    <span
                      key={opt.id}
                      className={`px-2.5 py-1 rounded-[8px] bg-muted text-xs inline-flex items-center gap-1 ${
                        !opt.disponible
                          ? "line-through text-muted-foreground opacity-65"
                          : "text-foreground"
                      }`}
                    >
                      <span>{opt.nombre}</span>
                      <span
                        className={
                          !opt.disponible
                            ? "text-muted-foreground"
                            : opt.precio_extra > 0
                              ? "text-primary font-semibold"
                              : "text-muted-foreground"
                        }
                      >
                        +{opt.precio_extra}
                      </span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Existing group picker */}
      {pickerOpen && (
        <div className="rounded-[12px] border border-border bg-background p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Grupos disponibles
            </span>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              aria-label="Cerrar selector de grupos"
              className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            >
              <X className="size-3.5" />
            </button>
          </div>

          {availableGroups.length === 0 ? (
            <p className="text-xs text-muted-foreground py-1">
              Todos los grupos activos ya están vinculados a este plato, o aún no creaste ninguno.
            </p>
          ) : (
            <div className="flex flex-col gap-1 max-h-44 overflow-y-auto">
              {availableGroups.map((group) => (
                <button
                  key={group.id}
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    void onLinkGroup?.(selected.id, group.id).then((ok) => {
                      if (ok) setPickerOpen(false);
                    });
                  }}
                  className="w-full text-left px-3 py-2 rounded-[8px] border border-border bg-card hover:border-primary/60 hover:bg-muted/50 flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors"
                >
                  <span className="font-semibold text-foreground truncate">{group.nombre}</span>
                  <span className="text-[11px] text-muted-foreground shrink-0">
                    {group.obligatorio ? `Oblig. · ${group.min_select}` : `Opc. · hasta ${group.max_select}`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Action buttons */}
      <div className="flex flex-col sm:flex-row gap-2">
        <button
          type="button"
          disabled={saving}
          onClick={() => setPickerOpen((prev) => !prev)}
          className="flex-1 h-10 rounded-[10px] border border-dashed border-border bg-transparent px-3 text-[13px] font-semibold text-foreground hover:border-primary/60 hover:bg-muted/40 disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-1.5"
        >
          <Plus className="size-3.5" aria-hidden="true" />
          <span>Usar grupo existente</span>
        </button>

        <button
          type="button"
          disabled={saving || !onCreateAndLinkGroup}
          onClick={() => void onCreateAndLinkGroup?.(selected.id)}
          className="flex-1 h-10 rounded-[10px] border border-border bg-background px-3 text-[13px] font-semibold text-primary hover:bg-muted/50 disabled:opacity-50 cursor-pointer"
        >
          Crear grupo nuevo
        </button>
      </div>

      <p className="text-xs text-muted-foreground leading-relaxed">
        Los grupos se editan en{" "}
        {onOpenOpcionesTab ? (
          <button
            type="button"
            onClick={onOpenOpcionesTab}
            className="text-primary font-semibold hover:underline cursor-pointer bg-transparent border-0 p-0 font-inherit"
          >
            Opciones
          </button>
        ) : (
          <span className="text-primary font-semibold">Opciones</span>
        )}{" "}
        y el cambio se aplica a todos los platos que los usan.
      </p>
    </div>
  );
}
