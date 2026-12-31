import { beforeEach, describe, expect, it, vi } from "vitest";
import { acceptDigitalOrder } from "./acceptDigitalOrder";
import type { DigitalOrder, DigitalOrderItem } from "./pedidosTypes";

const m = vi.hoisted(() => ({
  calls: [] as { table: string; op: string; payload?: any }[],
  results: {} as Record<string, { data?: unknown; error?: { message: string } | null }>,
  rpc: vi.fn(),
  printKitchenComanda: vi.fn(),
  printDispatchSlip: vi.fn(),
  blocked: vi.fn(),
}));

vi.mock("../../../shared/lib/supabase", () => ({
  supabase: {
    rpc: m.rpc,
    from: (table: string) => {
      let key = "";
      const answer = () => Promise.resolve({ data: null, error: null, ...m.results[key] });
      const start = (op: string) => (payload?: unknown) => {
        key = `${table}.${op}`;
        m.calls.push({ table, op, payload });
        return chain;
      };
      const chain: any = {
        insert: start("insert"),
        update: start("update"),
        delete: start("delete"),
        eq: () => chain,
        select: () => chain,
        single: answer,
        maybeSingle: answer,
        then: (ok: any, ko: any) => answer().then(ok, ko),
      };
      return chain;
    },
  },
}));
vi.mock("../../cierre/lib/openCycle", () => ({ tableOrderBlockedReason: m.blocked }));
vi.mock("../../dashboard/lib/printKitchenComanda", () => ({ printKitchenComanda: m.printKitchenComanda }));
vi.mock("../../../shared/lib/dispatchSlip", () => ({ printDispatchSlip: m.printDispatchSlip }));

const order = {
  id: "o1", tenant_id: "t1", customer_name: "Ana", customer_phone: null, notes: null, status: "pending",
  total: 250, created_at: "2026-12-30T12:00:00Z", order_type: "takeout", mesa_numero: null, numero_pedido: 7,
  sucursal_id: "s1", menu_link_id: null, employee_name: null,
} as DigitalOrder;
const line = (id: string, status = "active", order_id = "o1") =>
  ({ id, order_id, plato_id: 1, name_snapshot: id, price_snapshot: 250, quantity: 1, subtotal: 250, status, parent_item_id: null }) as DigitalOrderItem;
const run = (over: Partial<DigitalOrder> = {}, kitchenEnabled = true) =>
  acceptDigitalOrder({
    order: { ...order, ...over },
    items: [line("Almuerzo"), line("Cancelado", "cancelled"), line("De otro", "active", "o2")],
    tenantId: "t1", sucursalId: "s1", kitchenEnabled,
  });

describe("acceptDigitalOrder", () => {
  beforeEach(() => {
    m.calls.length = 0;
    vi.clearAllMocks();
    m.rpc.mockResolvedValue({ error: null });
    m.blocked.mockResolvedValue(null);
    m.printKitchenComanda.mockResolvedValue(undefined);
    m.printDispatchSlip.mockResolvedValue(null);
    m.results = {
      "digital_orders.update": { data: { id: "o1" } },
      "comandas.insert": { data: { id: "c1", numero_comanda: 9 } },
    };
  });

  it("leaves a table order pending while the register is closed", async () => {
    m.blocked.mockResolvedValue("caja cerrada");
    expect(await run({ order_type: "in_store", mesa_numero: 4 })).toEqual({ ok: false, message: "caja cerrada" });
    expect(m.calls).toEqual([]);
    expect(m.printKitchenComanda).not.toHaveBeenCalled();
  });

  it("creates the comanda and prints that same row once", async () => {
    expect(await run()).toMatchObject({ ok: true, comandaId: "c1" });
    expect(m.printKitchenComanda).toHaveBeenCalledTimes(1);
    expect(m.printKitchenComanda).toHaveBeenCalledWith("t1", { id: "c1", numero_comanda: 9 });
    expect(m.printDispatchSlip).not.toHaveBeenCalled();
    const comanda = m.calls.find((c) => c.table === "comandas")!.payload;
    expect(comanda.items.map((i: { nombre: string }) => i.nombre)).toEqual(["Almuerzo"]);
  });

  it("neither creates nor prints when another register already took the order", async () => {
    m.results["digital_orders.update"] = { data: null };
    expect(await run()).toEqual({ ok: false, message: "Este pedido ya fue procesado por otra persona." });
    expect(m.calls.some((c) => c.table === "comandas")).toBe(false);
    expect(m.printKitchenComanda).not.toHaveBeenCalled();
  });

  it("prints the register slip instead when the business has no kitchen", async () => {
    expect(await run({}, false)).toMatchObject({ ok: true, comandaId: null });
    expect(m.printDispatchSlip).toHaveBeenCalledTimes(1);
    expect(m.printKitchenComanda).not.toHaveBeenCalled();
  });

  it("returns the order to pending and prints nothing when the comanda fails", async () => {
    m.results["comandas.insert"] = { error: { message: "boom" } };
    expect(await run()).toEqual({ ok: false, message: "boom" });
    expect(m.calls.filter((c) => c.table === "digital_orders").pop()?.payload.status).toBe("pending");
    expect(m.printKitchenComanda).not.toHaveBeenCalled();
  });

  it("removes the comanda and prints nothing when the table account fails", async () => {
    m.results["consumos.insert"] = { error: { message: "sin consumos" } };
    expect(await run({ order_type: "in_store", mesa_numero: 3 })).toEqual({ ok: false, message: "sin consumos" });
    expect(m.calls.some((c) => c.table === "comandas" && c.op === "delete")).toBe(true);
    expect(m.printKitchenComanda).not.toHaveBeenCalled();
  });

  it("charges company orders through the RPC, without consumos, and prints", async () => {
    expect(await run({ order_type: "company" })).toMatchObject({ ok: true });
    expect(m.rpc).toHaveBeenCalledWith("accept_company_digital_order", { p_order_id: "o1" });
    expect(m.calls.some((c) => c.table === "consumos")).toBe(false);
    expect(m.printKitchenComanda).toHaveBeenCalledTimes(1);
  });

  it("still accepts the order when the printer fails", async () => {
    m.printKitchenComanda.mockRejectedValue(new Error("sin papel"));
    expect(await run()).toMatchObject({ ok: true, comandaId: "c1" });
  });
});
