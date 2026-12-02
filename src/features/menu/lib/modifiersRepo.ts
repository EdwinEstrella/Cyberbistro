import { saveCatalogCommandLocally } from "../../../shared/lib/catalogUiAdapter";
import { enqueueLocalWrite, getDeviceId } from "../../../shared/lib/localFirst";
import { supabase } from "../../../shared/lib/supabase";
import type { ModifierGroup, ModifierOption } from "./modifiers";
import type {
  ModifierCatalog,
  ModifierGroupRow,
  ModifierOptionRecipeRow,
  ModifierOptionRow,
  PlatoModifierGroupRow,
} from "./modifierTypes";

function getElectronAPI(): Window["electronAPI"] | undefined {
  return typeof window !== "undefined" ? window.electronAPI : undefined;
}

function hasSqliteCatalog(): boolean {
  return Boolean(getElectronAPI()?.executeCatalogCommand);
}

function toBool(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "1") return true;
    if (normalized === "false" || normalized === "0") return false;
  }
  return fallback;
}

function toInt(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : fallback;
}

function toNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function resolveWriteOp(isNew?: boolean): "insert" | "update" | "upsert" {
  if (isNew === true) return "insert";
  if (isNew === false) return "update";
  return "upsert";
}

function generateId(): string {
  return crypto.randomUUID();
}

export function normalizeModifierGroupRow(raw: Record<string, unknown>): ModifierGroupRow {
  const minSelect = Math.max(0, toInt(raw.min_select, 0));
  const maxSelect = Math.max(Math.max(1, minSelect), toInt(raw.max_select, 1));
  return {
    id: String(raw.id),
    tenant_id: String(raw.tenant_id ?? ""),
    nombre: String(raw.nombre ?? ""),
    obligatorio: toBool(raw.obligatorio, false),
    min_select: minSelect,
    max_select: maxSelect,
    sort_order: toInt(raw.sort_order, 0),
    activo: toBool(raw.activo, true),
    created_at: raw.created_at != null ? String(raw.created_at) : null,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : null,
  };
}

export function normalizeModifierOptionRow(raw: Record<string, unknown>): ModifierOptionRow {
  return {
    id: String(raw.id),
    tenant_id: String(raw.tenant_id ?? ""),
    group_id: String(raw.group_id ?? ""),
    nombre: String(raw.nombre ?? ""),
    precio_extra: Math.max(0, toNumber(raw.precio_extra, 0)),
    max_cantidad: Math.max(1, toInt(raw.max_cantidad, 1)),
    disponible: toBool(raw.disponible, true),
    sort_order: toInt(raw.sort_order, 0),
    created_at: raw.created_at != null ? String(raw.created_at) : null,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : null,
  };
}

export function normalizePlatoModifierGroupRow(raw: Record<string, unknown>): PlatoModifierGroupRow {
  return {
    id: String(raw.id),
    tenant_id: String(raw.tenant_id ?? ""),
    plato_id: toInt(raw.plato_id, 0),
    group_id: String(raw.group_id ?? ""),
    sort_order: toInt(raw.sort_order, 0),
    created_at: raw.created_at != null ? String(raw.created_at) : null,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : null,
  };
}

export function normalizeModifierOptionRecipeRow(raw: Record<string, unknown>): ModifierOptionRecipeRow {
  const rawUnit = raw.unidad;
  return {
    id: String(raw.id),
    tenant_id: String(raw.tenant_id ?? ""),
    option_id: String(raw.option_id ?? ""),
    insumo_id: String(raw.insumo_id ?? ""),
    cantidad: toNumber(raw.cantidad, 0),
    unidad: rawUnit != null && String(rawUnit).trim() !== "" ? String(rawUnit) : null,
    created_at: raw.created_at != null ? String(raw.created_at) : null,
    updated_at: raw.updated_at != null ? String(raw.updated_at) : null,
  };
}

/**
 * Loads all modifier groups, options, dish links, and option recipes for a tenant.
 * Desktop reads from local SQLite via listCatalog; Web reads directly from Supabase.
 */
