import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mirror = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }));

vi.mock("../../../shared/lib/localFirst", () => ({
  // On desktop the platos "mirror" is a cloud read: SQLite is the only local store.
  readLocalMirror: vi.fn(async () => mirror.rows),
  shouldReadLocalFirst: vi.fn(async () => true),
}));

import { readLocalPlatos } from "./catalogLocal";

const cloudDish = { id: 77, tenant_id: "t1", nombre: "Burger", precio: 550, categoria: "Fuertes", disponible: true, va_a_cocina: true };
const localDish = { id: "10", tenant_id: "t1", nombre: "Pizza", precio: 450, categoria: "Pizzas", disponible: 1, va_a_cocina: 1 };

describe("readLocalPlatos on desktop", () => {
  const syncCloudPlatos = vi.fn(async () => ({ ok: true as const }));
  let sqlitePlatos: Array<Record<string, unknown>> = [];

  beforeEach(() => {
    mirror.rows = [];
    sqlitePlatos = [];
    syncCloudPlatos.mockClear();
    vi.stubGlobal("window", {
      electronAPI: {
        listCatalog: async () => ({ ok: true, data: { platos: sqlitePlatos, menuCategories: [] } }),
        syncCloudPlatos,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("seeds SQLite with dishes that only came from the cloud, so local writes can reference them", async () => {
    sqlitePlatos = [localDish];
    mirror.rows = [cloudDish, { ...localDish, nombre: "Pizza (cloud copy)" }];

    const rows = await readLocalPlatos("t1");

    expect(rows.map((r) => String(r.id)).sort()).toEqual(["10", "77"]);
    expect(syncCloudPlatos).toHaveBeenCalledTimes(1);
    expect(syncCloudPlatos).toHaveBeenCalledWith([cloudDish]);
  });

  it("does not seed when every dish is already in SQLite", async () => {
    sqlitePlatos = [localDish];
    mirror.rows = [{ ...localDish }];

    await readLocalPlatos("t1");

    expect(syncCloudPlatos).not.toHaveBeenCalled();
  });

  it("still returns the cloud dishes when seeding fails", async () => {
    mirror.rows = [cloudDish];
    syncCloudPlatos.mockRejectedValueOnce(new Error("store closed"));

    const rows = await readLocalPlatos("t1");

    expect(rows.map((r) => String(r.id))).toEqual(["77"]);
  });

  it("does not seed without the SQLite bridge (web)", async () => {
    vi.stubGlobal("window", { electronAPI: undefined });
    mirror.rows = [cloudDish];

    const rows = await readLocalPlatos("t1");

    expect(rows.map((r) => String(r.id))).toEqual(["77"]);
    expect(syncCloudPlatos).not.toHaveBeenCalled();
  });
});
