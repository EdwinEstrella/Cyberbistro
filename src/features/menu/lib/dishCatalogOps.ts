import { supabase } from "../../../shared/lib/supabase";
import { shouldReadLocalFirst } from "../../../shared/lib/localFirst";
import { normalizeCategoryName, suggestCategoryColor } from "../../../shared/lib/menuCategories";
import { readLocalMenuCategories, readLocalPlatos } from "../../soporte/lib/catalogLocal";
import {
  writeCategoryDelete,
  writeCategoryUpsert,
  writePlatoDelete,
  writePlatoUpsert,
} from "./catalogWrites";

export interface CatalogPlato {
  id: number;
  nombre: string;
  precio: number;
  categoria: string;
  disponible: boolean;
  va_a_cocina: boolean;
  is_extra?: boolean;
  tenant_id?: string;
  sucursal_id?: string | null;
}

export interface MenuCategoryRow {
  id: string;
  tenant_id: string;
  nombre: string;
  color: string;
  sort_order: number;
  sucursal_id?: string | null;
}

export type DishEditorMode = "add" | "edit" | null;

export interface DishFormState {
  nombre: string;
  precio: string;
  categoria: string;
  disponible: boolean;
  va_a_cocina: boolean;
  is_extra: boolean;
}

export interface CatalogWriteAdapter {
  writePlatoUpsert: typeof writePlatoUpsert;
  writePlatoDelete: typeof writePlatoDelete;
  writeCategoryUpsert: typeof writeCategoryUpsert;
  writeCategoryDelete: typeof writeCategoryDelete;
  generateId?: () => string;
}

const defaultWrites: CatalogWriteAdapter = {
  writePlatoUpsert,
  writePlatoDelete,
  writeCategoryUpsert,
  writeCategoryDelete,
  generateId: () => crypto.randomUUID(),
};

export function createTemporaryIntegerId(existingIds: Iterable<number>): number {
  const usedIds = new Set(existingIds);
  const maxPostgresInteger = 2_147_483_647;
  let candidate = -Math.max(1, Date.now() % maxPostgresInteger);

  while (usedIds.has(candidate)) {
    candidate = candidate <= -maxPostgresInteger ? -1 : candidate - 1;
  }

  return candidate;
}

export function normalizeCartaData(
  tenantId: string,
  sucursalId: string,
  platos: CatalogPlato[],
  categories: MenuCategoryRow[]
): { platos: CatalogPlato[]; categories: MenuCategoryRow[] } {
  return {
    platos: platos
      .filter((plato) => String(plato.tenant_id ?? tenantId) === tenantId)
      .filter((plato) => (plato.sucursal_id ?? sucursalId) === sucursalId)
      .sort((a, b) => String(a.categoria ?? "").localeCompare(String(b.categoria ?? ""))),
    categories: categories
      .filter((category) => category.tenant_id === tenantId)
      .sort((a, b) => a.sort_order - b.sort_order || a.nombre.localeCompare(b.nombre)),
  };
}

export async function loadCartaData(
  tenantId: string,
  sucursalId: string
): Promise<{ platos: CatalogPlato[]; categories: MenuCategoryRow[] }> {
  const useLocalRead = await shouldReadLocalFirst(tenantId, ["platos", "menu_categories"]);
  if (useLocalRead) {
    const [platos, categories] = await Promise.all([
      readLocalPlatos(tenantId),
      readLocalMenuCategories(tenantId),
    ]);
    const localData = normalizeCartaData(
      tenantId,
      sucursalId,
      platos as unknown as CatalogPlato[],
      categories as unknown as MenuCategoryRow[]
    );
    if (localData.platos.length > 0 || (typeof navigator !== "undefined" && !navigator.onLine)) {
      return localData;
    }
  }

  const [platosRes, categoriesRes] = await Promise.all([
    supabase
      .from("platos")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("sucursal_id", sucursalId)
      .order("categoria"),
    supabase
      .from("menu_categories")
      .select("id, tenant_id, nombre, color, sort_order, sucursal_id")
      .eq("tenant_id", tenantId)
      .eq("sucursal_id", sucursalId)
      .order("sort_order")
      .order("nombre"),
  ]);

  if (platosRes.error || categoriesRes.error) {
    const [platos, categories] = await Promise.all([
      readLocalPlatos(tenantId).catch(() => []),
      readLocalMenuCategories(tenantId).catch(() => []),
    ]);
    return normalizeCartaData(
      tenantId,
      sucursalId,
      platos as unknown as CatalogPlato[],
      categories as unknown as MenuCategoryRow[]
    );
  }

  const cloudPlatos = (platosRes.data ?? []) as CatalogPlato[];
  // Desktop: the local mirror was empty (first pull still running), so these dishes exist only in
  // the cloud. Seed them into SQLite so local writes that reference them (modifier group links)
  // do not fail their foreign keys. Best effort: the screen works with the cloud rows either way.
  if (useLocalRead && cloudPlatos.length > 0 && typeof window !== "undefined") {
    void window.electronAPI?.syncCloudPlatos?.(cloudPlatos)?.catch((error: unknown) => {
      console.warn("[Catalog] Could not seed cloud dishes into the local catalog:", error);
    });
  }

  return {
    platos: cloudPlatos,
    categories: (categoriesRes.data ?? []) as MenuCategoryRow[],
  };
}

