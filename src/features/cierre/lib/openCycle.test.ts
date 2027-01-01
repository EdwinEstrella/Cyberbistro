import { beforeEach, describe, expect, it, vi } from "vitest";
import { CYCLE_UNKNOWN_MESSAGE, NO_OPEN_CYCLE_MESSAGE, hasOpenCycle, tableOrderBlockedReason } from "./openCycle";

const m = vi.hoisted(() => ({
  status: "online",
  local: [] as Record<string, unknown>[],
  cloud: { data: [] as Record<string, unknown>[] | null, error: null as { message: string } | null },
}));
vi.mock("../../../shared/lib/localFirst", () => ({ getLocalFirstStatusSnapshot: async () => ({ status: m.status }) }));
vi.mock("./cierresLocal", () => ({ readLocalCierres: async () => m.local }));
vi.mock("../../../shared/lib/supabase", () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ is: async () => m.cloud }) }) }) },
}));

describe("tableOrderBlockedReason", () => {
  beforeEach(() => {
    m.status = "online";
    m.local = [];
    m.cloud = { data: [], error: null };
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("lets the order through with an open cycle in the branch", async () => {
    m.cloud.data = [{ id: "c1", sucursal_id: "s1" }];
    expect(await tableOrderBlockedReason("t1", "s1")).toBeNull();
  });

  it("refuses the order without an open cycle, or with one only in another branch", async () => {
    expect(await tableOrderBlockedReason("t1", "s1")).toBe(NO_OPEN_CYCLE_MESSAGE);
    m.cloud.data = [{ id: "c2", sucursal_id: "s2" }];
    expect(await tableOrderBlockedReason("t1", "s1")).toBe(NO_OPEN_CYCLE_MESSAGE);
  });

  it("does not call the register closed when it could not be read", async () => {
    m.cloud = { data: null, error: { message: "offline" } };
    expect(await tableOrderBlockedReason("t1", "s1")).toBe(CYCLE_UNKNOWN_MESSAGE);
    expect(await hasOpenCycle("t1", "s1")).toBe(false);
  });

  it("reads the local copy on a computer that still works from it", async () => {
    m.status = "history_complete";
    m.local = [{ id: "c1", sucursal_id: "s1", closed_at: "2026-12-30" }];
    expect(await tableOrderBlockedReason("t1", "s1")).toBe(NO_OPEN_CYCLE_MESSAGE);
    m.local.push({ id: "c2", sucursal_id: "s1", closed_at: null });
    expect(await tableOrderBlockedReason("t1", "s1")).toBeNull();
  });
});
