import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { CheckCircle2, LocateFixed, Store, Truck } from "lucide-react";
import { DELIVERY_REFERENCE_MAX, isValidCoordinatePair, type DeliveryDraft, type DeliveryMode } from "../../lib/deliveryOrder";
import type { DeliveryZone } from "../../lib/deliveryPricing";
import { locateCustomer } from "../../lib/locateCustomer";

const DeliveryMapPicker = lazy(() => import("./DeliveryMapPicker"));

export interface DeliveryPickerProps {
  value: DeliveryDraft;
  onChange: (next: DeliveryDraft) => void;
  /** Areas with their fee; empty when delivery is not charged by area. */
  zones?: readonly DeliveryZone[];
  formatFee?: (fee: number) => string;
}

const MODES: { id: DeliveryMode; label: string; Icon: typeof Store }[] = [
  { id: "pickup", label: "Recoger en el local", Icon: Store },
  { id: "delivery", label: "Entrega a domicilio", Icon: Truck },
];

/**
 * Pickup / home-delivery choice for public takeout orders. Mobile first: every control is at least 44px tall and
 * the map is a fixed-height block that fills the drawer width.
 */
export function DeliveryPicker({ value, onChange, zones = [], formatFee = String }: DeliveryPickerProps) {
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const isDelivery = value.mode === "delivery";
  const hasPin = isValidCoordinatePair(value.lat, value.lng);

  async function handleUseMyLocation() {
    setLocating(true);
    setLocationError(null);
    const result = await locateCustomer(value);
    if (!mountedRef.current) return;
    setLocating(false);
    if (result.error) setLocationError(result.error);
    else onChange(result.draft);
  }

  return (
    <div className="space-y-3" data-testid="delivery-picker">
      <div role="radiogroup" aria-label="Cómo quieres recibir tu pedido" className="grid grid-cols-2 gap-2">
        {MODES.map(({ id, label, Icon }) => {
          const selected = value.mode === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => onChange({ ...value, mode: id })}
              className={`flex min-h-11 flex-col items-center justify-center gap-1 rounded-full border px-2 py-2.5 text-center text-[11px] font-semibold leading-tight transition cursor-pointer active:scale-95 ${
                selected
                  ? "border-[#ff906d] bg-[#2b160d] text-[#ff906d] font-bold"
                  : "border-[#262626] bg-[#1a1a1a] text-[#adaaaa] hover:text-[#fafafa]"
              }`}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </button>
          );
        })}
      </div>

      {isDelivery && (
        <div className="space-y-3 rounded-[20px] border border-[#262626] bg-[#131313] p-3">
          {zones.length > 0 && (
            <select
              value={zones.some((zone) => zone.id === value.zoneId) ? (value.zoneId ?? "") : ""}
              onChange={(event) => onChange({ ...value, zoneId: event.target.value || null })}
              aria-label="Zona de envío"
              className="min-h-11 w-full cursor-pointer rounded-full border border-[#5b2a17] bg-[#1a1a1a] px-3.5 text-base text-[#fafafa] outline-none focus:border-[#ff906d]"
            >
              <option value="">Elige tu zona *</option>
              {zones.map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.name} · {zone.fee > 0 ? formatFee(zone.fee) : "Gratis"}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => void handleUseMyLocation()}
            disabled={locating}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full border border-[#5b2a17] bg-[#2b160d] px-3 py-2.5 text-xs font-bold text-[#ff906d] transition cursor-pointer active:scale-95 disabled:opacity-60"
          >
            <LocateFixed className={`size-4 ${locating ? "animate-pulse" : ""}`} aria-hidden="true" />
            {locating ? "Buscando tu ubicación…" : "Usar mi ubicación actual"}
          </button>

          {locationError && (
            <p role="alert" className="rounded-full border border-red-500/20 bg-red-500/10 p-2.5 text-xs text-red-300">
              {locationError}
            </p>
          )}

          <p className="text-[11px] leading-snug text-[#adaaaa]">
            O toca el mapa para marcar dónde te entregamos. Puedes arrastrar el pin para ajustarlo.
          </p>

          <Suspense
            fallback={<div className="h-56 w-full animate-pulse rounded-[16px] border border-[#262626] bg-[#1a1a1a]" />}
          >
            <DeliveryMapPicker
              lat={value.lat}
              lng={value.lng}
              onPick={(lat, lng) => {
                setLocationError(null);
                onChange({ ...value, lat, lng });
              }}
            />
          </Suspense>

          {hasPin && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[#59ee50]">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              Ubicación marcada
            </p>
          )}

          <textarea
            value={value.reference}
            onChange={(event) => onChange({ ...value, reference: event.target.value })}
            maxLength={DELIVERY_REFERENCE_MAX}
            rows={2}
            placeholder="Punto de referencia (ej. casa azul frente al colmado)"
            aria-label="Punto de referencia de la entrega"
            className="w-full resize-none rounded-[16px] border border-[#262626] bg-[#1a1a1a] px-3.5 py-2.5 text-base text-[#fafafa] placeholder:text-[#adaaaa] outline-none transition focus:border-[#ff906d]/50"
          />
        </div>
      )}
    </div>
  );
}
