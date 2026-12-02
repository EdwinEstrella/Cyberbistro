import {
  computeSwapSortOrders,
  nextSortOrder,
  validateGroupDraft,
} from "./modifierLibraryHelpers";
import {
  deleteModifierGroup,
  deleteModifierOption,
  deleteOptionRecipe,
  linkGroupToPlato,
  saveModifierGroup,
  saveModifierOption,
  saveOptionRecipe,
  unlinkGroupFromPlato,
} from "./modifiersRepo";
import type {
  ModifierCatalog,
  ModifierOptionRecipeRow,
  ModifierOptionRow,
} from "./modifierTypes";

export interface ModifierRepoAdapter {
  saveModifierGroup: typeof saveModifierGroup;
  deleteModifierGroup: typeof deleteModifierGroup;
  saveModifierOption: typeof saveModifierOption;
  deleteModifierOption: typeof deleteModifierOption;
  linkGroupToPlato: typeof linkGroupToPlato;
  unlinkGroupFromPlato: typeof unlinkGroupFromPlato;
  saveOptionRecipe: typeof saveOptionRecipe;
  deleteOptionRecipe: typeof deleteOptionRecipe;
}

const defaultRepo: ModifierRepoAdapter = {
  saveModifierGroup,
  deleteModifierGroup,
  saveModifierOption,
  deleteModifierOption,
  linkGroupToPlato,
  unlinkGroupFromPlato,
  saveOptionRecipe,
  deleteOptionRecipe,
};

export interface GroupDraftValues {
  nombre: string;
  obligatorio: boolean;
  min_select: number;
  max_select: number;
  activo: boolean;
}

