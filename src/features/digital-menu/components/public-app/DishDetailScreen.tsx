import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Minus, Plus } from "lucide-react";
import type { OptionSnapshot } from "../../../menu/lib/modifiers";
import {
  createModifierPickerState,
  decrementModifierOption,
  deriveModifierPickerState,
  incrementModifierOption,
  selectSingleOption,
  setPickerLineQuantity,
  setPickerNote,
  type ModifierPickerState,
} from "../../../pos/lib/modifierPickerState";
import type { PublicMenuItem } from "../../lib/types";
import { formatDishPriceLabel } from "../../lib/formatDishPriceLabel";
import {
  initialOpenGroupId,
  nextOpenGroupIdAfterPick,
  toggleOpenGroupId,
} from "../../lib/modifierAccordion";
import { DishImage } from "../DishImage";
import { ModifierGroupSections } from "../ModifierGroupSections";
import { getCategoryIcon } from "../../lib/categoryIcons";
import { publicMenuTheme } from "./publicMenuTheme";
import { useSheetDialog } from "../../hooks/useSheetDialog";
import { useBackButtonClose } from "../../hooks/useBackButtonClose";

export interface DishDetailScreenProps {
  isOpen: boolean;
  item: PublicMenuItem | null;
  onClose: () => void;
  onAddWithDetails: (
    item: PublicMenuItem,
    quantity: number,
    note?: string,
    opciones?: OptionSnapshot[],
  ) => void;
  currency: string;
  currencyFormatter: (value: number, code: string) => string;
  initialNotes?: string;
}

