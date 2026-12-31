import { Store, Truck } from "lucide-react";
import type { DeliveryMode } from "../../lib/deliveryOrder";
import { publicMenuTheme } from "./publicMenuTheme";

export interface OrderChannelChooserProps {
  title: string;
  logoUrl?: string | null;
  /** The table of the scanned QR does not exist. */
  invalidMesa: boolean;
  onChoose: (mode: DeliveryMode) => void;
}

const CHANNELS: { mode: DeliveryMode; label: string; hint: string; Icon: typeof Store }[] = [
  { mode: "delivery", label: "Envío", hint: "Te lo llevamos", Icon: Truck },
  { mode: "pickup", label: "Paso a recoger", hint: "Lo buscas en el local", Icon: Store },
];

/** First screen of the general link: the prices shown next depend on this answer. */
export function OrderChannelChooser({ title, logoUrl, invalidMesa, onChoose }: OrderChannelChooserProps) {
  return (
    <div className={publicMenuTheme.canvas} style={publicMenuTheme.rootStyle}>
      <main
        className={`${publicMenuTheme.deviceColumn} items-center justify-center gap-6 p-6 text-center`}
        style={publicMenuTheme.rootStyle}
      >
        {logoUrl && <img src={logoUrl} alt="" className="size-20 rounded-[20px] object-contain" />}
        <div>
          <h1 className={`text-2xl font-extrabold text-[#fafafa] ${publicMenuTheme.headingFontClass}`}>{title}</h1>
          <p className="mt-1 text-sm text-[#adaaaa]">¿Cómo quieres tu pedido?</p>
        </div>
        {invalidMesa && (
          <p role="status" className="rounded-2xl border border-amber-500/20 bg-amber-500/10 p-3.5 text-xs text-amber-300">
            El QR de esta mesa no es válido. Pide otro al personal, o sigue con envío o para recoger.
          </p>
        )}
        <div className="flex w-full max-w-sm flex-col gap-3">
          {CHANNELS.map(({ mode, label, hint, Icon }) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChoose(mode)}
              className="flex min-h-20 w-full cursor-pointer items-center gap-4 rounded-[20px] border border-[#5b2a17] bg-[#2b160d] px-5 text-left transition hover:border-[#ff906d] active:scale-98"
            >
              <Icon className="size-7 shrink-0 text-[#ff906d]" aria-hidden="true" />
              <span>
                <span className="block text-lg font-bold text-[#fafafa]">{label}</span>
                <span className="block text-sm text-[#adaaaa]">{hint}</span>
              </span>
            </button>
          ))}
        </div>
      </main>
    </div>
  );
}
