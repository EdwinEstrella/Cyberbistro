import { useState } from "react";
import { parsePriceInput } from "../lib/webDishes";

export interface DigitalPriceInputProps {
  dishName: string;
  price: number;
  /** Resolves to false when the price was not saved. */
  onSave: (price: number) => Promise<boolean>;
}

/** Price customers pay online. Saves on Enter or when leaving the field. */
export function DigitalPriceInput({ dishName, price, onSave }: DigitalPriceInputProps) {
  const [text, setText] = useState(String(price));
  const [saving, setSaving] = useState(false);
  const parsed = parsePriceInput(text);

  const commit = async () => {
    if (saving || parsed === price) return;
    if (parsed === null) {
      setText(String(price));
      return;
    }
    setSaving(true);
    const saved = await onSave(parsed);
    setSaving(false);
    if (!saved) setText(String(price));
  };

  return (
    <label
      className={`inline-flex items-center gap-1.5 rounded-lg border bg-background px-2 h-8 text-xs text-muted-foreground focus-within:border-primary ${
        parsed === null ? "border-destructive" : "border-border"
      }`}
    >
      RD$
      <input
        type="text"
        inputMode="decimal"
        value={text}
        disabled={saving}
        aria-label={`Precio de ${dishName} en el menú digital`}
        aria-invalid={parsed === null}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => void commit()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setText(String(price));
        }}
        className="w-16 bg-transparent border-0 outline-none text-[13px] font-bold text-foreground tabular-nums"
      />
    </label>
  );
}
