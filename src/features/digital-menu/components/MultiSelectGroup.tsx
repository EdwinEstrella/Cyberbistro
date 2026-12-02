import { Check, Minus, Plus } from "lucide-react";
import type { ModifierGroup } from "../../menu/lib/modifiers";
import type { ModifierVariantStyles } from "./ModifierGroupSections";
import { OptionLabel } from "./OptionLabel";
import { UnavailableOptionRow } from "./UnavailableOptionRow";

export interface MultiSelectGroupProps {
  group: ModifierGroup;
  selections: Readonly<Record<string, number>>;
  selectedCount: number;
  currency: string;
  currencyFormatter: (value: number, currency: string) => string;
  styles: ModifierVariantStyles;
  onIncrementOption: (groupId: string, optionId: string) => void;
  onDecrementOption: (groupId: string, optionId: string) => void;
}

/**
 * Renders a multi-choice (`maxSelect > 1`) modifier group with checkboxes or quantity steppers.
 */
export function MultiSelectGroup({
  group,
  selections,
  selectedCount,
  currency,
  currencyFormatter,
  styles,
  onIncrementOption,
  onDecrementOption,
}: MultiSelectGroupProps) {
  return (
    <div className="mt-2 flex flex-col">
      {group.options.map((option, idx) => {
        const qty = selections[option.id] ?? 0;
        const dividerClass = idx < group.options.length - 1 ? `border-b ${styles.rowBorder}` : "";

        if (!option.available) {
          return (
            <UnavailableOptionRow
              key={option.id}
              option={option}
              currency={currency}
              currencyFormatter={currencyFormatter}
              dividerClass={dividerClass}
              mutedColor={styles.mutedColor}
              optionalBadgeClass={styles.optionalBadge}
            />
          );
        }

        const atGroupMax = selectedCount >= group.maxSelect;
        const atOptionMax = qty >= option.maxQuantity || atGroupMax;

        if (option.maxQuantity === 1) {
          const checked = qty > 0;
          const disabled = !checked && atGroupMax;

          return (
            <button
              key={option.id}
              type="button"
              role="checkbox"
              aria-checked={checked}
              disabled={disabled}
              onClick={() =>
                checked
                  ? onDecrementOption(group.id, option.id)
                  : onIncrementOption(group.id, option.id)
              }
              className={`flex w-full items-center justify-between gap-3 py-3 text-left transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${dividerClass}`}
            >
              <OptionLabel
                name={option.name}
                extraPrice={option.extraPrice}
                currency={currency}
                currencyFormatter={currencyFormatter}
                nameClassName={checked ? `font-semibold ${styles.titleColor}` : styles.titleColor}
                priceClassName={`font-medium ${styles.mutedColor}`}
              />
              <span
                aria-hidden="true"
                className={`flex size-5 shrink-0 items-center justify-center rounded-[6px] border-2 transition ${
                  checked
                    ? "border-[#ff906d] bg-[#ff906d] text-[#131313]"
                    : styles.unselectedIndicator
                }`}
              >
                {checked && <Check className="size-3.5 stroke-[3]" />}
              </span>
            </button>
          );
        }

        return (
          <div
            key={option.id}
            className={`flex items-center justify-between gap-3 py-2.5 ${dividerClass}`}
          >
            <OptionLabel
              name={option.name}
              extraPrice={option.extraPrice}
              currency={currency}
              currencyFormatter={currencyFormatter}
              nameClassName={qty > 0 ? `font-semibold ${styles.titleColor}` : styles.titleColor}
              priceClassName={`font-medium ${styles.mutedColor}`}
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => onDecrementOption(group.id, option.id)}
                disabled={qty <= 0}
                aria-label={`Quitar ${option.name}`}
                className={`flex size-8 items-center justify-center rounded-full border ${styles.controlBg} ${styles.titleColor} transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed`}
              >
                <Minus className="size-3.5" aria-hidden="true" />
              </button>
              <span className={`min-w-[20px] text-center text-xs font-bold tabular-nums ${styles.titleColor}`}>
                {qty}
              </span>
              <button
                type="button"
                onClick={() => onIncrementOption(group.id, option.id)}
                disabled={atOptionMax}
                aria-label={`Agregar ${option.name}`}
                className="flex size-8 items-center justify-center rounded-full bg-[#ff906d] text-[#5b1600] font-bold transition cursor-pointer hover:bg-[#ffb59c] disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <Plus className="size-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
