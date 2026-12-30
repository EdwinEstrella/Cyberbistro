import { describe, expect, it, vi } from "vitest";
import {
  createTemporaryIntegerId,
  deleteCategoryOp,
  deleteDishOp,
  listAllCategories,
  saveCategoryOp,
  saveDishOp,
  type CatalogPlato,
  type CatalogWriteAdapter,
  type MenuCategoryRow,
} from "./dishCatalogOps";

function createMockWrites(): CatalogWriteAdapter {
  let seq = 1;
  return {
    writePlatoUpsert: vi.fn().mockResolvedValue(undefined),
    writePlatoDelete: vi.fn().mockResolvedValue(undefined),
    writeCategoryUpsert: vi.fn().mockResolvedValue(undefined),
    writeCategoryDelete: vi.fn().mockResolvedValue(undefined),
    generateId: () => `cat-gen-${seq++}`,
  };
}

describe("dishCatalogOps pure operations", () => {
  const existingCategories: MenuCategoryRow[] = [
    {
      id: "cat-1",
      tenant_id: "tenant-1",
      nombre: "Pizzas",
      color: "#ff906d",
      sort_order: 0,
      sucursal_id: "suc-1",
    },
    {
      id: "cat-gen",
      tenant_id: "tenant-1",
      nombre: "General",
      color: "#a1a1aa",
      sort_order: 1,
      sucursal_id: "suc-1",
    },
  ];

  const existingPlatos: CatalogPlato[] = [
    {
      id: 10,
      nombre: "Pizza Margarita",
      precio: 450,
      categoria: "Pizzas",
      disponible: true,
      va_a_cocina: true,
      is_extra: false,
      tenant_id: "tenant-1",
      sucursal_id: "suc-1",
    },
    {
      id: 11,
      nombre: "Borde de Queso",
      precio: 120,
      categoria: "Pizzas",
      disponible: true,
      va_a_cocina: false,
      is_extra: true,
      tenant_id: "tenant-1",
      sucursal_id: "suc-1",
    },
  ];

  it("createTemporaryIntegerId generates unique negative 32-bit integers", () => {
    const id1 = createTemporaryIntegerId([]);
    expect(id1).toBeLessThan(0);
    expect(Number.isInteger(id1)).toBe(true);

    const id2 = createTemporaryIntegerId([id1]);
    expect(id2).toBeLessThan(0);
    expect(id2).not.toBe(id1);
  });

  it("saveDishOp creates a new dish with negative temp id and forwards is_extra", async () => {
    const writes = createMockWrites();
    const res = await saveDishOp({
      tenantId: "tenant-1",
      sucursalId: "suc-1",
      mode: "add",
      selectedId: null,
      selectedPlato: null,
      form: {
        nombre: "Queso Extra",
        precio: "75",
        categoria: "Pizzas",
        disponible: true,
        va_a_cocina: false,
        is_extra: true,
      },
      existingPlatos,
      existingCategories,
      getCategoryColor: () => "#ff906d",
      writes,
    });

    expect(res.plato.id).toBeLessThan(0);
    expect(res.plato.is_extra).toBe(true);
    expect(res.createdCategory).toBeNull();
    expect(writes.writePlatoUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "tenant-1",
        sucursalId: "suc-1",
        id: res.plato.id,
        nombre: "Queso Extra",
        precio: 75,
        categoria: "Pizzas",
        disponible: true,
        va_a_cocina: false,
        is_extra: true,
      }),
      true
    );
  });

  it("saveDishOp updates an existing dish and preserves is_extra changes", async () => {
    const writes = createMockWrites();
    const res = await saveDishOp({
      tenantId: "tenant-1",
      sucursalId: "suc-1",
      mode: "edit",
      selectedId: 10,
      selectedPlato: existingPlatos[0],
      form: {
        nombre: "Pizza Margarita Extra",
        precio: "500",
        categoria: "Pizzas",
        disponible: false,
        va_a_cocina: true,
        is_extra: true,
      },
      existingPlatos,
      existingCategories,
      getCategoryColor: () => "#ff906d",
      writes,
    });

    expect(res.plato.id).toBe(10);
    expect(res.plato.is_extra).toBe(true);
    expect(writes.writePlatoUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 10,
        nombre: "Pizza Margarita Extra",
        precio: 500,
        disponible: false,
        va_a_cocina: true,
        is_extra: true,
      }),
      false
    );
  });

  it("deleteDishOp delegates to writePlatoDelete", async () => {
    const writes = createMockWrites();
    await deleteDishOp({ tenantId: "tenant-1", id: 10, writes });
    expect(writes.writePlatoDelete).toHaveBeenCalledWith("tenant-1", 10);
  });

  it("saveCategoryOp renames a category and cascades to all assigned dishes preserving is_extra", async () => {
    const writes = createMockWrites();
    const result = await saveCategoryOp({
      tenantId: "tenant-1",
      sucursalId: "suc-1",
      editingCategoryId: "cat-1",
      categoryDraft: "Pizzas Artesanales",
      categoryColorDraft: "#f97316",
      existingCategories,
      existingPlatos,
      writes,
    });

    expect(writes.writeCategoryUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "cat-1",
        nombre: "Pizzas Artesanales",
        color: "#f97316",
      }),
      false
    );
    expect(writes.writePlatoUpsert).toHaveBeenCalledTimes(2);
    expect(writes.writePlatoUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 10, categoria: "Pizzas Artesanales", is_extra: false }),
      false
    );
    expect(writes.writePlatoUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 11, categoria: "Pizzas Artesanales", is_extra: true }),
      false
    );
    expect(result.platos.every((p) => p.categoria === "Pizzas Artesanales")).toBe(true);
  });

  it("deleteCategoryOp reassigns dishes to General and deletes the category", async () => {
    const writes = createMockWrites();
    const result = await deleteCategoryOp({
      tenantId: "tenant-1",
      sucursalId: "suc-1",
      category: existingCategories[0],
      existingCategories,
      existingPlatos,
      writes,
    });

    expect(writes.writePlatoUpsert).toHaveBeenCalledTimes(2);
    expect(writes.writePlatoUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 10, categoria: "General", is_extra: false }),
      false
    );
    expect(writes.writePlatoUpsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 11, categoria: "General", is_extra: true }),
      false
    );
    expect(writes.writeCategoryDelete).toHaveBeenCalledWith("tenant-1", "cat-1");
    expect(result.categories.map((c) => c.id)).toEqual(["cat-gen"]);
    expect(result.platos.every((p) => p.categoria === "General")).toBe(true);
  });

  it("deleteCategoryOp refuses deleting General while it still has dishes", async () => {
    const writes = createMockWrites();
    await expect(
      deleteCategoryOp({
        tenantId: "tenant-1",
        sucursalId: "suc-1",
        category: existingCategories[1],
        existingCategories,
        existingPlatos: [{ ...existingPlatos[0], categoria: "General" }],
        writes,
      })
    ).rejects.toThrow("No puedes eliminar General mientras tenga platos asignados.");
    expect(writes.writeCategoryDelete).not.toHaveBeenCalled();
  });

  describe("categories that exist only on the dishes", () => {
    const saved: MenuCategoryRow[] = [
      { id: "cat-envio", tenant_id: "tenant-1", nombre: "Envio", color: "#ff906d", sort_order: 0, sucursal_id: "suc-1" },
    ];
    const platos: CatalogPlato[] = [
      { ...existingPlatos[0], id: 1, categoria: "Bebidas" },
      { ...existingPlatos[0], id: 2, categoria: "Acompañantes" },
      { ...existingPlatos[0], id: 3, categoria: "bebidas " },
      { ...existingPlatos[0], id: 4, categoria: "Envio" },
    ];
    const params = { tenantId: "tenant-1", sucursalId: "suc-1", existingCategories: saved, existingPlatos: platos };
    const unsaved = (name: string) =>
      listAllCategories("tenant-1", "suc-1", saved, platos).find((c) => c.nombre === name)!;

    it("lists every category in use, not only the saved ones", () => {
      expect(listAllCategories("tenant-1", "suc-1", saved, platos).map((c) => c.nombre)).toEqual([
        "Envio",
        "Bebidas",
        "Acompañantes",
      ]);
    });

    it("renames one by saving it and moving its dishes", async () => {
      const writes = createMockWrites();
      const result = await saveCategoryOp({
        ...params,
        editingCategoryId: unsaved("Bebidas").id,
        categoryDraft: "Refrescos",
        categoryColorDraft: "#32d74b",
        writes,
      });

      expect(writes.writeCategoryUpsert).toHaveBeenCalledTimes(1);
      expect(writes.writeCategoryUpsert).toHaveBeenCalledWith(
        expect.objectContaining({ id: "cat-gen-1", nombre: "Refrescos" }),
        true
      );
      expect(result.categories.map((c) => c.nombre)).toEqual(["Envio", "Refrescos"]);
      expect(result.platos.map((p) => p.categoria)).toEqual(["Refrescos", "Acompañantes", "Refrescos", "Envio"]);
    });

    it("refuses a rename that would merge two categories", async () => {
      const writes = createMockWrites();
      await expect(
        saveCategoryOp({
          ...params,
          editingCategoryId: "cat-envio",
          categoryDraft: "Bebidas",
          categoryColorDraft: "#32d74b",
          writes,
        })
      ).rejects.toThrow("Ya existe una categoría con ese nombre.");
      expect(writes.writeCategoryUpsert).not.toHaveBeenCalled();
    });

    it("reports the new category even when saving the dish then fails", async () => {
      const writes = createMockWrites();
      vi.mocked(writes.writePlatoUpsert).mockRejectedValue(new Error("sin conexión"));
      const onCategoryCreated = vi.fn();
      await expect(
        saveDishOp({
          ...params,
          mode: "edit",
          selectedId: 1,
          selectedPlato: platos[0],
          form: { nombre: "Jugo", precio: "50", categoria: "Bebidas", disponible: true, va_a_cocina: false, is_extra: false },
          getCategoryColor: () => "#32d74b",
          onCategoryCreated,
          writes,
        })
      ).rejects.toThrow("sin conexión");
      expect(onCategoryCreated).toHaveBeenCalledWith(expect.objectContaining({ nombre: "Bebidas" }));
    });

    it("deletes one by moving its dishes, without deleting a row that never existed", async () => {
      const writes = createMockWrites();
      const result = await deleteCategoryOp({ ...params, category: unsaved("Bebidas"), writes });

      expect(writes.writeCategoryDelete).not.toHaveBeenCalled();
      expect(result.platos.map((p) => p.categoria)).toEqual(["General", "Acompañantes", "General", "Envio"]);
    });
  });
});
