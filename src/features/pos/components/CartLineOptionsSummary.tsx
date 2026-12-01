import type { OptionSnapshot } from "../../menu/lib/modifiers";

function formatExtraTag(extraPrice: number): string {
  const safe = Number.isFinite(extraPrice) ? extraPrice : 0;
  return Number.isInteger(safe) ? `(+${safe})` : `(+${safe.toFixed(2)})`;
}

export interface CartLineOptionsSummaryProps {
  opciones?: readonly OptionSnapshot[] | null;
  nota?: string | null;
  className?: string;
}

/**
 * Renders chosen options underneath a POS cart or consumo line:
 * options with an extra price are highlighted in primary color with "(+75)".
 */
export function CartLineOptionsSummary({
  opciones,
  nota,
  className = "",
}: CartLineOptionsSummaryProps) {
  const items = opciones ?? [];
  const trimmedNote = nota?.trim();
  if (items.length === 0 && !trimmedNote) return null;

  return (
    <div className={`flex flex-col gap-0.5 pl-2.5 text-[11px] leading-snug ${className}`}>
      {items.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          {items.map((opt, idx) => {
            const label =
              opt.quantity > 1
                ? `${opt.quantity}x ${opt.option_name}`
                : opt.option_name;
            const hasExtra = opt.extra_price > 0;
            return (
              <span
                key={`${opt.option_id}-${idx}`}
                className={hasExtra ? "text-primary font-semibold" : "text-muted-foreground"}
              >
                {idx > 0 ? "· " : ""}
                {label}
                {hasExtra ? ` ${formatExtraTag(opt.extra_price)}` : ""}
              </span>
            );
          })}
        </div>
      )}
      {trimmedNote ? (
        <span className="text-muted-foreground italic">Nota: {trimmedNote}</span>
      ) : null}
    </div>
  );
}
