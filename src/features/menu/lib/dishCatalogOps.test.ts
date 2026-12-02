import { describe, expect, it, vi } from "vitest";
import {
  createTemporaryIntegerId,
  deleteCategoryOp,
  deleteDishOp,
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
});