export async function createGroupOp(
  params: {
    tenantId: string;
    catalog: ModifierCatalog;
    nombre?: string;
    linkToPlatoId?: number;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<string> {
  const { tenantId, catalog, nombre = "Nuevo grupo", linkToPlatoId } = params;
  const newId = await repo.saveModifierGroup(
    {
      tenantId,
      nombre,
      obligatorio: false,
      min_select: 0,
      max_select: 1,
      sort_order: nextSortOrder(catalog.groups),
      activo: true,
    },
    true
  );

  if (linkToPlatoId !== undefined) {
    const dishLinks = catalog.platoGroups.filter((l) => l.plato_id === linkToPlatoId);
    await repo.linkGroupToPlato(
      {
        tenantId,
        plato_id: linkToPlatoId,
        group_id: newId,
        sort_order: nextSortOrder(dishLinks),
      },
      true
    );
  }

  return newId;
}

export async function updateGroupOp(
  params: {
    tenantId: string;
    groupId: string;
    catalog: ModifierCatalog;
    values: GroupDraftValues;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<void> {
  const { tenantId, groupId, catalog, values } = params;
  const existing = catalog.groups.find((g) => g.id === groupId);
  if (!existing) {
    throw new Error("Grupo no encontrado.");
  }

  const validation = validateGroupDraft(values);
  if (!validation.valid) {
    throw new Error(validation.messages[0] ?? "Datos del grupo inválidos.");
  }

  await repo.saveModifierGroup(
    {
      id: existing.id,
      tenantId,
      nombre: values.nombre.trim(),
      obligatorio: values.obligatorio,
      min_select: values.min_select,
      max_select: values.max_select,
      sort_order: existing.sort_order,
      activo: values.activo,
    },
    false
  );
}

export async function deleteGroupOp(
  params: { tenantId: string; groupId: string },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<void> {
  await repo.deleteModifierGroup(params.tenantId, params.groupId);
}

export async function addOptionOp(
  params: {
    tenantId: string;
    groupId: string;
    catalog: ModifierCatalog;
    nombre?: string;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<string> {
  const groupOptions = params.catalog.options.filter((o) => o.group_id === params.groupId);
  return repo.saveModifierOption(
    {
      tenantId: params.tenantId,
      group_id: params.groupId,
      nombre: params.nombre ?? "Nueva opción",
      precio_extra: 0,
      max_cantidad: 1,
      disponible: true,
      sort_order: nextSortOrder(groupOptions),
    },
    true
  );
}

export async function updateOptionOp(
  params: {
    tenantId: string;
    optionId: string;
    catalog: ModifierCatalog;
    patch: Partial<
      Pick<ModifierOptionRow, "nombre" | "precio_extra" | "max_cantidad" | "disponible">
    >;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<void> {
  const existing = params.catalog.options.find((o) => o.id === params.optionId);
  if (!existing) {
    throw new Error("Opción no encontrada.");
  }

  const nextNombre = (params.patch.nombre ?? existing.nombre).trim();
  const nextPrecio = params.patch.precio_extra ?? existing.precio_extra;
  if (!nextNombre) {
    throw new Error("El nombre de la opción no puede estar vacío.");
  }
  if (!Number.isFinite(nextPrecio) || nextPrecio < 0) {
    throw new Error("El precio extra debe ser mayor o igual a 0.");
  }

  await repo.saveModifierOption(
    {
      id: existing.id,
      tenantId: params.tenantId,
      group_id: existing.group_id,
      nombre: nextNombre,
      precio_extra: nextPrecio,
      max_cantidad: params.patch.max_cantidad ?? existing.max_cantidad,
      disponible: params.patch.disponible ?? existing.disponible,
      sort_order: existing.sort_order,
    },
    false
  );
}

export async function reorderOptionOp(
  params: {
    tenantId: string;
    groupId: string;
    optionId: string;
    direction: "up" | "down";
    catalog: ModifierCatalog;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<boolean> {
  const groupOptions = params.catalog.options.filter((o) => o.group_id === params.groupId);
  const swaps = computeSwapSortOrders(groupOptions, params.optionId, params.direction);
  if (!swaps) return false;

  await Promise.all(
    swaps.map(({ item, sortOrder }) =>
      repo.saveModifierOption(
        {
          id: item.id,
          tenantId: params.tenantId,
          group_id: item.group_id,
          nombre: item.nombre,
          precio_extra: item.precio_extra,
          max_cantidad: item.max_cantidad,
          disponible: item.disponible,
          sort_order: sortOrder,
        },
        false
      )
    )
  );
  return true;
}

export async function deleteOptionOp(
  params: { tenantId: string; optionId: string },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<void> {
  await repo.deleteModifierOption(params.tenantId, params.optionId);
}

export async function addOptionRecipeLineOp(
  params: {
    tenantId: string;
    optionId: string;
    insumoId: string;
    cantidad: number;
    unidad: string | null;
    catalog: ModifierCatalog;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<string> {
  if (!params.insumoId || !Number.isFinite(params.cantidad) || params.cantidad <= 0) {
    throw new Error("Selecciona un insumo y una cantidad mayor a 0.");
  }
  const existing: ModifierOptionRecipeRow | undefined = params.catalog.optionRecipes.find(
    (r) => r.option_id === params.optionId && r.insumo_id === params.insumoId
  );

  return repo.saveOptionRecipe(
    {
      id: existing?.id,
      tenantId: params.tenantId,
      option_id: params.optionId,
      insumo_id: params.insumoId,
      cantidad: params.cantidad,
      unidad: params.unidad,
    },
    !existing
  );
}

export async function updateOptionRecipeLineOp(
  params: {
    tenantId: string;
    recipeId: string;
    cantidad: number;
    unidad?: string | null;
    catalog: ModifierCatalog;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<void> {
  const existing = params.catalog.optionRecipes.find((r) => r.id === params.recipeId);
  if (!existing) {
    throw new Error("Línea de receta no encontrada.");
  }
  if (!Number.isFinite(params.cantidad) || params.cantidad <= 0) {
    throw new Error("La cantidad debe ser mayor a 0.");
  }

  await repo.saveOptionRecipe(
    {
      id: existing.id,
      tenantId: params.tenantId,
      option_id: existing.option_id,
      insumo_id: existing.insumo_id,
      cantidad: params.cantidad,
      unidad: params.unidad !== undefined ? params.unidad : existing.unidad,
    },
    false
  );
}

export async function deleteOptionRecipeLineOp(
  params: { tenantId: string; recipeId: string },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<void> {
  await repo.deleteOptionRecipe(params.tenantId, params.recipeId);
}

export async function linkGroupToDishOp(
  params: {
    tenantId: string;
    platoId: number;
    groupId: string;
    catalog: ModifierCatalog;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<string | null> {
  const existing = params.catalog.platoGroups.find(
    (l) => l.plato_id === params.platoId && l.group_id === params.groupId
  );
  if (existing) return existing.id;

  const dishLinks = params.catalog.platoGroups.filter((l) => l.plato_id === params.platoId);
  return repo.linkGroupToPlato(
    {
      tenantId: params.tenantId,
      plato_id: params.platoId,
      group_id: params.groupId,
      sort_order: nextSortOrder(dishLinks),
    },
    true
  );
}

export async function unlinkGroupFromDishOp(
  params: { tenantId: string; linkId: string },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<void> {
  await repo.unlinkGroupFromPlato(params.tenantId, params.linkId);
}

export async function reorderDishGroupOp(
  params: {
    tenantId: string;
    platoId: number;
    linkId: string;
    direction: "up" | "down";
    catalog: ModifierCatalog;
  },
  repo: ModifierRepoAdapter = defaultRepo
): Promise<boolean> {
  const dishLinks = params.catalog.platoGroups.filter((l) => l.plato_id === params.platoId);
  const swaps = computeSwapSortOrders(dishLinks, params.linkId, params.direction);
  if (!swaps) return false;

  await Promise.all(
    swaps.map(({ item, sortOrder }) =>
      repo.linkGroupToPlato(
        {
          id: item.id,
          tenantId: params.tenantId,
          plato_id: item.plato_id,
          group_id: item.group_id,
          sort_order: sortOrder,
        },
        false
      )
    )
  );
  return true;
}
