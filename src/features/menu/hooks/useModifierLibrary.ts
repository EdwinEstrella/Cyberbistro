import { useCallback, useEffect, useMemo, useState } from "react";
import { loadActiveInsumos, type InsumoRow } from "../../inventario/lib/recipesRepo";
import {
  addOptionOp,
  addOptionRecipeLineOp,
  createGroupOp,
  deleteGroupOp,
  deleteOptionOp,
  deleteOptionRecipeLineOp,
  linkGroupToDishOp,
  reorderDishGroupOp,
  reorderOptionOp,
  unlinkGroupFromDishOp,
  updateGroupOp,
  updateOptionOp,
  updateOptionRecipeLineOp,
  type GroupDraftValues,
} from "../lib/modifierLibraryOps";
import { loadModifierCatalog } from "../lib/modifiersRepo";
import type {
  ModifierCatalog,
  ModifierGroupRow,
  ModifierOptionRecipeRow,
  ModifierOptionRow,
} from "../lib/modifierTypes";

export type { GroupDraftValues };

export const EMPTY_MODIFIER_CATALOG: ModifierCatalog = {
  groups: [],
  options: [],
  platoGroups: [],
  optionRecipes: [],
};

export interface UseModifierLibraryParams {
  tenantId: string | null | undefined;
  sucursalId: string | null | undefined;
  enabled: boolean;
  authLoading?: boolean;
  sucursalLoading?: boolean;
}

