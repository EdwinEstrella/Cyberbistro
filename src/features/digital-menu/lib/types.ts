import type { ModifierGroup, OptionSnapshot } from "../../menu/lib/modifiers";
import type { PublicContact } from "../../menu-links/lib/publicMenuCalendar";

export interface PublicMenuSettings {
  tenant_id: string;
  public_slug: string;
  title: string;
  description: string | null;
  logo_url: string | null;
  banner_url: string | null;
  business_name: string;
  phone: string | null;
  address: string | null;
  currency: string;
}

export interface PublicMenuItem {
  id: string;
  plato_id: number;
  name: string;
  description: string | null;
  image_url: string | null;
  price: number;
  category: string;
  sort_order: number;
  modifier_groups?: ModifierGroup[];
  /** Extra per-unit amount charged only on home-delivery orders. */
  deliverySurcharge?: number;
}

export type CartLine = PublicMenuItem & {
  lineId: string;
  quantity: number;
  notes?: string;
  opciones?: OptionSnapshot[];
};

export interface PublicMenuPayload {
  settings: PublicMenuSettings | null;
  items: PublicMenuItem[];
  cantidad_mesas: number;
  contact: PublicContact;
}
