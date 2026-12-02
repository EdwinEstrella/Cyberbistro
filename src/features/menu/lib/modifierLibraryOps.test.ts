import { beforeEach, describe, expect, it, vi } from "vitest";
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
  type ModifierRepoAdapter,
} from "./modifierLibraryOps";
import type { ModifierCatalog } from "./modifierTypes";

function makeRepoMock(): ModifierRepoAdapter {
  let seq = 1;
  return {
    saveModifierGroup: vi.fn(async (input) => input.id ?? `grp-${seq++}`),
    deleteModifierGroup: vi.fn(async () => undefined),
    saveModifierOption: vi.fn(async (input) => input.id ?? `opt-${seq++}`),
    deleteModifierOption: vi.fn(async () => undefined),
    linkGroupToPlato: vi.fn(async (input) => input.id ?? `lnk-${seq++}`),
    unlinkGroupFromPlato: vi.fn(async () => undefined),
    saveOptionRecipe: vi.fn(async (input) => input.id ?? `rec-${seq++}`),
    deleteOptionRecipe: vi.fn(async () => undefined),
  };
}

const sampleCatalog: ModifierCatalog = {
  groups: [
    {
      id: "g1",
      tenant_id: "t1",
      nombre: "Elige tu carne",
      obligatorio: true,
      min_select: 1,
      max_select: 1,
      sort_order: 0,
      activo: true,
    },
    {
      id: "g2",
      tenant_id: "t1",
      nombre: "Adicionales",
      obligatorio: false,
      min_select: 0,
      max_select: 5,
      sort_order: 3,
      activo: true,
    },
    {
      id: "g3",
      tenant_id: "t1",
      nombre: "Inactivo",
      obligatorio: false,
      min_select: 0,
      max_select: 1,
      sort_order: 4,
      activo: false,
    },
  ],
  options: [
    {
      id: "o1",
      tenant_id: "t1",
      group_id: "g1",
      nombre: "Pollo guisado",
      precio_extra: 0,
      max_cantidad: 1,
      disponible: true,
      sort_order: 0,
    },
    {
      id: "o2",
      tenant_id: "t1",
      group_id: "g1",
      nombre: "Pollo horneado",
      precio_extra: 75,
      max_cantidad: 1,
      disponible: true,
      sort_order: 2,
    },
  ],
  platoGroups: [
    { id: "l1", tenant_id: "t1", plato_id: 1, group_id: "g1", sort_order: 0 },
    { id: "l2", tenant_id: "t1", plato_id: 2, group_id: "g1", sort_order: 0 },
    { id: "l3", tenant_id: "t1", plato_id: 3, group_id: "g1", sort_order: 0 },
    { id: "l4", tenant_id: "t1", plato_id: 4, group_id: "g1", sort_order: 0 },
    { id: "l5", tenant_id: "t1", plato_id: 1, group_id: "g2", sort_order: 5 },
  ],
  optionRecipes: [
    { id: "r1", tenant_id: "t1", option_id: "o2", insumo_id: "ins-1", cantidad: 0.25, unidad: "unid" },
    { id: "r2", tenant_id: "t1", option_id: "o2", insumo_id: "ins-2", cantidad: 20, unidad: "g" },
  ],
};

describe("modifierLibraryOps", () => {
  let repo: ModifierRepoAdapter;

  beforeEach(() => {
    repo = makeRepoMock();
  });

  it("creates default group with next sort_order and optionally links to dish", async () => {
    const createdId = await createGroupOp(
      { tenantId: "t1", catalog: sampleCatalog, linkToPlatoId: 2 },
      repo
    );
    expect(createdId).toBe("grp-1");
    expect(repo.saveModifierGroup).toHaveBeenCalledWith(
      {
        tenantId: "t1",
        nombre: "Nuevo grupo",
        obligatorio: false,
        min_select: 0,
        max_select: 1,
        sort_order: 5,
        activo: true,
      },
      true
    );
    expect(repo.linkGroupToPlato).toHaveBeenCalledWith(
      {
        tenantId: "t1",
        plato_id: 2,
        group_id: "grp-1",
        sort_order: 1,
      },
      true
    );
  });

  it("adds option with max+1 sort_order and swaps options on reorder", async () => {
    const optId = await addOptionOp({ tenantId: "t1", groupId: "g1", catalog: sampleCatalog }, repo);
    expect(optId).toBe("opt-1");
    expect(repo.saveModifierOption).toHaveBeenCalledWith(
      expect.objectContaining({
        group_id: "g1",
        nombre: "Nueva opción",
        precio_extra: 0,
        sort_order: 3,
      }),
      true
    );

    const swapped = await reorderOptionOp(
      { tenantId: "t1", groupId: "g1", optionId: "o2", direction: "up", catalog: sampleCatalog },
      repo
    );
    expect(swapped).toBe(true);
    expect(repo.saveModifierOption).toHaveBeenCalledWith(
      expect.objectContaining({ id: "o2", sort_order: 0 }),
      false
    );
    expect(repo.saveModifierOption).toHaveBeenCalledWith(
      expect.objectContaining({ id: "o1", sort_order: 2 }),
      false
    );
  });

  it("validates group updates before calling saveModifierGroup", async () => {
    await expect(
      updateGroupOp(
        {
          tenantId: "t1",
          groupId: "g1",
          catalog: sampleCatalog,
          values: { nombre: "Carne", obligatorio: true, min_select: 0, max_select: 1, activo: true },
        },
        repo
      )
    ).rejects.toThrow("mínimo debe ser al menos 1");
    expect(repo.saveModifierGroup).not.toHaveBeenCalled();
  });

  it("runs delete, recipe, and dish link flows via modifiersRepo", async () => {
    await addOptionRecipeLineOp(
      {
        tenantId: "t1",
        optionId: "o1",
        insumoId: "ins-1",
        cantidad: 0.5,
        unidad: "unid",
        catalog: sampleCatalog,
      },
      repo
    );
    expect(repo.saveOptionRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ option_id: "o1", insumo_id: "ins-1", cantidad: 0.5 }),
      true
    );

    await deleteOptionRecipeLineOp({ tenantId: "t1", recipeId: "r1" }, repo);
    expect(repo.deleteOptionRecipe).toHaveBeenCalledWith("t1", "r1");

    await linkGroupToDishOp({ tenantId: "t1", platoId: 2, groupId: "g2", catalog: sampleCatalog }, repo);
    expect(repo.linkGroupToPlato).toHaveBeenCalledWith(
      expect.objectContaining({ plato_id: 2, group_id: "g2", sort_order: 1 }),
      true
    );

    await reorderDishGroupOp(
      { tenantId: "t1", platoId: 1, linkId: "l5", direction: "up", catalog: sampleCatalog },
      repo
    );
    expect(repo.linkGroupToPlato).toHaveBeenCalledWith(
      expect.objectContaining({ id: "l5", sort_order: 0 }),
      false
    );

    await unlinkGroupFromDishOp({ tenantId: "t1", linkId: "l5" }, repo);
    expect(repo.unlinkGroupFromPlato).toHaveBeenCalledWith("t1", "l5");

    await deleteOptionOp({ tenantId: "t1", optionId: "o1" }, repo);
    expect(repo.deleteModifierOption).toHaveBeenCalledWith("t1", "o1");

    await deleteGroupOp({ tenantId: "t1", groupId: "g1" }, repo);
    expect(repo.deleteModifierGroup).toHaveBeenCalledWith("t1", "g1");
  });
});
