import {
  enqueueLocalWrite,
  getDeviceId,
  readLocalMirror,
  shouldReadLocalFirst,
} from "../../../shared/lib/localFirst";
import { supabase } from "../../../shared/lib/supabase";

export const RECIPE_UNITS = ["ml", "g", "unidad", "oz", "libra", "litro", "galón"] as const;

export interface InsumoRow {
  id: string;
  tenant_id: string;
  sucursal_id: string | null;
  nombre: string;
  categoria: string;
  unidad_base: string;
  stock_actual: number;
  stock_minimo: number;
  costo_promedio: number;
  activo: boolean;
  contenido_por_unidad_compra: number | null;
  costo_unidad_compra: number | null;
  unidad_compra: string | null;
  mostrar_en_fracciones: boolean;
}

export interface RecetaRow {
  id: string;
  tenant_id: string;
  plato_id: number;
  insumo_id: string;
  cantidad: number;
  unidad: string;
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

function toNumber(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function toNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

export function normalizeInsumoRow(raw: Record<string, unknown>): InsumoRow {
  return {
    id: String(raw.id ?? ""),
    tenant_id: String(raw.tenant_id ?? ""),
    sucursal_id: raw.sucursal_id != null ? String(raw.sucursal_id) : null,
    nombre: String(raw.nombre ?? raw.name ?? ""),
    categoria: String(raw.categoria ?? ""),
    unidad_base: String(raw.unidad_base ?? raw.unit ?? "unidad"),
    stock_actual: toNumber(raw.stock_actual, 0),
    stock_minimo: toNumber(raw.stock_minimo, 0),
    costo_promedio: toNumber(raw.costo_promedio, 0),
    activo: toBool(raw.activo, true),
    contenido_por_unidad_compra: toNullableNumber(raw.contenido_por_unidad_compra),
    costo_unidad_compra: toNullableNumber(raw.costo_unidad_compra),
    unidad_compra: raw.unidad_compra != null ? String(raw.unidad_compra) : null,
    mostrar_en_fracciones: toBool(raw.mostrar_en_fracciones, false),
  };
}

export function normalizeRecetaRow(raw: Record<string, unknown>): RecetaRow {
  const insumoId = raw.insumo_id ?? raw.inventory_product_id ?? "";
  const cantidad = raw.cantidad ?? raw.quantity ?? 0;
  return {
    id: String(raw.id ?? ""),
    tenant_id: String(raw.tenant_id ?? ""),
    plato_id: Math.trunc(toNumber(raw.plato_id, 0)),
    insumo_id: String(insumoId),
    cantidad: toNumber(cantidad, 0),
    unidad: raw.unidad != null && String(raw.unidad).trim() !== "" ? String(raw.unidad) : "unidad",
  };
}

/**
 * Loads active inventory products (`productos_inventario`) for a tenant and branch,
 * preferring the local mirror when local-first reads are active.
 */
export async function loadActiveInsumos(
  tenantId: string,
  sucursalId?: string | null
): Promise<InsumoRow[]> {
  const useLocalInsumos = await shouldReadLocalFirst(tenantId, ["productos_inventario"]);

  if (useLocalInsumos) {
    const rows = await readLocalMirror<Record<string, unknown>>(tenantId, "productos_inventario");
    return rows
      .map(normalizeInsumoRow)
      .filter((row) => row.activo && (!sucursalId || row.sucursal_id === sucursalId))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }

  let query = supabase
    .from("productos_inventario")
    .select("*")
    .eq("tenant_id", tenantId)
    .eq("activo", true)
    .order("nombre", { ascending: true });

  if (sucursalId) {
    query = query.eq("sucursal_id", sucursalId);
  }

  const { data, error } = await query;
  if (error) {
    throw new Error(error.message || "Error al cargar insumos");
  }

  return (data ?? []).map((row) => normalizeInsumoRow(row as Record<string, unknown>));
}

/**
 * Loads dish recipes (`recetas`) for a tenant, optionally filtered to a single dish.
 */
export async function loadDishRecipes(
  tenantId: string,
  platoId?: number
): Promise<RecetaRow[]> {
  const useLocalRecetas = await shouldReadLocalFirst(tenantId, ["recetas"]);

  const rawRows = useLocalRecetas
    ? await readLocalMirror<Record<string, unknown>>(tenantId, "recetas")
    : await supabase
        .from("recetas")
        .select("*")
        .eq("tenant_id", tenantId)
        .then((res) => {
          if (res.error) throw new Error(res.error.message || "Error al cargar recetas");
          return (res.data ?? []) as Record<string, unknown>[];
        });

  const normalized = rawRows.map(normalizeRecetaRow);
  return platoId !== undefined
    ? normalized.filter((row) => row.plato_id === platoId)
    : normalized;
}

export interface AddDishRecipeLineInput {
  tenantId: string;
  platoId: number;
  insumoId: string;
  cantidad: number;
  unidad: string;
}

/**
 * Adds a recipe line to `recetas` through `enqueueLocalWrite`.
 */
export async function addDishRecipeLine(input: AddDishRecipeLineInput): Promise<string> {
  if (!input.insumoId) {
    throw new Error("Selecciona un ingrediente");
  }
  if (!Number.isFinite(input.cantidad) || input.cantidad <= 0) {
    throw new Error("La cantidad debe ser mayor a cero");
  }

  const id = crypto.randomUUID();
  await enqueueLocalWrite({
    tenantId: input.tenantId,
    tableName: "recetas",
    rowId: id,
    op: "insert",
    payload: {
      id,
      tenant_id: input.tenantId,
      plato_id: Number(input.platoId),
      insumo_id: input.insumoId,
      cantidad: input.cantidad,
      unidad: input.unidad,
    },
    deviceId: await getDeviceId(),
  });
  return id;
}

export interface UpdateDishRecipeLineInput extends AddDishRecipeLineInput {
  id: string;
}

/**
 * Updates an existing `recetas` line through `enqueueLocalWrite`.
 */
export async function updateDishRecipeLine(input: UpdateDishRecipeLineInput): Promise<void> {
  if (!input.insumoId) {
    throw new Error("Selecciona un ingrediente");
  }
  if (!Number.isFinite(input.cantidad) || input.cantidad <= 0) {
    throw new Error("La cantidad debe ser mayor a cero");
  }

  await enqueueLocalWrite({
    tenantId: input.tenantId,
    tableName: "recetas",
    rowId: input.id,
    op: "update",
    payload: {
      id: input.id,
      tenant_id: input.tenantId,
      plato_id: Number(input.platoId),
      insumo_id: input.insumoId,
      cantidad: input.cantidad,
      unidad: input.unidad,
    },
    deviceId: await getDeviceId(),
  });
}

/**
 * Deletes a `recetas` line through `enqueueLocalWrite`.
 */
export async function deleteDishRecipeLine(tenantId: string, id: string): Promise<void> {
  await enqueueLocalWrite({
    tenantId,
    tableName: "recetas",
    rowId: id,
    op: "delete",
    payload: { id },
    deviceId: await getDeviceId(),
  });
}