export async function ensureCategoryExistsOp(params: {
  tenantId: string;
  sucursalId: string;
  nombre: string;
  color?: string;
  existingCategories: MenuCategoryRow[];
  writes?: CatalogWriteAdapter;
}): Promise<{ category: MenuCategoryRow; created: boolean }> {
  const {
    tenantId,
    sucursalId,
    nombre,
    color = suggestCategoryColor(nombre),
    existingCategories,
    writes = defaultWrites,
  } = params;
  const normalized = normalizeCategoryName(nombre);
  const existing = existingCategories.find(
    (category) => category.nombre.toLowerCase() === normalized.toLowerCase()
  );
  if (existing) {
    return { category: existing, created: false };
  }

  const id = (writes.generateId ?? (() => crypto.randomUUID()))();
  const row: MenuCategoryRow = {
    id,
    tenant_id: tenantId,
    nombre: normalized,
    color,
    sort_order: existingCategories.length,
    sucursal_id: sucursalId,
  };
  await writes.writeCategoryUpsert(
    {
      tenantId,
      sucursalId,
      id: row.id,
      nombre: row.nombre,
      color: row.color,
      sortOrder: row.sort_order,
    },
    true
  );
  return { category: row, created: true };
}

export async function saveDishOp(params: {
  tenantId: string;
  sucursalId: string;
  mode: Exclude<DishEditorMode, null>;
  selectedId: number | null;
  selectedPlato: CatalogPlato | null;
  form: DishFormState;
  existingPlatos: CatalogPlato[];
  existingCategories: MenuCategoryRow[];
  getCategoryColor: (categoryName: string) => string;
  writes?: CatalogWriteAdapter;
}): Promise<{ plato: CatalogPlato; createdCategory: MenuCategoryRow | null }> {
  const {
    tenantId,
    sucursalId,
    mode,
    selectedId,
    selectedPlato,
    form,
    existingPlatos,
    existingCategories,
    getCategoryColor,
    writes = defaultWrites,
  } = params;

  const trimmedName = form.nombre.trim();
  if (!trimmedName) {
    throw new Error("El nombre es requerido.");
  }
  const precio = parseFloat(form.precio);
  if (Number.isNaN(precio) || precio < 0) {
    throw new Error("Precio inválido.");
  }

  const ensured = await ensureCategoryExistsOp({
    tenantId,
    sucursalId,
    nombre: form.categoria,
    color: getCategoryColor(form.categoria),
    existingCategories,
    writes,
  });

  if (mode === "add") {
    const localId = createTemporaryIntegerId(existingPlatos.map((plato) => plato.id));
    const createdPlato: CatalogPlato = {
      id: localId,
      nombre: trimmedName,
      precio,
      categoria: ensured.category.nombre,
      disponible: form.disponible,
      va_a_cocina: form.va_a_cocina,
      is_extra: Boolean(form.is_extra),
      tenant_id: tenantId,
      sucursal_id: sucursalId,
    };
    await writes.writePlatoUpsert(
      {
        tenantId,
        sucursalId,
        id: localId,
        nombre: createdPlato.nombre,
        precio: createdPlato.precio,
        categoria: createdPlato.categoria,
        disponible: createdPlato.disponible,
        va_a_cocina: createdPlato.va_a_cocina,
        is_extra: Boolean(createdPlato.is_extra),
      },
      true
    );
    return {
      plato: createdPlato,
      createdCategory: ensured.created ? ensured.category : null,
    };
  }

  if (selectedId === null) {
    throw new Error("No hay plato seleccionado.");
  }

  const sucursalIdForPlato = selectedPlato?.sucursal_id ?? sucursalId;
  const updatedPlato: CatalogPlato = {
    ...(selectedPlato ?? { id: selectedId }),
    id: selectedId,
    nombre: trimmedName,
    precio,
    categoria: ensured.category.nombre,
    disponible: form.disponible,
    va_a_cocina: form.va_a_cocina,
    is_extra: Boolean(form.is_extra),
    tenant_id: tenantId,
    sucursal_id: sucursalIdForPlato,
  };

  await writes.writePlatoUpsert(
    {
      tenantId,
      sucursalId: sucursalIdForPlato,
      id: selectedId,
      nombre: updatedPlato.nombre,
      precio: updatedPlato.precio,
      categoria: updatedPlato.categoria,
      disponible: updatedPlato.disponible,
      va_a_cocina: updatedPlato.va_a_cocina,
      is_extra: Boolean(updatedPlato.is_extra),
    },
    false
  );

  return {
    plato: updatedPlato,
    createdCategory: ensured.created ? ensured.category : null,
  };
}

export async function deleteDishOp(params: {
  tenantId: string;
  id: number;
  writes?: CatalogWriteAdapter;
}): Promise<void> {
  const { tenantId, id, writes = defaultWrites } = params;
  await writes.writePlatoDelete(tenantId, id);
}

