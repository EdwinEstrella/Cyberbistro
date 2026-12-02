export interface ModifierGroupRow {
  id: string;
  tenant_id: string;
  nombre: string;
  obligatorio: boolean;
  min_select: number;
  max_select: number;
  sort_order: number;
  activo: boolean;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ModifierOptionRow {
  id: string;
  tenant_id: string;
  group_id: string;
  nombre: string;
  precio_extra: number;
  max_cantidad: number;
  disponible: boolean;
  sort_order: number;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface PlatoModifierGroupRow {
  id: string;
  tenant_id: string;
  plato_id: number;
  group_id: string;
  sort_order: number;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ModifierOptionRecipeRow {
  id: string;
  tenant_id: string;
  option_id: string;
  insumo_id: string;
  cantidad: number;
  unidad: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ModifierCatalog {
  groups: ModifierGroupRow[];
  options: ModifierOptionRow[];
  platoGroups: PlatoModifierGroupRow[];
  optionRecipes: ModifierOptionRecipeRow[];
}
