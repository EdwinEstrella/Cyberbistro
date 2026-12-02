import { useCallback, useEffect, useMemo, useState } from "react";
import {
  addDishRecipeLine,
  deleteDishRecipeLine,
  loadActiveInsumos,
  loadDishRecipes,
  updateDishRecipeLine,
  type InsumoRow,
  type RecetaRow,
} from "../../inventario/lib/recipesRepo";

export interface UseDishRecipeParams {
  tenantId: string | null | undefined;
  sucursalId: string | null | undefined;
  platoId: number | null;
  authLoading?: boolean;
  sucursalLoading?: boolean;
  sharedInsumos?: readonly InsumoRow[];
}

export function useDishRecipe({
  tenantId,
  sucursalId,
  platoId,
  authLoading = false,
  sucursalLoading = false,
  sharedInsumos,
}: UseDishRecipeParams) {
  const [recipes, setRecipes] = useState<RecetaRow[]>([]);
  const [localInsumos, setLocalInsumos] = useState<InsumoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const insumos = sharedInsumos && sharedInsumos.length > 0 ? sharedInsumos : localInsumos;

  const reload = useCallback(async () => {
    if (authLoading || sucursalLoading) return;
    if (!tenantId || platoId === null) {
      setRecipes([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const [nextRecipes, nextInsumos] = await Promise.all([
        loadDishRecipes(tenantId, platoId),
        sharedInsumos && sharedInsumos.length > 0
          ? Promise.resolve(null)
          : loadActiveInsumos(tenantId, sucursalId).catch(() => [] as InsumoRow[]),
      ]);
      setRecipes(nextRecipes);
      if (nextInsumos !== null) {
        setLocalInsumos(nextInsumos);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "No se pudo cargar la receta.");
    } finally {
      setLoading(false);
    }
  }, [tenantId, sucursalId, platoId, authLoading, sucursalLoading, sharedInsumos]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const insumosMap = useMemo(
    () => new Map(insumos.map((item) => [item.id, item])),
    [insumos]
  );

  const addLine = useCallback(
    async (input: {
      platoId: number;
      insumoId: string;
      cantidad: number;
      unidad: string;
    }): Promise<boolean> => {
      if (!tenantId) return false;
      setSaving(true);
      setError("");
      try {
        await addDishRecipeLine({
          tenantId,
          platoId: input.platoId,
          insumoId: input.insumoId,
          cantidad: input.cantidad,
          unidad: input.unidad,
        });
        await reload();
        return true;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "No se pudo agregar el ingrediente.");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [tenantId, reload]
  );

  const updateLine = useCallback(
    async (input: {
      id: string;
      platoId: number;
      insumoId: string;
      cantidad: number;
      unidad: string;
    }): Promise<boolean> => {
      if (!tenantId) return false;
      setSaving(true);
      setError("");
      try {
        await updateDishRecipeLine({
          id: input.id,
          tenantId,
          platoId: input.platoId,
          insumoId: input.insumoId,
          cantidad: input.cantidad,
          unidad: input.unidad,
        });
        await reload();
        return true;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "No se pudo actualizar la cantidad.");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [tenantId, reload]
  );

  const removeLine = useCallback(
    async (id: string): Promise<boolean> => {
      if (!tenantId) return false;
      setSaving(true);
      setError("");
      try {
        await deleteDishRecipeLine(tenantId, id);
        await reload();
        return true;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "No se pudo quitar el ingrediente.");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [tenantId, reload]
  );

  return {
    recipes,
    insumos,
    insumosMap,
    loading,
    saving,
    error,
    reload,
    addLine,
    updateLine,
    removeLine,
  };
}
