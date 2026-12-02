import type { ModifierOption } from "../../menu/lib/modifiers";
import { OptionLabel } from "./OptionLabel";

export interface UnavailableOptionRowProps {
  option: ModifierOption;
  currency: string;
  currencyFormatter: (value: number, currency: string) => string;
  dividerClass: string;
  mutedColor: string;
  optionalBadgeClass: string;
}

/**
 * Renders a sold-out / unavailable modifier option row with an "Agotado" badge.
 */
export function UnavailableOptionRow({
  option,
  currency,
  currencyFormatter,
  dividerClass,
  mutedColor,
  optionalBadgeClass,
}: UnavailableOptionRowProps) {
  return (
    <div
      aria-disabled="true"
      className={`flex items-center justify-between gap-3 py-3 opacity-55 ${dividerClass}`}
    >
      <OptionLabel
        name={option.name}
        extraPrice={option.extraPrice}
        currency={currency}
        currencyFormatter={currencyFormatter}
        nameClassName={`line-through ${mutedColor}`}
        priceClassName={mutedColor}
      />
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${optionalBadgeClass}`}
      >
        Agotado
      </span>
    </div>
  );
}