export function DishDetailScreen({
  isOpen,
  item,
  onClose,
  onAddWithDetails,
  currency,
  currencyFormatter,
  initialNotes = "",
}: DishDetailScreenProps) {
  const groups = item?.modifier_groups ?? [];
  const basePrice = item?.price ?? 0;

  const [pickerState, setPickerState] = useState<ModifierPickerState>(() =>
    createModifierPickerState({
      groups,
      basePrice,
      initialQuantity: 1,
      initialNote: initialNotes ?? "",
    }),
  );

  const derived = useMemo(
    () => deriveModifierPickerState(pickerState),
    [pickerState],
  );

  const [openGroupId, setOpenGroupId] = useState<string | null>(() =>
    initialOpenGroupId(pickerState.groups, deriveModifierPickerState(pickerState).groupStatuses),
  );
  const headerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const pendingScrollGroupIdRef = useRef<string | null>(null);

  useEffect(() => {
    const targetId = pendingScrollGroupIdRef.current;
    if (!targetId) return;
    pendingScrollGroupIdRef.current = null;
    const el = headerRefs.current[targetId];
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [openGroupId]);

  const backButtonRef = useRef<HTMLButtonElement | null>(null);
  const activeOpen = isOpen && Boolean(item);

  useSheetDialog({
    isOpen: activeOpen,
    onClose,
    initialFocusRef: backButtonRef,
  });

  useBackButtonClose(activeOpen, onClose);

  if (!isOpen || !item) return null;

  const CategoryIcon = getCategoryIcon(item.category);
  const qty = pickerState.lineQuantity;
  const note = pickerState.note;
  const hasModifiers = groups.length > 0;
  const canSubmit = !hasModifiers || derived.isValid;

  const priceLabel = formatDishPriceLabel({
    price: item.price,
    groups,
    currency,
    currencyFormatter,
  });

  const handleDecrement = () => {
    setPickerState((prev) => setPickerLineQuantity(prev, Math.max(1, prev.lineQuantity - 1)));
  };

  const handleIncrement = () => {
    setPickerState((prev) => setPickerLineQuantity(prev, Math.min(99, prev.lineQuantity + 1)));
  };

  const handleAdd = () => {
    if (!canSubmit) return;
    const trimmed = note.trim();
    const cleanNote = trimmed.length > 0 ? trimmed : undefined;
    if (derived.snapshot.length > 0) {
      onAddWithDetails(item, qty, cleanNote, derived.snapshot);
    } else {
      onAddWithDetails(item, qty, cleanNote);
    }
    onClose();
  };

  const buttonLabel =
    !canSubmit && derived.missingGroupNames.length > 0
      ? `Elige: ${derived.missingGroupNames.join(", ")}`
      : `Agregar · ${currencyFormatter(derived.totalPrice, currency)}`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dish-detail-title"
      style={publicMenuTheme.rootStyle}
      className={`fixed inset-0 z-50 h-dvh bg-[#141414] text-[#fafafa] ${publicMenuTheme.fontClass}`}
    >
      <div className="max-w-[480px] mx-auto h-full flex flex-col">
        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overscroll-y-contain">
          {/* Edge-to-edge 220px hero with top-left Volver button */}
          <div className="relative h-[220px] w-full bg-[#1a1a1a] flex items-center justify-center">
            {item.image_url ? (
              <DishImage
                src={item.image_url}
                alt={item.name}
                className="h-[220px] w-full object-cover"
                fallbackClassName="h-[220px] w-full flex items-center justify-center bg-[#1a1a1a] text-[#adaaaa]"
              />
            ) : (
              <div
                role="img"
                aria-label={`Sin imagen para ${item.name}`}
                className="h-[220px] w-full flex items-center justify-center bg-[#1a1a1a] text-[#adaaaa]"
              >
                <CategoryIcon className="size-16 text-[#ff906d] opacity-40" aria-hidden="true" />
              </div>
            )}

            <button
              ref={backButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Volver"
              className="absolute top-3 left-3 flex size-10 items-center justify-center rounded-full bg-black/55 text-[#fafafa] hover:bg-black/75 transition cursor-pointer z-10 active:scale-95"
            >
              <ChevronLeft className="size-5" aria-hidden="true" />
            </button>
          </div>

          {/* Text block: 18px padding */}
          <div className="p-[18px]">
            <h2
              id="dish-detail-title"
              className={`text-[24px] font-bold text-[#fafafa] leading-tight ${publicMenuTheme.headingFontClass}`}
            >
              {item.name}
            </h2>

            {item.description && (
              <p className="mt-1.5 text-sm text-[#a3a3a3] leading-relaxed">
                {item.description}
              </p>
            )}

            <p className="mt-2 text-base font-bold text-[#ff906d] tabular-nums">
              {priceLabel}
            </p>
          </div>

          {/* Modifier groups & kitchen notes */}
          <div className="px-[18px] pb-6 space-y-4">
            {hasModifiers && (
              <ModifierGroupSections
                variant="public"
                collapsible
                openGroupId={openGroupId}
                onToggleGroup={(groupId) =>
                  setOpenGroupId((prev) => toggleOpenGroupId(prev, groupId))
                }
                onHeaderRef={(groupId, el) => {
                  headerRefs.current[groupId] = el;
                }}
                groups={pickerState.groups}
                selections={pickerState.selections}
                groupStatuses={derived.groupStatuses}
                currency={currency}
                currencyFormatter={currencyFormatter}
                onSelectSingle={(groupId, optionId) => {
                  const nextState = selectSingleOption(pickerState, groupId, optionId);
                  setPickerState(nextState);
                  const nextDerived = deriveModifierPickerState(nextState);
                  const nextOpen = nextOpenGroupIdAfterPick(
                    nextState.groups,
                    nextDerived.groupStatuses,
                    groupId,
                  );
                  if (nextOpen && nextOpen !== openGroupId) {
                    pendingScrollGroupIdRef.current = nextOpen;
                  }
                  setOpenGroupId(nextOpen);
                }}
                onIncrementOption={(groupId, optionId) =>
                  setPickerState((prev) => incrementModifierOption(prev, groupId, optionId))
                }
                onDecrementOption={(groupId, optionId) =>
                  setPickerState((prev) => decrementModifierOption(prev, groupId, optionId))
                }
              />
            )}

            {/* Nota para cocina */}
            <div className="space-y-1.5 pt-1">
              <label
                htmlFor="dish-kitchen-notes"
                className="block text-sm font-bold text-[#fafafa]"
              >
                Nota para cocina
              </label>
              <textarea
                id="dish-kitchen-notes"
                rows={2}
                maxLength={300}
                value={note}
                onChange={(e) => setPickerState((prev) => setPickerNote(prev, e.target.value))}
                placeholder="Ej.: sin cebolla, poca sal"
                className="w-full resize-none rounded-[14px] border border-[#262626] bg-[#1a1a1a] p-3 text-sm text-[#fafafa] placeholder-[#adaaaa]/60 focus:border-[#ff906d] focus:outline-hidden transition"
              />
            </div>
          </div>
        </div>

        {/* Fixed Footer */}
        <div className="shrink-0 border-t border-[#262626] bg-[#141414] px-[18px] py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] flex items-center gap-3">
          {/* Quantity stepper pill */}
          <div
            role="group"
            aria-label={`Cantidad de ${item.name}`}
            className="flex items-center rounded-full bg-[#1a1a1a] border border-[#262626] p-1 shrink-0"
          >
            <button
              type="button"
              onClick={handleDecrement}
              disabled={qty <= 1}
              aria-label="Quitar uno"
              className="flex size-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#262626] text-[#fafafa] hover:bg-[#3a3a3a] active:scale-90 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Minus className="size-4" aria-hidden="true" />
            </button>
            <span
              data-testid="dish-detail-qty"
              className="min-w-[32px] px-2 text-center text-sm font-bold text-[#fafafa] tabular-nums"
            >
              {qty}
            </span>
            <button
              type="button"
              onClick={handleIncrement}
              disabled={qty >= 99}
              aria-label="Agregar uno"
              className="flex size-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#ff906d] text-[#5b1600] font-bold hover:bg-[#ffb59c] active:scale-90 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Plus className="size-4" aria-hidden="true" />
            </button>
          </div>

          {/* Primary button */}
          <button
            type="button"
            data-testid="dish-detail-add-btn"
            disabled={!canSubmit}
            onClick={handleAdd}
            className="flex-1 min-w-0 h-[50px] rounded-full bg-[#ff7346] px-5 text-sm font-bold text-[#121212] hover:bg-[#ff855e] active:scale-98 transition shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed tabular-nums"
          >
            <span className="block truncate">{buttonLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
