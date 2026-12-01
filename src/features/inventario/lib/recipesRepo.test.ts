import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  addDishRecipeLine,
  deleteDishRecipeLine,
  loadActiveInsumos,
  loadDishRecipes,
  normalizeInsumoRow,
  normalizeRecetaRow,
  updateDishRecipeLine,
} from "./recipesRepo";

const mocks = vi.hoisted(() => ({
  shouldReadLocalFirst: vi.fn(async () => false),
  readLocalMirror: vi.fn<() => Promise<Record<string, unknown>[]>>(async () => []),
  enqueueLocalWrite: vi.fn(async () => undefined),
  getDeviceId: vi.fn(async () => "dev-1"),
  supabaseFrom: vi.fn(),
}));

vi.mock("../../../shared/lib/localFirst", () => ({
  shouldReadLocalFirst: mocks.shouldReadLocalFirst,
  readLocalMirror: mocks.readLocalMirror,
  enqueueLocalWrite: mocks.enqueueLocalWrite,
  getDeviceId: mocks.getDeviceId,
}));

vi.mock("../../../shared/lib/supabase", () => ({
  supabase: {
    from: mocks.supabaseFrom,
  },
}));

describe("recipesRepo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes insumo and receta rows including legacy/sqlite column fallbacks", () => {
    const insumo = normalizeInsumoRow({
      id: "ins-1",
      tenant_id: "t1",
      sucursal_id: "s1",
      name: "Pollo entero",
      unit: "unid",
      stock_actual: "12.5",
      stock_minimo: 5,
      costo_promedio: "180",
      activo: 1,
    });
    expect(insumo).toMatchObject({
      id: "ins-1",
      nombre: "Pollo entero",
      unidad_base: "unid",
      stock_actual: 12.5,
      stock_minimo: 5,
      costo_promedio: 180,
      activo: true,
    });

    const receta = normalizeRecetaRow({
      id: "rec-1",
      tenant_id: "t1",
      plato_id: "42",
      inventory_product_id: "ins-1",
      quantity: "0.25",
      unidad: null,
    });
    expect(receta).toEqual({
      id: "rec-1",
      tenant_id: "t1",
      plato_id: 42,
      insumo_id: "ins-1",
      cantidad: 0.25,
      unidad: "unidad",
    });
  });

  it("loads active insumos from local mirror when shouldReadLocalFirst is true", async () => {
    mocks.shouldReadLocalFirst.mockResolvedValue(true);
    mocks.readLocalMirror.mockResolvedValue([
      { id: "i2", tenant_id: "t1", sucursal_id: "s1", nombre: "Zanahoria", unidad_base: "g", activo: true },
      { id: "i1", tenant_id: "t1", sucursal_id: "s1", nombre: "Adobo", unidad_base: "g", activo: true },
      { id: "i3", tenant_id: "t1", sucursal_id: "s1", nombre: "Inactivo", unidad_base: "g", activo: false },
      { id: "i4", tenant_id: "t1", sucursal_id: "s2", nombre: "Otra sucursal", unidad_base: "g", activo: true },
    ]);

    const result = await loadActiveInsumos("t1", "s1");
    expect(result.map((r) => r.id)).toEqual(["i1", "i2"]);
  });

  it("loads and filters dish recipes from local mirror or supabase", async () => {
    mocks.shouldReadLocalFirst.mockResolvedValue(true);
    mocks.readLocalMirror.mockResolvedValue([
      { id: "r1", tenant_id: "t1", plato_id: 10, insumo_id: "i1", cantidad: 2, unidad: "oz" },
      { id: "r2", tenant_id: "t1", plato_id: 20, insumo_id: "i2", cantidad: 50, unidad: "g" },
    ]);

    const filtered = await loadDishRecipes("t1", 10);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].id).toBe("r1");

    mocks.shouldReadLocalFirst.mockResolvedValue(false);
    mocks.supabaseFrom.mockReturnValue({
      select: () => ({
        eq: async () => ({
          data: [{ id: "r3", tenant_id: "t1", plato_id: 30, insumo_id: "i1", cantidad: 1, unidad: "unidad" }],
          error: null,
        }),
      }),
    });

    const remote = await loadDishRecipes("t1");
    expect(remote).toHaveLength(1);
    expect(remote[0].plato_id).toBe(30);
  });

  it("writes add, update, and delete recipe operations through enqueueLocalWrite", async () => {
    const newId = await addDishRecipeLine({
      tenantId: "t1",
      platoId: 42,
      insumoId: "i1",
      cantidad: 25,
      unidad: "g",
    });
    expect(newId).toBeTruthy();
    expect(mocks.enqueueLocalWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: "t1",
        tableName: "recetas",
        rowId: newId,
        op: "insert",
        payload: expect.objectContaining({
          plato_id: 42,
          insumo_id: "i1",
          cantidad: 25,
          unidad: "g",
        }),
      })
    );

    await updateDishRecipeLine({
      id: newId,
      tenantId: "t1",
      platoId: 42,
      insumoId: "i1",
      cantidad: 50,
      unidad: "g",
    });
    expect(mocks.enqueueLocalWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        tableName: "recetas",
        rowId: newId,
        op: "update",
        payload: expect.objectContaining({ cantidad: 50 }),
      })
    );

    await deleteDishRecipeLine("t1", newId);
    expect(mocks.enqueueLocalWrite).toHaveBeenCalledWith(
      expect.objectContaining({
        tableName: "recetas",
        rowId: newId,
        op: "delete",
        payload: { id: newId },
      })
    );
  });

  it("rejects non-positive quantities or missing insumo", async () => {
    await expect(
      addDishRecipeLine({ tenantId: "t1", platoId: 1, insumoId: "", cantidad: 1, unidad: "g" })
    ).rejects.toThrow("Selecciona un ingrediente");
    await expect(
      addDishRecipeLine({ tenantId: "t1", platoId: 1, insumoId: "i1", cantidad: 0, unidad: "g" })
    ).rejects.toThrow("La cantidad debe ser mayor a cero");
  });
});
