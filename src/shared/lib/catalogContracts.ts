export type CatalogCommand =
  | { type: "catalog.branch.upsert"; id: string; name: string }
  | { type: "catalog.customer.upsert"; id: string; name: string }
  | { type: "catalog.supplier.upsert"; id: string; name: string }
  | {
      type: "catalog.category.upsert";
      id: string;
      nombre: string;
      color: string;
      sortOrder: number;
      sucursalId: string;
    }
  | { type: "catalog.category.delete"; id: string }
  | {
      type: "catalog.product.upsert";
      id: string;
      tenantId?: string;
      sucursalId: string;
      nombre: string;
      precio: number;
      categoria: string;
      disponible: boolean;
      va_a_cocina: boolean;
      is_extra?: boolean;
      isExtra?: boolean;
    }
  | { type: "catalog.product.delete"; id: string }
  | { type: "catalog.inventory-product.upsert"; id: string; name: string; unit: string }
  | { type: "catalog.recipe.upsert"; id: string; platoId: string; inventoryProductId: string; quantity: number }
  | {
      type: "catalog.modifier-group.upsert";
      id: string;
      nombre: string;
      obligatorio: boolean;
      min_select: number;
      max_select: number;
      sort_order: number;
      activo: boolean;
    }
  | { type: "catalog.modifier-group.delete"; id: string }
  | {
      type: "catalog.modifier-option.upsert";
      id: string;
      group_id: string;
      nombre: string;
      precio_extra: number;
      max_cantidad: number;
      disponible: boolean;
      sort_order: number;
    }
  | { type: "catalog.modifier-option.delete"; id: string }
  | {
      type: "catalog.plato-modifier-group.upsert";
      id: string;
      plato_id: number | string;
      group_id: string;
      sort_order: number;
    }
  | { type: "catalog.plato-modifier-group.delete"; id: string }
  | {
      type: "catalog.modifier-option-receta.upsert";
      id: string;
      option_id: string;
      insumo_id: string;
      cantidad: number;
      unidad?: string | null;
    }
  | { type: "catalog.modifier-option-receta.delete"; id: string };

export type CatalogRepositoryResult = {
  commitId: string;
  localStatus: "committed";
  syncStatus: "pending";
};