export function useModifierLibrary({
  tenantId,
  sucursalId,
  enabled,
  authLoading = false,
  sucursalLoading = false,
}: UseModifierLibraryParams) {
  const [catalog, setCatalog] = useState<ModifierCatalog>(EMPTY_MODIFIER_CATALOG);
  const [insumos, setInsumos] = useState<InsumoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (authLoading || sucursalLoading) return;
    if (!tenantId || !enabled) {
      setCatalog(EMPTY_MODIFIER_CATALOG);
      setInsumos([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    try {
      const [nextCatalog, nextInsumos] = await Promise.all([
        loadModifierCatalog(tenantId),
        loadActiveInsumos(tenantId, sucursalId).catch(() => [] as InsumoRow[]),
      ]);
      setCatalog(nextCatalog);
      setInsumos(nextInsumos);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "No se pudieron cargar las opciones.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [tenantId, sucursalId, enabled, authLoading, sucursalLoading]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const sortedGroups = useMemo(
    () =>
      catalog.groups
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order || a.nombre.localeCompare(b.nombre)),
    [catalog.groups]
  );

  useEffect(() => {
    if (sortedGroups.length === 0) {
      if (selectedGroupId !== null) setSelectedGroupId(null);
      return;
    }
    if (!selectedGroupId || !sortedGroups.some((g) => g.id === selectedGroupId)) {
      setSelectedGroupId(sortedGroups[0].id);
    }
  }, [sortedGroups, selectedGroupId]);

  const selectedGroup = useMemo(
    () => sortedGroups.find((g) => g.id === selectedGroupId) ?? null,
    [sortedGroups, selectedGroupId]
  );

  const selectedGroupOptions = useMemo(() => {
    if (!selectedGroup) return [];
    return catalog.options
      .filter((o) => o.group_id === selectedGroup.id)
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order || a.nombre.localeCompare(b.nombre));
  }, [catalog.options, selectedGroup]);

  useEffect(() => {
    if (selectedGroupOptions.length === 0) {
      if (selectedOptionId !== null) setSelectedOptionId(null);
      return;
    }
    if (!selectedOptionId || !selectedGroupOptions.some((o) => o.id === selectedOptionId)) {
      setSelectedOptionId(selectedGroupOptions[0].id);
    }
  }, [selectedGroupOptions, selectedOptionId]);

  const selectedOption = useMemo(
    () => selectedGroupOptions.find((o) => o.id === selectedOptionId) ?? null,
    [selectedGroupOptions, selectedOptionId]
  );

  const insumosMap = useMemo(
    () => new Map(insumos.map((item) => [item.id, item])),
    [insumos]
  );

  const optionRecipesByOptionId = useMemo(() => {
    const map = new Map<string, ModifierOptionRecipeRow[]>();
    for (const row of catalog.optionRecipes) {
      const list = map.get(row.option_id) ?? [];
      list.push(row);
      map.set(row.option_id, list);
    }
    return map;
  }, [catalog.optionRecipes]);

  const refreshCatalogOnly = useCallback(async () => {
    if (!tenantId || !enabled) return;
    const nextCatalog = await loadModifierCatalog(tenantId);
    setCatalog(nextCatalog);
  }, [tenantId, enabled]);

  const runMutation = useCallback(
    async <T,>(fn: () => Promise<T>, fallbackError: string): Promise<T | null> => {
      if (!tenantId || !enabled) return null;
      setSaving(true);
      setError("");
      try {
        const result = await fn();
        await refreshCatalogOnly();
        return result;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : fallbackError);
        return null;
      } finally {
        setSaving(false);
      }
    },
    [tenantId, enabled, refreshCatalogOnly]
  );

  const createGroup = useCallback(
    async (opts?: { linkToPlatoId?: number; nombre?: string }): Promise<string | null> => {
      const newId = await runMutation(
        () =>
          createGroupOp({
            tenantId: tenantId!,
            catalog,
            nombre: opts?.nombre,
            linkToPlatoId: opts?.linkToPlatoId,
          }),
        "No se pudo crear el grupo."
      );
      if (newId) {
        setSelectedGroupId(newId);
        setSelectedOptionId(null);
      }
      return newId;
    },
    [runMutation, tenantId, catalog]
  );

  const updateGroup = useCallback(
    async (groupId: string, values: GroupDraftValues): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await updateGroupOp({ tenantId: tenantId!, groupId, catalog, values });
          return true;
        },
        "No se pudo guardar el grupo."
      );
      return res === true;
    },
    [runMutation, tenantId, catalog]
  );

  const removeGroup = useCallback(
    async (groupId: string): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await deleteGroupOp({ tenantId: tenantId!, groupId });
          return true;
        },
        "No se pudo eliminar el grupo."
      );
      if (res && selectedGroupId === groupId) {
        setSelectedGroupId(null);
        setSelectedOptionId(null);
      }
      return res === true;
    },
    [runMutation, tenantId, selectedGroupId]
  );

  const addOption = useCallback(
    async (groupId: string): Promise<string | null> => {
      const newId = await runMutation(
        () => addOptionOp({ tenantId: tenantId!, groupId, catalog }),
        "No se pudo agregar la opción."
      );
      if (newId) {
        setSelectedOptionId(newId);
      }
      return newId;
    },
    [runMutation, tenantId, catalog]
  );

  const updateOption = useCallback(
    async (
      optionId: string,
      patch: Partial<
        Pick<ModifierOptionRow, "nombre" | "precio_extra" | "max_cantidad" | "disponible">
      >
    ): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await updateOptionOp({ tenantId: tenantId!, optionId, catalog, patch });
          return true;
        },
        "No se pudo actualizar la opción."
      );
      return res === true;
    },
    [runMutation, tenantId, catalog]
  );

  const reorderOption = useCallback(
    async (groupId: string, optionId: string, direction: "up" | "down"): Promise<boolean> => {
      const res = await runMutation(
        () => reorderOptionOp({ tenantId: tenantId!, groupId, optionId, direction, catalog }),
        "No se pudo reordenar la opción."
      );
      return res === true;
    },
    [runMutation, tenantId, catalog]
  );

  const removeOption = useCallback(
    async (optionId: string): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await deleteOptionOp({ tenantId: tenantId!, optionId });
          return true;
        },
        "No se pudo eliminar la opción."
      );
      if (res && selectedOptionId === optionId) {
        setSelectedOptionId(null);
      }
      return res === true;
    },
    [runMutation, tenantId, selectedOptionId]
  );

  const addOptionRecipeLine = useCallback(
    async (
      optionId: string,
      insumoId: string,
      cantidad: number,
      unidad: string | null
    ): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await addOptionRecipeLineOp({
            tenantId: tenantId!,
            optionId,
            insumoId,
            cantidad,
            unidad,
            catalog,
          });
          return true;
        },
        "No se pudo agregar el insumo a la receta."
      );
      return res === true;
    },
    [runMutation, tenantId, catalog]
  );

  const updateOptionRecipeLine = useCallback(
    async (recipeId: string, cantidad: number, unidad?: string | null): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await updateOptionRecipeLineOp({
            tenantId: tenantId!,
            recipeId,
            cantidad,
            unidad,
            catalog,
          });
          return true;
        },
        "No se pudo actualizar la receta."
      );
      return res === true;
    },
    [runMutation, tenantId, catalog]
  );

  const removeOptionRecipeLine = useCallback(
    async (recipeId: string): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await deleteOptionRecipeLineOp({ tenantId: tenantId!, recipeId });
          return true;
        },
        "No se pudo quitar el insumo."
      );
      return res === true;
    },
    [runMutation, tenantId]
  );

  const linkGroupToDish = useCallback(
    async (platoId: number, groupId: string): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await linkGroupToDishOp({ tenantId: tenantId!, platoId, groupId, catalog });
          return true;
        },
        "No se pudo vincular el grupo al plato."
      );
      return res === true;
    },
    [runMutation, tenantId, catalog]
  );

  const unlinkGroupFromDish = useCallback(
    async (linkId: string): Promise<boolean> => {
      const res = await runMutation(
        async () => {
          await unlinkGroupFromDishOp({ tenantId: tenantId!, linkId });
          return true;
        },
        "No se pudo desvincular el grupo."
      );
      return res === true;
    },
    [runMutation, tenantId]
  );

  const reorderDishGroup = useCallback(
    async (platoId: number, linkId: string, direction: "up" | "down"): Promise<boolean> => {
      const res = await runMutation(
        () => reorderDishGroupOp({ tenantId: tenantId!, platoId, linkId, direction, catalog }),
        "No se pudo reordenar los grupos."
      );
      return res === true;
    },
    [runMutation, tenantId, catalog]
  );

  return {
    catalog,
    sortedGroups,
    insumos,
    insumosMap,
    optionRecipesByOptionId,
    loading,
    saving,
    error,
    setError,
    selectedGroupId,
    setSelectedGroupId,
    selectedGroup: selectedGroup as ModifierGroupRow | null,
    selectedGroupOptions,
    selectedOptionId,
    setSelectedOptionId,
    selectedOption,
    reload,
    createGroup,
    updateGroup,
    removeGroup,
    addOption,
    updateOption,
    reorderOption,
    removeOption,
    addOptionRecipeLine,
    updateOptionRecipeLine,
    removeOptionRecipeLine,
    linkGroupToDish,
    unlinkGroupFromDish,
    reorderDishGroup,
  };
}

export type ModifierLibraryController = ReturnType<typeof useModifierLibrary>;
