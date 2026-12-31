import { useState } from "react";
import { MapPin, Plus, Tag, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import {
  parseDeliveryPricing,
  parseDeliveryZones,
  type DeliveryPricing,
} from "../../digital-menu/lib/deliveryPricing";
import type { DigitalMenuSettings } from "../../menu-links/lib/publicMenuCalendar";
import { readZoneDrafts, saveDeliverySettings, type ZoneDraft } from "../lib/deliverySettings";

const OPTIONS: { id: DeliveryPricing; title: string; desc: string; Icon: typeof Truck }[] = [
  { id: "free", title: "Un solo precio", desc: "Con envío se paga lo mismo que en el local. Ej.: 250 en los dos.", Icon: Truck },
  { id: "zones", title: "Un solo precio, más el envío por zona", desc: "El envío se suma aparte, según el sector. Ej.: 250 del plato + 50 por llevarlo al Centro.", Icon: MapPin },
  { id: "menu", title: "Dos precios: local y envío", desc: "Cada plato tiene su precio en el local y otro con envío. Ej.: 250 en el local, 275 con envío.", Icon: Tag },
];

const newZone = (): ZoneDraft => ({ id: crypto.randomUUID(), name: "", fee: "" });

export interface EnvioTabProps {
  settings: DigitalMenuSettings | null;
  onSaved: (settings: DigitalMenuSettings) => void;
  /** Local dishes that are not in the delivery menu. */
  missingCount: number;
  ownDishCount: number;
  /** Puts the local dishes in the delivery menu. False when they were not saved. */
  onCopyLocalMenu: () => Promise<boolean>;
  onOpenDishes: () => void;
  onOpenAppearance: () => void;
}

export function EnvioTab({
  settings,
  onSaved,
  missingCount,
  ownDishCount,
  onCopyLocalMenu,
  onOpenDishes,
  onOpenAppearance,
}: EnvioTabProps) {
  const savedPricing = parseDeliveryPricing(settings?.delivery_pricing);
  const [pricing, setPricing] = useState<DeliveryPricing>(savedPricing);
  const [zones, setZones] = useState<ZoneDraft[]>(() => {
    const saved = parseDeliveryZones(settings?.delivery_zones);
    return saved.length > 0 ? saved.map((zone) => ({ ...zone, fee: String(zone.fee) })) : [newZone()];
  });
  const [saving, setSaving] = useState(false);

  if (!settings?.id) {
    return (
      <p className="rounded-[12px] border border-dashed border-border px-6 py-14 text-center text-sm text-muted-foreground">
        Primero guarda el enlace de tu menú en{" "}
        <button type="button" onClick={onOpenAppearance} className="cursor-pointer font-semibold text-primary hover:underline">
          Apariencia
        </button>
        .
      </p>
    );
  }

  // The first time, the delivery menu starts with the local dishes: empty, nobody could order.
  const copiesDishes = pricing === "menu" && ownDishCount === 0 && missingCount > 0;

  const updateZone = (id: string, change: Partial<ZoneDraft>) =>
    setZones((rows) => rows.map((row) => (row.id === id ? { ...row, ...change } : row)));

  const save = async () => {
    const checked = pricing === "zones" ? readZoneDrafts(zones) : null;
    if (checked && !checked.ok) {
      toast.error(checked.message);
      return;
    }
    setSaving(true);
    try {
      // Dishes first: if one of the two steps fails, customers never see an empty menu.
      if (copiesDishes && !(await onCopyLocalMenu())) return;
      onSaved(await saveDeliverySettings(settings, pricing, checked?.ok ? checked.zones : undefined));
      toast.success("Listo. Tus clientes ya lo ven así.");
    } catch (err) {
      console.error("Error saving delivery settings:", err);
      toast.error("No se pudo guardar cómo cobras el envío.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h2 className="font-['Space_Grotesk'] text-base font-bold text-foreground">¿Cómo cobras el envío?</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          En la mesa se ve siempre tu menú completo. En la mesa y al recoger se paga el precio del local.
        </p>
      </div>

      <div role="radiogroup" aria-label="Cómo cobras el envío" className="space-y-2">
        {OPTIONS.map(({ id, title, desc, Icon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={pricing === id}
            onClick={() => setPricing(id)}
            className={`flex w-full cursor-pointer items-center gap-3 rounded-[12px] border p-4 text-left transition-colors ${
              pricing === id ? "border-primary bg-primary/10" : "border-border bg-card hover:bg-muted"
            }`}
          >
            <Icon className={`size-5 shrink-0 ${pricing === id ? "text-primary" : "text-muted-foreground"}`} aria-hidden />
            <span>
              <span className="block text-sm font-bold text-foreground">{title}</span>
              <span className="block text-xs text-muted-foreground">{desc}</span>
            </span>
          </button>
        ))}
      </div>

      {pricing === "zones" && (
        <div className="space-y-2 rounded-[12px] border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Escribe tus zonas y cuánto cobras en cada una. Si es gratis, pon 0.</p>
          <ul className="space-y-2">
            {zones.map((zone, index) => (
              <li key={zone.id} className="flex items-center gap-2">
                <input
                  type="text"
                  value={zone.name}
                  maxLength={80}
                  onChange={(e) => updateZone(zone.id, { name: e.target.value })}
                  placeholder="Ej. Centro"
                  aria-label={`Nombre de la zona ${index + 1}`}
                  className="h-10 min-w-0 flex-1 rounded-[10px] border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                />
                <label className="flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-background px-3 text-xs text-muted-foreground focus-within:border-primary">
                  RD$
                  <input
                    type="text"
                    inputMode="decimal"
                    value={zone.fee}
                    onChange={(e) => updateZone(zone.id, { fee: e.target.value })}
                    placeholder="50"
                    aria-label={`Costo de envío de la zona ${index + 1}`}
                    className="w-16 bg-transparent text-sm font-bold tabular-nums text-foreground outline-none"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setZones((rows) => rows.filter((row) => row.id !== zone.id))}
                  aria-label={`Quitar la zona ${zone.name || index + 1}`}
                  className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-muted-foreground hover:bg-muted hover:text-destructive"
                >
                  <Trash2 className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setZones((rows) => [...rows, newZone()])}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-[10px] border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-muted"
          >
            <Plus className="size-4" aria-hidden />
            Agregar zona
          </button>
        </div>
      )}

      {copiesDishes && (
        <p className="rounded-[10px] border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
          Al guardar, tus {missingCount} platos se copian con el precio del local. Después cambias en Platos el
          precio con envío que quieras.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="cursor-pointer rounded-[10px] bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
        >
          {saving ? "Guardando…" : "Guardar"}
        </button>
        {savedPricing === "menu" && pricing === "menu" && (
          <button
            type="button"
            onClick={onOpenDishes}
            className="cursor-pointer rounded-[10px] border border-border px-4 py-2.5 text-sm font-semibold text-foreground hover:bg-muted"
          >
            Ir a Platos
          </button>
        )}
      </div>
    </div>
  );
}
