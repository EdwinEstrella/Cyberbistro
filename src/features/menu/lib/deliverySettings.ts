import { supabase } from "../../../shared/lib/supabase";
import type { DeliveryPricing, DeliveryZone } from "../../digital-menu/lib/deliveryPricing";
import type { DigitalMenuSettings } from "../../menu-links/lib/publicMenuCalendar";
import { parsePriceInput } from "./webDishes";

/** One row of the zones form: the fee stays as typed until it is saved. */
export interface ZoneDraft {
  id: string;
  name: string;
  fee: string;
}

export type ZonesResult = { ok: true; zones: DeliveryZone[] } | { ok: false; message: string };

/** Checks the zones form. Empty rows are ignored. */
export function readZoneDrafts(drafts: readonly ZoneDraft[]): ZonesResult {
  const zones: DeliveryZone[] = [];
  const names = new Set<string>();
  for (const draft of drafts) {
    const name = draft.name.trim();
    if (!name && !draft.fee.trim()) continue;
    if (!name) return { ok: false, message: "Escribe el nombre de cada zona." };
    if (name.length > 80) return { ok: false, message: `El nombre "${name.slice(0, 20)}…" es muy largo.` };
    const fee = parsePriceInput(draft.fee);
    if (fee === null || fee > 100_000) return { ok: false, message: `Escribe cuánto cobras en ${name}. Si es gratis, pon 0.` };
    if (names.has(name.toLowerCase())) return { ok: false, message: `La zona ${name} está repetida.` };
    names.add(name.toLowerCase());
    zones.push({ id: draft.id, name, fee });
  }
  if (zones.length === 0) return { ok: false, message: "Agrega al menos una zona." };
  if (zones.length > 100) return { ok: false, message: "Puedes tener hasta 100 zonas." };
  return { ok: true, zones };
}

/** Saves how delivery is charged. Throws when the server did not confirm it. */
export async function saveDeliverySettings(
  settings: DigitalMenuSettings,
  pricing: DeliveryPricing,
  zones?: DeliveryZone[]
): Promise<DigitalMenuSettings> {
  const { data, error } = await supabase
    .from("digital_menu_settings")
    .update({
      delivery_pricing: pricing,
      ...(zones ? { delivery_zones: zones } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", settings.id)
    .eq("tenant_id", settings.tenant_id)
    .select("*")
    .single();
  if (error) throw error;
  return data as DigitalMenuSettings;
}
