import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import type { ModifierGroup, OptionSnapshot } from "../../menu/lib/modifiers";
import {
  createModifierPickerState,
  decrementModifierOption,
  deriveModifierPickerState,
  incrementModifierOption,
  selectSingleOption,
  setPickerLineQuantity,
  setPickerNote,
  type ModifierPickerState,
} from "../lib/modifierPickerState";

export interface ModifierPickerConfirmPayload {
  opciones: OptionSnapshot[];
  unitPrice: number;
  cantidad: number;
  nota?: string;
}

export interface ModifierPickerDialogProps {
  open: boolean;
  mode?: "add" | "edit";
  platoName: string;
  basePrice: number;
  groups: ModifierGroup[];
  initialOptions?: readonly OptionSnapshot[];
  initialQuantity?: number;
  initialNote?: string;
  formatMoney: (amount: number) => string;
  onClose: () => void;
  onConfirm: (payload: ModifierPickerConfirmPayload) => void;
}

function formatExtraPrice(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return Number.isInteger(safe) ? `+${safe}` : `+${safe.toFixed(2)}`;
}

/**
 * Presentational POS modifier picker dialog (supports both add and edit modes).
 * All selection, validation, and pricing rules are delegated to `modifierPickerState`.
 */
export function ModifierPickerDialog({
  open,
  mode = "add",
  platoName,
  basePrice,
  groups,
  initialOptions,
  initialQuantity,
  initialNote,
  formatMoney,
  onClose,
  onConfirm,
}: ModifierPickerDialogProps) {
  const [pickerState, setPickerState] = useState<ModifierPickerState>(() =>
    createModifierPickerState({
      groups,
      basePrice,
      initialOptions,
      initialQuantity,
      initialNote,
    }),
  );

  useEffect(() => {
    if (!open) return;
    setPickerState(
      createModifierPickerState({
        groups,
        basePrice,
        initialOptions,
        initialQuantity,
        initialNote,
      }),
    );
  }, [open, groups, basePrice, initialOptions, initialQuantity, initialNote]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  const derived = useMemo(
    () => deriveModifierPickerState(pickerState),
    [pickerState],
  );

  if (!open) return null;

  const statusByGroupId = new Map(
    derived.groupStatuses.map((status) => [status.groupId, status]),
  );

  const handleConfirm = () => {
    if (!derived.isValid) return;
    const trimmedNote = pickerState.note.trim();
    onConfirm({
      opciones: derived.snapshot,
      unitPrice: derived.unitPrice,
      cantidad: pickerState.lineQuantity,
      ...(trimmedNote ? { nota: trimmedNote } : {}),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Opciones de ${platoName}`}
        className="w-full max-w-[620px] max-h-[90dvh] rounded-[18px] bg-card border border-border shadow-2xl flex flex-col overflow-hidden text-card-foreground"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-border flex items-center gap-3 shrink-0">
          <div className="flex-1 min-w-0">
            <h2 className="font-['Space_Grotesk',sans-serif] font-bold text-xl sm:text-[22px] text-foreground leading-tight truncate">
              {platoName}
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Precio base {formatMoney(basePrice)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-w-[44px] min-h-[44px] rounded-[10px] border border-border bg-transparent text-muted-foreground hover:text-foreground hover:bg-muted/50 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="px-5 sm:px-6 py-4 sm:py-5 flex-1 overflow-y-auto flex flex-col gap-5">
          {pickerState.groups.map((group) => {
            const status = statusByGroupId.get(group.id);
            const badgeClass =
              status?.badgeTone === "ready"
                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-bold"
                : status?.badgeTone === "required"
                  ? "bg-primary/15 text-primary font-bold"
                  : "bg-muted text-muted-foreground font-semibold";
            const isSingleSelect = group.maxSelect === 1;
            const groupTotal = status?.selectedCount ?? 0;

            return (
              <section key={group.id} className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-bold text-[15px] text-foreground">
                    {group.name}
                  </h3>
                  {status && (
                    <span className={`px-2.5 py-1 rounded-[6px] text-[11px] shrink-0 ${badgeClass}`}>
                      {status.badgeText}
                    </span>
                  )}
                </div>

                {isSingleSelect ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.options.map((option) => {
                      const selected = (pickerState.selections[option.id] ?? 0) > 0;
                      if (!option.available) {
                        return (
                          <button
                            key={option.id}
                            type="button"
                            disabled
                            aria-disabled="true"
                            className="min-h-[56px] rounded-[12px] border border-border bg-muted/40 text-muted-foreground px-3.5 flex items-center justify-between gap-2 cursor-not-allowed opacity-60"
                          >
                            <span className="truncate line-through">{option.name}</span>
                            <span className="text-[11px] shrink-0">Agotado</span>
                          </button>
                        );
                      }

                      return (
                        <button
                          key={option.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() =>
                            setPickerState((prev) =>
                              selectSingleOption(prev, group.id, option.id),
                            )
                          }
                          className={`min-h-[56px] rounded-[12px] px-3.5 flex items-center justify-between gap-2 cursor-pointer transition-colors text-left ${
                            selected
                              ? "border-2 border-primary bg-primary/10 text-foreground font-bold"
                              : "border border-border bg-background/70 hover:bg-muted/60 text-foreground"
                          }`}
                        >
                          <span className="truncate">{option.name}</span>
                          <span
                            className={`text-sm shrink-0 ${
                              option.extraPrice > 0
                                ? "text-primary font-semibold"
                                : "text-muted-foreground"
                            }`}
                          >
                            {option.extraPrice > 0
                              ? formatExtraPrice(option.extraPrice)
                              : "incluido"}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {group.options.map((option) => {
                      const qty = pickerState.selections[option.id] ?? 0;
                      if (!option.available) {
                        return (
                          <div
                            key={option.id}
                            aria-disabled="true"
                            className="min-h-[56px] rounded-[12px] border border-border bg-muted/40 text-muted-foreground px-3.5 flex items-center justify-between gap-2 opacity-60"
                          >
                            <span className="truncate line-through">
                              {option.name}{" "}
                              {option.extraPrice > 0
                                ? formatExtraPrice(option.extraPrice)
                                : ""}
                            </span>
                            <span className="text-[11px] shrink-0">Agotado</span>
                          </div>
                        );
                      }

                      const atMax =
                        qty >= option.maxQuantity || groupTotal >= group.maxSelect;

                      return (
                        <div
                          key={option.id}
                          className={`min-h-[56px] rounded-[12px] pl-3.5 pr-1.5 py-1.5 flex items-center justify-between gap-2 transition-colors ${
                            qty > 0
                              ? "border-2 border-primary bg-primary/10"
                              : "border border-border bg-background/70"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <span className="text-sm font-medium text-foreground truncate block">
                              {option.name}
                            </span>
                            <span
                              className={`text-xs ${
                                option.extraPrice > 0
                                  ? "text-primary font-semibold"
                                  : "text-muted-foreground"
                              }`}
                            >
                              {option.extraPrice > 0
                                ? formatExtraPrice(option.extraPrice)
                                : "incluido"}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              aria-label={`Quitar ${option.name}`}
                              disabled={qty <= 0}
                              onClick={() =>
                                setPickerState((prev) =>
                                  decrementModifierOption(prev, group.id, option.id),
                                )
                              }
                              className="min-w-[44px] min-h-[44px] rounded-[8px] border border-border bg-card text-foreground font-bold flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              −
                            </button>
                            <span className="w-6 text-center font-bold text-sm tabular-nums text-foreground">
                              {qty}
                            </span>
                            <button
                              type="button"
                              aria-label={`Agregar ${option.name}`}
                              disabled={atMax}
                              onClick={() =>
                                setPickerState((prev) =>
                                  incrementModifierOption(prev, group.id, option.id),
                                )
                              }
                              className="min-w-[44px] min-h-[44px] rounded-[8px] bg-primary text-primary-foreground font-bold flex items-center justify-center cursor-pointer border-none disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}

          {/* Note for kitchen */}
          <label className="flex flex-col gap-1.5">
            <span className="text-[11px] tracking-[0.08em] uppercase text-primary font-bold">
              Nota para cocina
            </span>
            <input
              type="text"
              value={pickerState.note}
              onChange={(e) =>
                setPickerState((prev) => setPickerNote(prev, e.target.value))
              }
              placeholder="Ej.: sin cebolla"
              className="min-h-[44px] rounded-[10px] border border-border bg-background text-foreground px-3 text-sm outline-none focus:border-primary transition-colors"
            />
          </label>
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-border bg-card flex flex-col gap-2 shrink-0">
          {!derived.isValid && derived.missingGroupNames.length > 0 && (
            <p className="text-xs font-medium text-primary" role="status">
              Falta elegir: {derived.missingGroupNames.join(", ")}
            </p>
          )}
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Menos"
                disabled={pickerState.lineQuantity <= 1}
                onClick={() =>
                  setPickerState((prev) =>
                    setPickerLineQuantity(prev, prev.lineQuantity - 1),
                  )
                }
                className="min-w-[44px] min-h-[44px] rounded-[10px] border border-border bg-muted text-foreground text-lg font-bold flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                −
              </button>
              <span className="font-bold text-base min-w-[24px] text-center tabular-nums text-foreground">
                {pickerState.lineQuantity}
              </span>
              <button
                type="button"
                aria-label="Más"
                onClick={() =>
                  setPickerState((prev) =>
                    setPickerLineQuantity(prev, prev.lineQuantity + 1),
                  )
                }
                className="min-w-[44px] min-h-[44px] rounded-[10px] border border-border bg-muted text-foreground text-lg font-bold flex items-center justify-center cursor-pointer"
              >
                +
              </button>
            </div>
            <button
              type="button"
              disabled={!derived.isValid}
              onClick={handleConfirm}
              className="flex-1 min-h-[48px] rounded-[12px] border-none bg-primary text-primary-foreground font-bold text-[15px] px-4 cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {mode === "edit" ? "Guardar cambios" : "Agregar a la orden"} ·{" "}
              {formatMoney(derived.totalPrice)}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
