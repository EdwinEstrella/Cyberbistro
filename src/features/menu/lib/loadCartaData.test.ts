import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cloudPlatos = [
  { id: 77, tenant_id: "t1", sucursal_id: "s1", nombre: "Burger", precio: 550, categoria: "Fuertes", disponible: true, va_a_cocina: true },
];
const cloudCategories = [{ id: "c1", tenant_id: "t1", nombre: "Fuertes", color: "#fff", sort_order: 0, sucursal_id: "s1" }];

const local = vi.hoisted(() => ({ platos: [] as unknown[], categories: [] as unknown[] }));
const cloud = vi.hoisted(() => ({ error: null as null | { message: string } }));

vi.mock("../../../shared/lib/localFirst", () => ({
  shouldReadLocalFirst: vi.fn(async () => true),
}));
vi.mock("../../soporte/lib/catalogLocal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../soporte/lib/catalogLocal")>()),
  readLocalPlatos: vi.fn(async () => local.platos),
  readLocalMenuCategories: vi.fn(async () => local.categories),
}));
vi.mock("../../../shared/lib/supabase", () => {
  const query = (table: string) => {
    const result = () =>
      Promise.resolve(
        cloud.error
          ? { data: null, error: cloud.error }
          : { data: table === "platos" ? cloudPlatos : cloudCategories, error: null }
      );
    const chain: Record<string, unknown> = {};
    for (const method of ["select", "eq", "or"]) chain[method] = () => chain;
    let orders = 0;
    chain.order = () => {
      orders += 1;
      return table === "menu_categories" && orders < 2 ? chain : result();
    };
    return chain;
  };
  return { supabase: { from: vi.fn(query) } };
});

import { loadCartaData } from "./dishCatalogOps";

describe("loadCartaData cloud fallback on desktop", () => {
  const syncCloudPlatos = vi.fn(async () => ({ ok: true as const }));

  beforeEach(() => {
    local.platos = [];
    local.categories = [];
    cloud.error = null;
    syncCloudPlatos.mockClear();
    vi.stubGlobal("window", { electronAPI: { syncCloudPlatos } });
    // Node's global navigator has no onLine; the loader treats that as offline.
    vi.stubGlobal("navigator", { onLine: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("seeds SQLite with the cloud dishes it had to read, so local writes can reference them", async () => {
    const data = await loadCartaData("t1", "s1");

    expect(data.platos).toEqual(cloudPlatos);
    expect(syncCloudPlatos).toHaveBeenCalledWith(cloudPlatos);
  });

  it("does not seed when the local mirror already has the dishes", async () => {
    local.platos = [{ ...cloudPlatos[0], id: "77" }];

    await loadCartaData("t1", "s1");

    expect(syncCloudPlatos).not.toHaveBeenCalled();
  });

  it("still returns the cloud dishes when seeding fails", async () => {
    syncCloudPlatos.mockRejectedValueOnce(new Error("store closed"));

    await expect(loadCartaData("t1", "s1")).resolves.toMatchObject({ platos: cloudPlatos });
  });

  it("does not seed on a failed cloud read", async () => {
    cloud.error = { message: "offline" };

    await loadCartaData("t1", "s1");

    expect(syncCloudPlatos).not.toHaveBeenCalled();
  });
});
