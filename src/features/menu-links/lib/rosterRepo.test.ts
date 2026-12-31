import { beforeEach, describe, expect, it, vi } from "vitest";

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("../../../shared/lib/supabase", () => ({ supabase: { from } }));

import { bulkInsertLinkEmployees } from "./rosterRepo";

describe("bulkInsertLinkEmployees", () => {
  const upsert = vi.fn();
  const eq = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    upsert.mockImplementation((rows: unknown[]) => ({
      select: async () => ({ data: rows.map(() => ({ id: "x" })), error: null }),
    }));
    eq.mockResolvedValue({ data: [{ id: "laura", full_name: "Laura Santos", document_id: "00000000011" }], error: null });
    from.mockReturnValue({ select: () => ({ eq }), upsert });
  });

  it("adds the new ones and updates who is already listed, without losing the document", async () => {
    const result = await bulkInsertLinkEmployees("t", "l", [
      { fullName: " laura santos ", documentId: null },
      { fullName: "Pedro Núñez", documentId: "00000000022" },
    ]);

    expect(result).toEqual({ insertedCount: 2 });
    const [rows, options] = upsert.mock.calls[0];
    // PostgREST only accepts column names here, never expressions such as lower(full_name).
    expect(options).toEqual({ onConflict: "id" });
    expect(rows[0]).toMatchObject({ id: "laura", document_id: "00000000011", active: true });
    expect(rows[1]).toMatchObject({ full_name: "Pedro Núñez", document_id: "00000000022" });
    expect(rows[1].id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("does not write anything when the list cannot be read", async () => {
    eq.mockResolvedValue({ data: null, error: { message: "boom" } });
    await expect(bulkInsertLinkEmployees("t", "l", [{ fullName: "Ana Paz", documentId: null }])).rejects.toThrow();
    expect(upsert).not.toHaveBeenCalled();
  });
});