export async function loadModifierCatalog(tenantId: string): Promise<ModifierCatalog> {
  const api = getElectronAPI();
  if (api?.listCatalog) {
    const res = await api.listCatalog();
    if (res?.ok && res.data) {
      return {
        groups: (res.data.modifierGroups ?? []).map(normalizeModifierGroupRow),
        options: (res.data.modifierOptions ?? []).map(normalizeModifierOptionRow),
        platoGroups: (res.data.platoModifierGroups ?? []).map(normalizePlatoModifierGroupRow),
        optionRecipes: (res.data.modifierOptionRecipes ?? []).map(normalizeModifierOptionRecipeRow),
      };
    }
  }

  const [groupsRes, optionsRes, platoGroupsRes, recipesRes] = await Promise.all([
    supabase.from("modifier_groups").select("*").eq("tenant_id", tenantId).order("sort_order", { ascending: true }),
    supabase.from("modifier_options").select("*").eq("tenant_id", tenantId).order("sort_order", { ascending: true }),
    supabase.from("plato_modifier_groups").select("*").eq("tenant_id", tenantId).order("sort_order", { ascending: true }),
    supabase.from("modifier_option_recetas").select("*").eq("tenant_id", tenantId),
  ]);

  const firstError = groupsRes.error ?? optionsRes.error ?? platoGroupsRes.error ?? recipesRes.error;
  if (firstError) {
    throw new Error(firstError.message || "Error loading modifier catalog");
  }

  return {
    groups: (groupsRes.data ?? []).map((row) => normalizeModifierGroupRow(row as Record<string, unknown>)),
    options: (optionsRes.data ?? []).map((row) => normalizeModifierOptionRow(row as Record<string, unknown>)),
    platoGroups: (platoGroupsRes.data ?? []).map((row) => normalizePlatoModifierGroupRow(row as Record<string, unknown>)),
    optionRecipes: (recipesRes.data ?? []).map((row) => normalizeModifierOptionRecipeRow(row as Record<string, unknown>)),
  };
}

/**
 * Pure join: resolves active modifier groups linked to `platoId`, ordered by
 * the link `sort_order`, with each group's options ordered by `sort_order`.
 */
export function buildDishModifierGroups(
  platoId: number | string,
  catalog: ModifierCatalog,
): ModifierGroup[] {
  const targetPlatoId = Number(platoId);
  const matchesPlato = (linkPlatoId: number | string): boolean => {
    const numericLink = Number(linkPlatoId);
    if (Number.isFinite(targetPlatoId) && Number.isFinite(numericLink)) {
      return numericLink === targetPlatoId;
    }
    return String(linkPlatoId) === String(platoId);
  };

  const links = catalog.platoGroups
    .filter((link) => matchesPlato(link.plato_id))
    .slice()
    .sort((a, b) => a.sort_order - b.sort_order);

  if (links.length === 0) return [];

  const groupsById = new Map<string, ModifierGroupRow>();
  for (const group of catalog.groups) {
    if (group.activo) {
      groupsById.set(group.id, group);
    }
  }

  const optionsByGroup = new Map<string, ModifierOption[]>();
  for (const row of catalog.options) {
    const list = optionsByGroup.get(row.group_id) ?? [];
    list.push({
      id: row.id,
      groupId: row.group_id,
      name: row.nombre,
      extraPrice: row.precio_extra,
      maxQuantity: row.max_cantidad,
      available: row.disponible,
      sortOrder: row.sort_order,
    });
    optionsByGroup.set(row.group_id, list);
  }

  for (const list of optionsByGroup.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder);
  }

  const seenGroupIds = new Set<string>();
  const result: ModifierGroup[] = [];

  for (const link of links) {
    if (seenGroupIds.has(link.group_id)) continue;
    const group = groupsById.get(link.group_id);
    if (!group) continue;
    seenGroupIds.add(group.id);
    result.push({
      id: group.id,
      name: group.nombre,
      required: group.obligatorio,
      minSelect: group.min_select,
      maxSelect: group.max_select,
      sortOrder: link.sort_order,
      options: optionsByGroup.get(group.id) ?? [],
    });
  }

  return result;
}

export interface SaveModifierGroupInput {
  id?: string;
  tenantId: string;
  nombre: string;
  obligatorio: boolean;
  min_select: number;
  max_select: number;
  sort_order?: number;
  activo?: boolean;
}

export async function saveModifierGroup(
  input: SaveModifierGroupInput,
  isNew?: boolean,
): Promise<string> {
  const id = input.id ?? generateId();
  const sortOrder = input.sort_order ?? 0;
  const activo = input.activo ?? true;

  if (hasSqliteCatalog()) {
    await saveCatalogCommandLocally({
      type: "catalog.modifier-group.upsert",
      id,
      nombre: input.nombre,
      obligatorio: input.obligatorio,
      min_select: input.min_select,
      max_select: input.max_select,
      sort_order: sortOrder,
      activo,
    });
    return id;
  }

  await enqueueLocalWrite({
    tenantId: input.tenantId,
    tableName: "modifier_groups",
    rowId: id,
    op: resolveWriteOp(isNew),
    payload: {
      id,
      tenant_id: input.tenantId,
      nombre: input.nombre,
      obligatorio: input.obligatorio,
      min_select: input.min_select,
      max_select: input.max_select,
      sort_order: sortOrder,
      activo,
    },
    deviceId: await getDeviceId(),
  });
  return id;
}

export async function deleteModifierGroup(tenantId: string, id: string): Promise<void> {
  if (hasSqliteCatalog()) {
    await saveCatalogCommandLocally({ type: "catalog.modifier-group.delete", id });
    return;
  }

  await enqueueLocalWrite({
    tenantId,
    tableName: "modifier_groups",
    rowId: id,
    op: "delete",
    deviceId: await getDeviceId(),
  });
}

