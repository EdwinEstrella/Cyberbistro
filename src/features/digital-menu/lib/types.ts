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
  delivery_pricing?: string;
  delivery_zones?: unknown;
}

export interface PublicMenuItem {
  id: string;
  plato_id: number;
  name: string;
  description: string | null;
  image_url: string | null;
  /** Local price: what tables and pickup pay. */
  price: number;
  /** What home delivery pays. Missing on menus read before it existed. */
  delivery_price?: number;
  /** false: only offered inside the restaurant. */
  online?: boolean;
  category: string;
  sort_order: number;
  modifier_groups?: ModifierGroup[];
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
