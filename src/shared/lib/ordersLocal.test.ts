import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readLocalConsumos, saveLocalCocinaEstado, saveLocalConsumo, saveLocalConsumos } from "./ordersLocal";

const mocks = vi.hoisted(() => ({
  supabaseFrom: vi.fn(),
}));

vi.mock("./supabase", () => ({
  supabase: {
    from: mocks.supabaseFrom,
  },
}));

describe("ordersLocal consumos.opciones passthrough", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("round-trips opciones through desktop electronAPI and normalizes missing/string values", async () => {
    const saved: Array<Record<string, unknown>> = [];
    const snapshot = [{ group_id: "g1", group_name: "Carne", option_id: "o1", option_name: "Res", extra_price: 50, quantity: 1 }];

    vi.stubGlobal("window", {
      electronAPI: {
        saveConsumo: vi.fn(async (payload: Record<string, unknown>) => {
          saved.push(payload);
          return { ok: true };
        }),
        listConsumos: vi.fn(async () => ({
          ok: true,
          data: [
            { id: "c1", opciones: JSON.stringify(snapshot) },
            { id: "c2", opciones: snapshot },
            { id: "c3" },
          ],
        })),
      },
    });

    await saveLocalConsumo("t1", { id: "c1", opciones: snapshot });
    await saveLocalConsumo("t1", { id: "c1", estado: "pagado" });

    expect(saved[0]).toEqual({ id: "c1", tenant_id: "t1", opciones: snapshot });
    expect(saved[1]).toEqual({ id: "c1", tenant_id: "t1", estado: "pagado" });
    expect("opciones" in saved[1]).toBe(false);

    const rows = await readLocalConsumos("t1");
    expect(rows.map((r) => r.opciones)).toEqual([snapshot, snapshot, null]);
  });

  it("round-trips opciones through web supabase path without clobbering partial updates", async () => {
    vi.stubGlobal("window", {});
    const upserts: Array<Array<Record<string, unknown>>> = [];
    const updates: Array<Record<string, unknown>> = [];
    const snapshot = [{ group_id: "g1", group_name: "Carne", option_id: "o1", option_name: "Res", extra_price: 50, quantity: 1 }];

    mocks.supabaseFrom.mockReturnValue({
      upsert: async (rows: Array<Record<string, unknown>>) => {
        upserts.push(rows);
        return { error: null };
      },
      update: (row: Record<string, unknown>) => {
        updates.push(row);
        return { eq: () => ({ eq: async () => ({ error: null }) }) };
      },
      select: () => ({
        eq: () => ({
          order: async () => ({
            data: [
              { id: "c1", opciones: snapshot },
              { id: "c2", opciones: null },
            ],
          }),
        }),
      }),
    });

    await saveLocalConsumo("t1", { id: "c1", nombre: "Tacos", opciones: JSON.stringify(snapshot) });
    await saveLocalConsumo("t1", { id: "c1", estado: "entregado" });

    expect(upserts).toEqual([[{ id: "c1", tenant_id: "t1", nombre: "Tacos", opciones: snapshot }]]);
    // Marking as delivered sends a partial row, which the server only accepts as an update.
    expect(updates).toEqual([{ id: "c1", tenant_id: "t1", estado: "entregado" }]);

    const rows = await readLocalConsumos("t1");
    expect(rows.map((r) => r.opciones)).toEqual([snapshot, null]);
  });
});

describe("saveLocalConsumos online", () => {
  beforeEach(() => void vi.stubGlobal("window", {}));
  afterEach(() => void vi.unstubAllGlobals());

  it("sends the whole order in one request", async () => {
    const upsert = vi.fn(async () => ({ error: null }));
    mocks.supabaseFrom.mockReturnValue({ upsert });
    await saveLocalConsumos("t1", [{ id: "a", nombre: "Tacos" }, { id: "b", nombre: "Jugo" }]);
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledWith(
      [
        { id: "a", nombre: "Tacos", tenant_id: "t1", opciones: null },
        { id: "b", nombre: "Jugo", tenant_id: "t1", opciones: null },
      ],
      { onConflict: "id" }
    );
  });

  it("reports dishes that were not saved instead of continuing as if they were", async () => {
    mocks.supabaseFrom.mockReturnValue({ upsert: async () => ({ error: { message: "sin red" } }) });
    await expect(saveLocalConsumos("t1", [{ id: "a", nombre: "Tacos" }])).rejects.toThrow("sin red");
  });
});

describe("saveLocalCocinaEstado without the SQLite bridge", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function stubKitchen(existing: Array<{ id: string }>) {
    vi.stubGlobal("window", {});
    const update = vi.fn(() => ({ eq: () => ({ eq: () => ({ select: async () => ({ data: existing, error: null }) }) }) }));
    const insert = vi.fn(async () => ({ error: null }));
    mocks.supabaseFrom.mockReturnValue({ update, insert });
    return { update, insert };
  }

  it("updates the existing row using the server's column", async () => {
    const { update, insert } = stubKitchen([{ id: "k1" }]);
    await saveLocalCocinaEstado("t1", "b1", false);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ activa: false }));
    expect(insert).not.toHaveBeenCalled();
  });

  it("creates the row the first time", async () => {
    const { insert } = stubKitchen([]);
    await saveLocalCocinaEstado("t1", "b1", false);
    expect(insert).toHaveBeenCalledWith([{ tenant_id: "t1", sucursal_id: "b1", activa: false }]);
  });
});
