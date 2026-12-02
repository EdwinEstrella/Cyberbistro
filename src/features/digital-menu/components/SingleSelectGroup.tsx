import type { ModifierGroup } from "../../menu/lib/modifiers";
import type { ModifierVariantStyles } from "./ModifierGroupSections";
import { OptionLabel } from "./OptionLabel";
import { UnavailableOptionRow } from "./UnavailableOptionRow";

export interface SingleSelectGroupProps {
  group: ModifierGroup;
  selections: Readonly<Record<string, number>>;
  currency: string;
  currencyFormatter: (value: number, currency: string) => string;
  styles: ModifierVariantStyles;
  onSelectSingle: (groupId: string, optionId: string) => void;
}

/**
 * Renders a single-choice (`maxSelect === 1`) radio modifier group.
 */
export function SingleSelectGroup({
  group,
  selections,
  currency,
  currencyFormatter,
  styles,
  onSelectSingle,
}: SingleSelectGroupProps) {
  return (
    <div role="radiogroup" aria-label={group.name} className="mt-2 flex flex-col">
      {group.options.map((option, idx) => {
        const selected = (selections[option.id] ?? 0) > 0;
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

        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelectSingle(group.id, option.id)}
            className={`flex w-full items-center justify-between gap-3 py-3 text-left transition cursor-pointer ${dividerClass}`}
          >
            <OptionLabel
              name={option.name}
              extraPrice={option.extraPrice}
              currency={currency}
              currencyFormatter={currencyFormatter}
              nameClassName={selected ? `font-semibold ${styles.titleColor}` : styles.titleColor}
              priceClassName={`font-medium ${styles.mutedColor}`}
            />
            <span
              aria-hidden="true"
              className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
                selected ? "border-[#ff906d] bg-[#ff906d]" : styles.unselectedIndicator
              }`}
            >
              {selected && <span className="size-2 rounded-full bg-[#131313]" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