export async function saveCategoryOp(params: {
  tenantId: string;
  sucursalId: string;
  editingCategoryId: string | null;
  categoryDraft: string;
  categoryColorDraft: string;
  existingCategories: MenuCategoryRow[];
  existingPlatos: CatalogPlato[];
  writes?: CatalogWriteAdapter;
}): Promise<{
  categories: MenuCategoryRow[];
  platos: CatalogPlato[];
}> {
  const {
    tenantId,
    sucursalId,
    editingCategoryId,
    categoryDraft,
    categoryColorDraft,
    existingCategories,
    existingPlatos,
    writes = defaultWrites,
  } = params;

  const nombre = normalizeCategoryName(categoryDraft);
  if (!nombre) {
    throw new Error("Escribe un nombre de categoría.");
  }
  const duplicated = existingCategories.some(
    (category) =>
      category.id !== editingCategoryId &&
      category.nombre.toLowerCase() === nombre.toLowerCase()
  );
  if (duplicated) {
    throw new Error("Ya existe una categoría con ese nombre.");
  }

  if (editingCategoryId) {
    const current = existingCategories.find((category) => category.id === editingCategoryId);
    const sucursalIdForCategory = current?.sucursal_id ?? sucursalId;
    const updatedCategory: MenuCategoryRow = current
      ? { ...current, nombre, color: categoryColorDraft }
      : {
          id: editingCategoryId,
          tenant_id: tenantId,
          nombre,
          color: categoryColorDraft,
          sort_order: existingCategories.length,
          sucursal_id: sucursalIdForCategory,
        };

    await writes.writeCategoryUpsert(
      {
        tenantId,
        sucursalId: sucursalIdForCategory,
        id: editingCategoryId,
        nombre,
        color: categoryColorDraft,
        sortOrder: updatedCategory.sort_order,
      },
      false
    );

    let nextPlatos = existingPlatos;
    if (current && current.nombre !== nombre) {
      await Promise.all(
        existingPlatos
          .filter((plato) => plato.categoria === current.nombre)
          .map((plato) =>
            writes.writePlatoUpsert(
              {
                tenantId,
                sucursalId: plato.sucursal_id ?? sucursalIdForCategory,
                id: plato.id,
                nombre: plato.nombre,
                precio: plato.precio,
                categoria: nombre,
                disponible: plato.disponible,
                va_a_cocina: plato.va_a_cocina,
                is_extra: Boolean(plato.is_extra),
              },
              false
            )
          )
      );
      nextPlatos = existingPlatos.map((plato) =>
        plato.categoria === current.nombre ? { ...plato, categoria: nombre } : plato
      );
    }

    return {
      categories: existingCategories.map((category) =>
        category.id === editingCategoryId ? updatedCategory : category
      ),
      platos: nextPlatos,
    };
  }

  const ensured = await ensureCategoryExistsOp({
    tenantId,
    sucursalId,
    nombre,
    color: categoryColorDraft,
    existingCategories,
    writes,
  });

  return {
    categories: ensured.created
      ? [...existingCategories, ensured.category]
      : existingCategories,
    platos: existingPlatos,
  };
}

export async function deleteCategoryOp(params: {
  tenantId: string;
  sucursalId: string;
  category: MenuCategoryRow;
  existingCategories: MenuCategoryRow[];
  existingPlatos: CatalogPlato[];
  writes?: CatalogWriteAdapter;
}): Promise<{
  categories: MenuCategoryRow[];
  platos: CatalogPlato[];
}> {
  const {
    tenantId,
    sucursalId,
    category,
    existingCategories,
    existingPlatos,
    writes = defaultWrites,
  } = params;

  const assignedPlatos = existingPlatos.filter((plato) => plato.categoria === category.nombre);
  let nextCategories = existingCategories;
  let nextPlatos = existingPlatos;

  if (assignedPlatos.length > 0) {
    if (category.nombre === "General") {
      throw new Error("No puedes eliminar General mientras tenga platos asignados.");
    }

    const ensuredGeneral = await ensureCategoryExistsOp({
      tenantId,
      sucursalId,
      nombre: "General",
      color: "#a1a1aa",
      existingCategories,
      writes,
    });
    if (ensuredGeneral.created) {
      nextCategories = [...nextCategories, ensuredGeneral.category];
    }

    await Promise.all(
      assignedPlatos.map((plato) =>
        writes.writePlatoUpsert(
          {
            tenantId,
            sucursalId: plato.sucursal_id ?? category.sucursal_id ?? sucursalId,
            id: plato.id,
            nombre: plato.nombre,
            precio: plato.precio,
            categoria: "General",
            disponible: plato.disponible,
            va_a_cocina: plato.va_a_cocina,
            is_extra: Boolean(plato.is_extra),
          },
          false
        )
      )
    );
    nextPlatos = existingPlatos.map((plato) =>
      plato.categoria === category.nombre ? { ...plato, categoria: "General" } : plato
    );
  }

  await writes.writeCategoryDelete(tenantId, category.id);
  return {
    categories: nextCategories.filter((c) => c.id !== category.id),
    platos: nextPlatos,
  };
}
