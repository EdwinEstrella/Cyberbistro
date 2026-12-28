import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), enqueueThermalPrint: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("./thermalPrint", () => ({ enqueueThermalPrint: mocks.enqueueThermalPrint }));

import { commitCheckout, isAtomicCheckoutAvailable } from "./checkoutCommit";

const invoice = { tenantId: "t1", tableName: "facturas", rowId: "f1", op: "insert", payload: { id: "f1", total: 500 }, deviceId: "d1" } as const;
const print = { id: "f1", label: "Invoice", print: vi.fn() };

describe("commitCheckout", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("sends the whole online sale in one call and prints only after it is saved", async () => {
    let release!: (value: unknown) => void;
    mocks.rpc.mockReturnValue(new Promise((resolve) => { release = resolve; }));
    const done = commitCheckout({
      writes: [
        invoice,
        { tenantId: "t1", tableName: "consumos", rowId: "c1", op: "update", payload: { estado: "pagado" }, deviceId: "d1" },
        { tenantId: "t1", tableName: "comandas", rowId: "cm1", op: "delete", deviceId: "d1" },
        { tenantId: "t1", tableName: "ecf_documents", rowId: "e1", op: "insert", payload: { status: "pending_offline" }, deviceId: "d1" },
        { tenantId: "t1", tableName: "fiscal_outbox", rowId: "o1", op: "insert", payload: { status: "pending_sync" }, deviceId: "d1" },
      ],
      prints: [print],
    });
    await Promise.resolve();
    expect(mocks.enqueueThermalPrint).not.toHaveBeenCalled();
    release({ data: { status: "committed" }, error: null });
    await done;
    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.rpc).toHaveBeenCalledWith("cloudix_commit_checkout", {
      p_tenant_id: "t1",
      p_writes: [
        { table: "facturas", op: "insert", id: "f1", payload: { id: "f1", total: 500 } },
        { table: "consumos", op: "update", id: "c1", payload: { estado: "pagado" } },
        { table: "comandas", op: "delete", id: "cm1", payload: null },
        { table: "ecf_documents", op: "insert", id: "e1", payload: { status: "queued" } },
        { table: "fiscal_outbox", op: "insert", id: "o1", payload: { status: "queued" } },
      ],
    });
    expect(mocks.enqueueThermalPrint).toHaveBeenCalledOnce();
  });

  it.each([
    ["CHECKOUT_ALREADY_PAID", "P0001", "already_paid"],
    ["CHECKOUT_ITEMS_CHANGED", "P0001", "items_changed"],
    ["CHECKOUT_NUMBER_TAKEN", "P0001", "number_taken"],
    ["function not found", "PGRST202", "not_deployed"],
    ["new row violates row-level security", "42501", "rejected"],
  ])("does not retry or print when the server answers %s", async (message, code, expected) => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message, code } });
    await expect(commitCheckout({ writes: [invoice], prints: [print] })).rejects.toMatchObject({ code: expected });
    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.enqueueThermalPrint).not.toHaveBeenCalled();
  });

  it("retries a lost response with the same invoice", async () => {
    vi.useFakeTimers();
    mocks.rpc
      .mockResolvedValueOnce({ data: null, error: { message: "TypeError: Failed to fetch", code: "" } })
      .mockResolvedValueOnce({ data: { status: "already_committed" }, error: null });
    const done = commitCheckout({ writes: [invoice], prints: [print] });
    await vi.runAllTimersAsync();
    await done;
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.rpc.mock.calls[1]).toEqual(mocks.rpc.mock.calls[0]);
    expect(mocks.enqueueThermalPrint).toHaveBeenCalledOnce();
  });

  it("reports an unconfirmed sale after three failed attempts", async () => {
    vi.useFakeTimers();
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "Failed to fetch" } });
    const done = expect(commitCheckout({ writes: [invoice], prints: [print] })).rejects.toMatchObject({ code: "unconfirmed" });
    await vi.runAllTimersAsync();
    await done;
    expect(mocks.rpc).toHaveBeenCalledTimes(3);
    expect(mocks.enqueueThermalPrint).not.toHaveBeenCalled();
  });

  it("uses one Desktop IPC command and never calls the server", async () => {
    const desktopCommit = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal("window", { electronAPI: { commitCheckout: desktopCommit } });
    await commitCheckout({ writes: [invoice], prints: [] });
    expect(desktopCommit).toHaveBeenCalledWith({ tenantId: "t1", writes: [invoice] });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("does not print or fall back when the Desktop transaction fails", async () => {
    vi.stubGlobal("window", { electronAPI: { commitCheckout: vi.fn().mockRejectedValue(new Error("atomic rollback")) } });
    await expect(commitCheckout({ writes: [invoice], prints: [print] })).rejects.toThrow("atomic rollback");
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.enqueueThermalPrint).not.toHaveBeenCalled();
  });

  it("detects whether the server has the checkout function", async () => {
    mocks.rpc.mockResolvedValueOnce({ error: { message: "CHECKOUT_INVALID", code: "22023" } });
    expect(await isAtomicCheckoutAvailable("t1")).toBe(true);
    mocks.rpc.mockResolvedValueOnce({ error: { message: "not found", code: "PGRST202" } });
    expect(await isAtomicCheckoutAvailable("t1")).toBe(false);
  });

  it("charges on the server from a Desktop in online mode", async () => {
    vi.stubGlobal("window", { electronAPI: { onlineMode: true } });
    mocks.rpc.mockResolvedValue({ data: { status: "committed" }, error: null });
    await commitCheckout({ writes: [invoice], prints: [print] });
    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.enqueueThermalPrint).toHaveBeenCalledOnce();
  });

  it("rejects mixed tenants on both runtimes", async () => {
    const mixed = [invoice, { ...invoice, tenantId: "t2", rowId: "f2" }];
    await expect(commitCheckout({ writes: mixed, prints: [] })).rejects.toThrow("exactly one tenant");
    const desktopCommit = vi.fn();
    vi.stubGlobal("window", { electronAPI: { commitCheckout: desktopCommit } });
    await expect(commitCheckout({ writes: mixed, prints: [] })).rejects.toThrow("exactly one tenant");
    expect(desktopCommit).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
});
