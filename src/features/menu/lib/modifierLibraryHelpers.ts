import type { InsumoRow } from "../../inventario/lib/recipesRepo";
import type { CatalogPlato } from "./dishCatalogOps";
import type {
  ModifierCatalog,
  ModifierGroupRow,
  ModifierOptionRecipeRow,
  ModifierOptionRow,
  PlatoModifierGroupRow,
} from "./modifierTypes";

export interface GroupValidationInput {
  nombre: string;
  obligatorio: boolean;
  min_select: number;
  max_select: number;
}

export interface GroupValidationErrors {
  nombre?: string;
  min_select?: string;
  max_select?: string;
  range?: string;
}

export interface GroupValidationResult {
  valid: boolean;
  errors: GroupValidationErrors;
  messages: string[];
}

export function validateGroupDraft(draft: GroupValidationInput): GroupValidationResult {
  const errors: GroupValidationErrors = {};
  const messages: string[] = [];

  if (!draft.nombre || draft.nombre.trim().length === 0) {
    errors.nombre = "El nombre del grupo es obligatorio.";
    messages.push(errors.nombre);
  }

  if (!Number.isInteger(draft.min_select) || draft.min_select < 0) {
    errors.min_select = "El mínimo debe ser un número entero mayor o igual a 0.";
    messages.push(errors.min_select);
  } else if (draft.obligatorio && draft.min_select < 1) {
    errors.min_select = "Si el grupo es obligatorio, el mínimo debe ser al menos 1.";
    messages.push(errors.min_select);
  }

  if (!Number.isInteger(draft.max_select) || draft.max_select < 1) {
    errors.max_select = "El máximo debe ser un número entero mayor o igual a 1.";
    messages.push(errors.max_select);
  }

  if (
    Number.isInteger(draft.min_select) &&
    Number.isInteger(draft.max_select) &&
    draft.min_select > draft.max_select
  ) {
    errors.range = "El mínimo no puede ser mayor que el máximo.";
    messages.push(errors.range);
  }

  return {
    valid: messages.length === 0,
    errors,
    messages,
  };
}

export function formatGroupRuleSentence(group: {
  obligatorio: boolean;
  min_select: number;
  max_select: number;
}): string {
  const min = Math.max(0, Math.floor(group.min_select));
  const max = Math.max(1, Math.floor(group.max_select));

  if (group.obligatorio) {
    const effectiveMin = Math.max(1, min);
    if (effectiveMin === max) {
      return effectiveMin === 1
        ? "El cliente o el cajero debe elegir exactamente 1 opción."
        : `El cliente o el cajero debe elegir exactamente ${effectiveMin} opciones.`;
    }
    return `El cliente o el cajero debe elegir entre ${effectiveMin} y ${max} opciones.`;
  }

  if (min === 0) {
    return max === 1
      ? "Puede elegir hasta 1 opción (opcional)."
      : `Puede elegir hasta ${max} opciones (opcional).`;
  }
  if (min === max) {
    return `Opcional: si elige, debe seleccionar ${min} ${min === 1 ? "opción" : "opciones"}.`;
  }
  return `Puede elegir entre ${min} y ${max} opciones.`;
}

export interface GroupUsageSummary {
  dishCount: number;
  dishNames: string[];
  summary: string;
}

export function getGroupUsage(
  groupId: string,
  catalog: Pick<ModifierCatalog, "platoGroups">,
  platos: readonly Pick<CatalogPlato, "id" | "nombre">[]
): GroupUsageSummary {
  const dishNameById = new Map<number, string>();
  for (const plato of platos) {
    dishNameById.set(plato.id, plato.nombre);
  }

  const seenPlatoIds = new Set<number>();
  const dishNames: string[] = [];

  for (const link of catalog.platoGroups) {
    if (link.group_id !== groupId) continue;
    if (seenPlatoIds.has(link.plato_id)) continue;
    seenPlatoIds.add(link.plato_id);
    dishNames.push(dishNameById.get(link.plato_id) ?? `Plato #${link.plato_id}`);
  }

  if (dishNames.length === 0) {
    return {
      dishCount: 0,
      dishNames: [],
      summary: "No está asignado a ningún plato todavía.",
    };
  }

  if (dishNames.length <= 3) {
    return {
      dishCount: dishNames.length,
      dishNames,
      summary: `Usado en: ${dishNames.join(", ")}.`,
    };
  }

  const remaining = dishNames.length - 3;
  return {
    dishCount: dishNames.length,
    dishNames,
    summary: `Usado en: ${dishNames.slice(0, 3).join(", ")} y ${remaining} más.`,
  };
}