export interface SaveModifierOptionInput {
  id?: string;
  tenantId: string;
  group_id: string;
  nombre: string;
  precio_extra: number;
  max_cantidad?: number;
  disponible?: boolean;
  sort_order?: number;
}

export async function saveModifierOption(
  input: SaveModifierOptionInput,
  isNew?: boolean,
): Promise<string> {
  const id = input.id ?? generateId();
  const maxCantidad = input.max_cantidad ?? 1;
  const disponible = input.disponible ?? true;
  const sortOrder = input.sort_order ?? 0;

  if (hasSqliteCatalog()) {
    await saveCatalogCommandLocally({
      type: "catalog.modifier-option.upsert",
      id,
      group_id: input.group_id,
      nombre: input.nombre,
      precio_extra: input.precio_extra,
      max_cantidad: maxCantidad,
      disponible,
      sort_order: sortOrder,
    });
    return id;
  }

  await enqueueLocalWrite({
    tenantId: input.tenantId,
    tableName: "modifier_options",
    rowId: id,
    op: resolveWriteOp(isNew),
    payload: {
      id,
      tenant_id: input.tenantId,
      group_id: input.group_id,
      nombre: input.nombre,
      precio_extra: input.precio_extra,
      max_cantidad: maxCantidad,
      disponible,
      sort_order: sortOrder,
    },
    deviceId: await getDeviceId(),
  });
  return id;
}

export async function deleteModifierOption(tenantId: string, id: string): Promise<void> {
  if (hasSqliteCatalog()) {
    await saveCatalogCommandLocally({ type: "catalog.modifier-option.delete", id });
    return;
  }

  await enqueueLocalWrite({
    tenantId,
    tableName: "modifier_options",
    rowId: id,
    op: "delete",
    deviceId: await getDeviceId(),
  });
}

export interface LinkGroupToPlatoInput {
  id?: string;
  tenantId: string;
  plato_id: number;
  group_id: string;
  sort_order?: number;
}

export async function linkGroupToPlato(
  input: LinkGroupToPlatoInput,
  isNew?: boolean,
): Promise<string> {
  const id = input.id ?? generateId();
  const sortOrder = input.sort_order ?? 0;

  if (hasSqliteCatalog()) {
    await saveCatalogCommandLocally({
      type: "catalog.plato-modifier-group.upsert",
      id,
      plato_id: input.plato_id,
      group_id: input.group_id,
      sort_order: sortOrder,
    });
    return id;
  }

  await enqueueLocalWrite({
    tenantId: input.tenantId,
    tableName: "plato_modifier_groups",
    rowId: id,
    op: resolveWriteOp(isNew),
    payload: {
      id,
      tenant_id: input.tenantId,
      plato_id: input.plato_id,
      group_id: input.group_id,
      sort_order: sortOrder,
    },
    deviceId: await getDeviceId(),
  });
  return id;
}

export async function unlinkGroupFromPlato(tenantId: string, id: string): Promise<void> {
  if (hasSqliteCatalog()) {
    await saveCatalogCommandLocally({ type: "catalog.plato-modifier-group.delete", id });
    return;
  }

  await enqueueLocalWrite({
    tenantId,
    tableName: "plato_modifier_groups",
    rowId: id,
    op: "delete",
    deviceId: await getDeviceId(),
  });
}

export interface SaveOptionRecipeInput {
  id?: string;
  tenantId: string;
  option_id: string;
  insumo_id: string;
  cantidad: number;
  unidad?: string | null;
}

export async function saveOptionRecipe(
  input: SaveOptionRecipeInput,
  isNew?: boolean,
): Promise<string> {
  const id = input.id ?? generateId();
  const unidad = input.unidad != null && input.unidad.trim() !== "" ? input.unidad : null;

  if (hasSqliteCatalog()) {
    await saveCatalogCommandLocally({
      type: "catalog.modifier-option-receta.upsert",
      id,
      option_id: input.option_id,
      insumo_id: input.insumo_id,
      cantidad: input.cantidad,
      unidad,
    });
    return id;
  }

  await enqueueLocalWrite({
    tenantId: input.tenantId,
    tableName: "modifier_option_recetas",
    rowId: id,
    op: resolveWriteOp(isNew),
    payload: {
      id,
      tenant_id: input.tenantId,
      option_id: input.option_id,
      insumo_id: input.insumo_id,
      cantidad: input.cantidad,
      unidad,
    },
    deviceId: await getDeviceId(),
  });
  return id;
}

export async function deleteOptionRecipe(tenantId: string, id: string): Promise<void> {
  if (hasSqliteCatalog()) {
    await saveCatalogCommandLocally({ type: "catalog.modifier-option-receta.delete", id });
    return;
  }

  await enqueueLocalWrite({
    tenantId,
    tableName: "modifier_option_recetas",
    rowId: id,
    op: "delete",
    deviceId: await getDeviceId(),
  });
}
