import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_MENU_CATEGORY_SUGGESTIONS,
  normalizeCategoryName,
  sortCategoriesForTabs,
  suggestCategoryColor,
} from "../../../shared/lib/menuCategories";
import {
  deleteCategoryOp,
  deleteDishOp,
  ensureCategoryExistsOp,
  listAllCategories,
  loadCartaData,
  sameCategory,
  saveCategoryOp,
  saveDishOp,
  type CatalogPlato,
  type DishEditorMode,
  type DishFormState,
  type MenuCategoryRow,
} from "../lib/dishCatalogOps";

export type { CatalogPlato, DishEditorMode, DishFormState, MenuCategoryRow };

export interface UseDishCatalogParams {
  tenantId: string | null | undefined;
  sucursalId: string | null | undefined;
  authLoading?: boolean;
  sucursalLoading?: boolean;
}

const EMPTY_FORM: DishFormState = {
  nombre: "",
  precio: "",
  categoria: "General",
  disponible: true,
  va_a_cocina: true,
  is_extra: false,
};

export function useDishCatalog({
  tenantId,
  sucursalId,
  authLoading = false,
  sucursalLoading = false,
}: UseDishCatalogParams) {
  const [platos, setPlatos] = useState<CatalogPlato[]>([]);
  const [menuCategories, setMenuCategories] = useState<MenuCategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [categoryError, setCategoryError] = useState("");

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [mode, setMode] = useState<DishEditorMode>(null);
  const [form, setForm] = useState<DishFormState>(EMPTY_FORM);

  const [activeFilter, setActiveFilter] = useState<string>("Todos");
  const [searchQuery, setSearchQuery] = useState("");

  const [categoryDraft, setCategoryDraft] = useState("");
  const [categoryColorDraft, setCategoryColorDraft] = useState("#ff906d");
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    if (authLoading || sucursalLoading) return;
    if (!tenantId || !sucursalId) {
      setPlatos([]);
      setMenuCategories([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await loadCartaData(tenantId, sucursalId);
      setPlatos(data.platos);
      setMenuCategories(data.categories);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "No se pudo cargar la carta.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [tenantId, sucursalId, authLoading, sucursalLoading]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const selected = useMemo(
    () => platos.find((p) => p.id === selectedId) ?? null,
    [platos, selectedId]
  );

  // Every category in use, whether or not it has its own row: the sidebar, the dish form and
  // the drop targets must all offer the same list.
  const allCategories = useMemo(
    () => listAllCategories(tenantId ?? "", sucursalId ?? "", menuCategories, platos),
    [tenantId, sucursalId, menuCategories, platos]
  );

  const categoryColorMap = useMemo(
    () => new Map(allCategories.map((category) => [category.nombre, category.color])),
    [allCategories]
  );

  const categoryOptions = useMemo(() => {
    const names = allCategories.map((category) => category.nombre);
    return names.length > 0
      ? sortCategoriesForTabs(names, menuCategories.map((category) => category.nombre))
      : ["General"];
  }, [allCategories, menuCategories]);

  const categories = useMemo(() => ["Todos", ...categoryOptions], [categoryOptions]);

  const categorySuggestions = useMemo(
    () =>
      sortCategoriesForTabs(
        [...DEFAULT_MENU_CATEGORY_SUGGESTIONS, ...platos.map((p) => p.categoria)].filter(
          (name) =>
            !categoryOptions.some(
              (created) => created.toLowerCase() === normalizeCategoryName(name).toLowerCase()
            )
        ),
        DEFAULT_MENU_CATEGORY_SUGGESTIONS
      ),
    [categoryOptions, platos]
  );

  const getCatColor = useCallback(
    (cat: string) => categoryColorMap.get(cat) ?? suggestCategoryColor(cat),
    [categoryColorMap]
  );

  const filteredPlatos = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return platos.filter((plato) => {
      if (activeFilter !== "Todos" && !sameCategory(plato.categoria, activeFilter)) {
        return false;
      }
      if (!term) return true;
      return (
        plato.nombre.toLowerCase().includes(term) ||
        plato.categoria.toLowerCase().includes(term)
      );
    });
  }, [platos, activeFilter, searchQuery]);

  const openAdd = useCallback(
    (defaultCategory?: string) => {
      const targetCategory =
        defaultCategory && defaultCategory !== "Todos"
          ? defaultCategory
          : activeFilter !== "Todos"
            ? activeFilter
            : categoryOptions[0] ?? "General";
      setForm({
        ...EMPTY_FORM,
        categoria: targetCategory,
      });
      setSelectedId(null);
      setMode("add");
      setError("");
    },
    [activeFilter, categoryOptions]
  );

  const openEdit = useCallback((plato: CatalogPlato) => {
    setSelectedId(plato.id);
    setForm({
      nombre: plato.nombre,
      precio: String(plato.precio),
      categoria:
        categoryOptions.find((name) => sameCategory(name, plato.categoria)) ?? plato.categoria,
      disponible: plato.disponible,
      va_a_cocina: plato.va_a_cocina !== false,
      is_extra: Boolean(plato.is_extra),
    });
    setMode("edit");
    setError("");
  }, [categoryOptions]);

  const closeEditor = useCallback(() => {
    setMode(null);
    setSelectedId(null);
    setError("");
  }, []);

  const handleSave = useCallback(async (): Promise<CatalogPlato | null> => {
    if (!tenantId) {
      setError("No hay restaurante asociado a la sesión.");
      return null;
    }
    if (!sucursalId) {
      setError("No hay sucursal activa para guardar este plato.");
      return null;
    }
    if (!mode) return null;

    setSaving(true);
    setError("");
    try {
      const result = await saveDishOp({
        tenantId,
        sucursalId,
        mode,
        selectedId,
        selectedPlato: selected,
        form,
        existingPlatos: platos,
        existingCategories: menuCategories,
        getCategoryColor: getCatColor,
        onCategoryCreated: (category) => setMenuCategories((prev) => [...prev, category]),
      });
      if (mode === "add") {
        setPlatos((prev) => [...prev, result.plato]);
      } else {
        setPlatos((prev) =>
          prev.map((p) => (p.id === result.plato.id ? result.plato : p))
        );
      }
      setMode("edit");
      setSelectedId(result.plato.id);
      return result.plato;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "No se pudo guardar el plato.";
      setError(message);
      return null;
    } finally {
      setSaving(false);
    }
  }, [tenantId, sucursalId, mode, selectedId, selected, form, platos, menuCategories, getCatColor]);

  /** Saves one change made straight from the list, without opening the editor. */
  const updateDish = useCallback(
    async (
      plato: CatalogPlato,
      patch: Partial<Pick<DishFormState, "categoria" | "disponible">>
    ): Promise<boolean> => {
      if (!tenantId || !sucursalId) return false;
      setSaving(true);
      setError("");
      try {
        const result = await saveDishOp({
          tenantId,
          sucursalId,
          mode: "edit",
          selectedId: plato.id,
          selectedPlato: plato,
          form: {
            nombre: plato.nombre,
            precio: String(plato.precio),
            categoria: plato.categoria || "General",
            disponible: plato.disponible,
            va_a_cocina: plato.va_a_cocina !== false,
            is_extra: Boolean(plato.is_extra),
            ...patch,
          },
          existingPlatos: platos,
          existingCategories: menuCategories,
          getCategoryColor: getCatColor,
          onCategoryCreated: (category) => setMenuCategories((prev) => [...prev, category]),
        });
        setPlatos((prev) => prev.map((p) => (p.id === plato.id ? result.plato : p)));
        // Keep the open editor in step, or its next save would undo this change.
        if (selectedId === plato.id) setForm((prev) => ({ ...prev, ...patch }));
        return true;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "No se pudo actualizar el plato.");
        return false;
      } finally {
        setSaving(false);
      }
    },
    [tenantId, sucursalId, platos, menuCategories, getCatColor, selectedId]
  );

  const handleDelete = useCallback(
    async (id: number): Promise<boolean> => {
      if (!tenantId) return false;
      try {
        await deleteDishOp({ tenantId, id });
        setPlatos((prev) => prev.filter((p) => p.id !== id));
        if (selectedId === id) {
          setSelectedId(null);
          setMode(null);
        }
        return true;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "No se pudo eliminar el plato.";
        setError(message);
        return false;
      }
    },
    [tenantId, selectedId]
  );

  const startEditCategory = useCallback((category: MenuCategoryRow) => {
    setEditingCategoryId(category.id);
    setCategoryDraft(category.nombre);
    setCategoryColorDraft(category.color);
    setCategoryError("");
  }, []);

  const resetCategoryForm = useCallback(() => {
    setEditingCategoryId(null);
    setCategoryDraft("");
    setCategoryColorDraft("#ff906d");
    setCategoryError("");
  }, []);

  const handleSaveCategory = useCallback(async (): Promise<boolean> => {
    if (!tenantId || !sucursalId) return false;
    setSaving(true);
    setCategoryError("");
    try {
      const previousName = editingCategoryId
        ? allCategories.find((c) => c.id === editingCategoryId)?.nombre
        : undefined;
      const result = await saveCategoryOp({
        tenantId,
        sucursalId,
        editingCategoryId,
        categoryDraft,
        categoryColorDraft,
        existingCategories: menuCategories,
        existingPlatos: platos,
      });
      setMenuCategories(result.categories);
      setPlatos(result.platos);
      if (previousName && activeFilter === previousName) {
        setActiveFilter(normalizeCategoryName(categoryDraft));
      }
      resetCategoryForm();
      return true;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "No se pudo guardar la categoría.";
      setCategoryError(message);
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    tenantId,
    sucursalId,
    editingCategoryId,
    categoryDraft,
    categoryColorDraft,
    allCategories,
    menuCategories,
    platos,
    activeFilter,
    resetCategoryForm,
  ]);

  const handleDeleteCategory = useCallback(
    async (category: MenuCategoryRow): Promise<boolean> => {
      if (!tenantId || !sucursalId) return false;
      setCategoryError("");
      try {
        const result = await deleteCategoryOp({
          tenantId,
          sucursalId,
          category,
          existingCategories: menuCategories,
          existingPlatos: platos,
        });
        setMenuCategories(result.categories);
        setPlatos(result.platos);
        if (activeFilter === category.nombre) {
          setActiveFilter("Todos");
        }
        if (editingCategoryId === category.id) {
          resetCategoryForm();
        }
        return true;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "No se pudo eliminar la categoría.";
        setCategoryError(message);
        return false;
      }
    },
    [tenantId, sucursalId, menuCategories, platos, activeFilter, editingCategoryId, resetCategoryForm]
  );

  const handleUseCategorySuggestion = useCallback(
    async (name: string): Promise<boolean> => {
      if (!tenantId || !sucursalId) return false;
      const normalized = normalizeCategoryName(name);
      try {
        const ensured = await ensureCategoryExistsOp({
          tenantId,
          sucursalId,
          nombre: normalized,
          color: suggestCategoryColor(normalized),
          existingCategories: menuCategories,
        });
        if (ensured.created) {
          setMenuCategories((prev) => [...prev, ensured.category]);
        }
        resetCategoryForm();
        return true;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "No se pudo crear la categoría.";
        setCategoryError(message);
        return false;
      }
    },
    [tenantId, sucursalId, menuCategories, resetCategoryForm]
  );

  return {
    platos,
    menuCategories,
    allCategories,
    loading,
    saving,
    error,
    setError,
    categoryError,
    setCategoryError,
    selectedId,
    selected,
    mode,
    form,
    setForm,
    activeFilter,
    setActiveFilter,
    searchQuery,
    setSearchQuery,
    categories,
    categoryOptions,
    categorySuggestions,
    filteredPlatos,
    getCatColor,
    categoryDraft,
    setCategoryDraft,
    categoryColorDraft,
    setCategoryColorDraft,
    editingCategoryId,
    openAdd,
    openEdit,
    closeEditor,
    handleSave,
    updateDish,
    handleDelete,
    startEditCategory,
    resetCategoryForm,
    handleSaveCategory,
    handleDeleteCategory,
    handleUseCategorySuggestion,
    reload,
  };
}