export function computeOptionRecipeCost(
  recipes: readonly ModifierOptionRecipeRow[],
  insumosMap: ReadonlyMap<string, Pick<InsumoRow, "costo_promedio">>
): number | null {
  if (recipes.length === 0) return null;

  let hasMatchedInsumo = false;
  let total = 0;

  for (const line of recipes) {
    const insumo = insumosMap.get(line.insumo_id);
    if (!insumo) continue;
    hasMatchedInsumo = true;
    total += (Number(line.cantidad) || 0) * (Number(insumo.costo_promedio) || 0);
  }

  if (!hasMatchedInsumo) return null;
  return Math.round(total * 100) / 100;
}

export function formatOptionRecipeSummary(
  recipes: readonly ModifierOptionRecipeRow[],
  insumosMap: ReadonlyMap<string, Pick<InsumoRow, "nombre" | "unidad_base">>
): string {
  if (recipes.length === 0) return "";
  return recipes
    .map((line) => {
      const insumo = insumosMap.get(line.insumo_id);
      const name = insumo?.nombre || "Insumo";
      const unit = line.unidad || insumo?.unidad_base || "unid";
      return `${name} ${line.cantidad} ${unit}`;
    })
    .join(" · ");
}

export function nextSortOrder(items: readonly { sort_order: number }[]): number {
  if (items.length === 0) return 0;
  return Math.max(...items.map((item) => item.sort_order)) + 1;
}

export function computeSwapSortOrders<T extends { id: string; sort_order: number }>(
  items: readonly T[],
  id: string,
  direction: "up" | "down"
): Array<{ item: T; sortOrder: number }> | null {
  const ordered = [...items].sort((a, b) => a.sort_order - b.sort_order);
  const index = ordered.findIndex((item) => item.id === id);
  if (index === -1) return null;

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= ordered.length) return null;

  const current = ordered[index];
  const neighbor = ordered[targetIndex];

  if (current.sort_order === neighbor.sort_order) {
    return [
      { item: current, sortOrder: targetIndex },
      { item: neighbor, sortOrder: index },
    ];
  }

  return [
    { item: current, sortOrder: neighbor.sort_order },
    { item: neighbor, sortOrder: current.sort_order },
  ];
}

export function getAvailableGroupsForDish(
  platoId: number,
  catalog: Pick<ModifierCatalog, "groups" | "platoGroups">
): ModifierGroupRow[] {
  const linkedIds = new Set(
    catalog.platoGroups
      .filter((link) => link.plato_id === platoId)
      .map((link) => link.group_id)
  );

  return catalog.groups
    .filter((group) => group.activo && !linkedIds.has(group.id))
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order || a.nombre.localeCompare(b.nombre));
}

export interface LinkedDishGroupEntry {
  link: PlatoModifierGroupRow;
  group: ModifierGroupRow;
  options: ModifierOptionRow[];
}

export function getLinkedGroupEntriesForDish(
  platoId: number,
  catalog: Pick<ModifierCatalog, "groups" | "options" | "platoGroups">
): LinkedDishGroupEntry[] {
  const groupsById = new Map(catalog.groups.map((g) => [g.id, g]));
  const optionsByGroup = new Map<string, ModifierOptionRow[]>();

  for (const option of catalog.options) {
    const list = optionsByGroup.get(option.group_id) ?? [];
    list.push(option);
    optionsByGroup.set(option.group_id, list);
  }
  for (const list of optionsByGroup.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order || a.nombre.localeCompare(b.nombre));
  }

  return catalog.platoGroups
    .filter((link) => link.plato_id === platoId)
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order)
    .flatMap((link) => {
      const group = groupsById.get(link.group_id);
      if (!group) return [];
      return [
        {
          link,
          group,
          options: optionsByGroup.get(group.id) ?? [],
        },
      ];
    });
}
