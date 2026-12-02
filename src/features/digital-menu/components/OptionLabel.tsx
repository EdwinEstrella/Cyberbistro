export interface OptionLabelProps {
  name: string;
  extraPrice: number;
  currency: string;
  currencyFormatter: (value: number, currency: string) => string;
  nameClassName: string;
  priceClassName: string;
}

/**
 * Renders a modifier option's name and optional `+ <price>` suffix.
 */
export function OptionLabel({
  name,
  extraPrice,
  currency,
  currencyFormatter,
  nameClassName,
  priceClassName,
}: OptionLabelProps) {
  return (
    <div className="min-w-0 flex-1 text-sm">
      <span className={nameClassName}>{name}</span>
      {extraPrice > 0 && (
        <span className={`ml-2 text-xs tabular-nums ${priceClassName}`}>
          + {currencyFormatter(extraPrice, currency)}
        </span>
      )}
    </div>
  );
}
