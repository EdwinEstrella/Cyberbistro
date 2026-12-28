import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const server = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }));

vi.mock("./supabase", () => {
  // Minimal PostgREST: filters, ranges and the 1000 row limit per answer.
  const query = (rows: Array<Record<string, unknown>>) => ({
    eq: (column: string, value: unknown) => query(rows.filter((row) => row[column] === value)),
    order: () => query(rows),
    range: (from: number, to: number) => query(rows.slice(from, to + 1)),
    then: (resolve: (result: unknown) => unknown) => resolve({ data: rows.slice(0, 1000), error: null }),
  });
  return { supabase: { from: () => ({ select: () => query(server.rows) }) } };
});

import { getLocalFirstStatusSnapshot, readLocalMirror } from "./localFirst";

describe("Desktop in online mode with IndexedDB left behind by an older version", () => {
  const openDatabase = vi.fn(() => {
    throw new Error("the old local copy must not be opened");
  });

  beforeEach(() => {
    vi.stubGlobal("window", {
      electronAPI: { onlineMode: true },
      location: { protocol: "file:", port: "" },
    });
    vi.stubGlobal("indexedDB", { open: openDatabase });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    openDatabase.mockClear();
  });

  it("does not report a complete local copy", async () => {
    await expect(getLocalFirstStatusSnapshot("tenant-1")).resolves.toMatchObject({ status: "idle" });
    expect(openDatabase).not.toHaveBeenCalled();
  });

  it("reads the open cycle from the server", async () => {
    server.rows = [{ id: "cycle-193", tenant_id: "tenant-1", closed_at: null }];
    await expect(readLocalMirror("tenant-1", "cierres_operativos")).resolves.toEqual(server.rows);
    expect(openDatabase).not.toHaveBeenCalled();
  });

  it("reads past the server limit of 1000 rows", async () => {
    server.rows = Array.from({ length: 2300 }, (_, i) => ({ id: `r${i}`, tenant_id: "tenant-1" }));
    const rows = await readLocalMirror<{ id: string }>("tenant-1", "inventario_movimientos");
    expect(new Set(rows.map((row) => row.id)).size).toBe(2300);
  });

  it("asks the server only for the requested invoice", async () => {
    server.rows = [
      { id: "d1", tenant_id: "tenant-1", factura_id: "f1" },
      { id: "d2", tenant_id: "tenant-1", factura_id: "f2" },
    ];
    await expect(readLocalMirror("tenant-1", "ecf_documents", { factura_id: "f2" })).resolves.toEqual([server.rows[1]]);
  });
});
