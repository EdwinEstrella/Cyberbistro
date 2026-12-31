import { beforeEach, describe, expect, it, vi } from "vitest";
import { cancelAcceptedOrder, cancelDigitalOrderItem, getCancelOrderWarning, rejectDigitalOrder } from "./cancelDigitalOrder";
import type { DigitalOrder, DigitalOrderItem } from "./pedidosTypes";

const m = vi.hoisted(() => ({ rpc: vi.fn(), updates: [] as [string, any][], deletes: 0, claimed: { id: "o1" } as unknown }));
vi.mock("../../../shared/lib/supabase", () => ({
  supabase: {
    rpc: m.rpc,
    from: (table: string) => {
      const answer = async () => ({ data: table === "comandas" ? { id: "c1", notas: "x" } : m.claimed, error: null });
      const chain: any = { then: (a: any, b: any) => answer().then(a, b), maybeSingle: answer };
      for (const k of ["select", "eq", "order", "limit", "ilike"]) chain[k] = () => chain;
      chain.update = (payload: unknown) => (m.updates.push([table, payload]), chain);
      chain.delete = () => (m.deletes++, chain);
      return chain;
    },
  },
}));

const order = { id: "o1", tenant_id: "t1", status: "accepted", order_type: "takeout", comanda_id: "c1", customer_name: "Ana", numero_pedido: 7, mesa_numero: null } as DigitalOrder;
const item = (id: string, parent: string | null = null, status = "active") =>
  ({ id, order_id: "o1", name_snapshot: id, parent_item_id: parent, status, subtotal: 1, quantity: 1 }) as DigitalOrderItem;

describe("cancelDigitalOrder", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.updates.length = 0;
    m.deletes = 0;
    m.claimed = { id: "o1" };
  });

  it("rejects by status and never deletes, so it also works for cashiers", async () => {
    expect(await rejectDigitalOrder(order, "s1")).toEqual({ ok: true });
    expect(m.updates[0]).toEqual(["digital_orders", expect.objectContaining({ status: "rejected" })]);
    expect(m.deletes).toBe(0);
  });

  it("does not tell the kitchen about the delivery fee", async () => {
    m.rpc.mockResolvedValue({ data: { order_status: "accepted" }, error: null });
    expect(await cancelDigitalOrderItem(order, { ...item("Envío: Centro"), kind: "delivery_fee" })).toEqual({ ok: true });
    expect(m.updates).toEqual([]);
  });

  it("stops at the last dish: the database closes the fee with it", async () => {
    m.rpc.mockResolvedValue({ data: { order_status: "rejected" }, error: null });
    expect(await cancelAcceptedOrder(order, [item("Burger"), { ...item("Envío"), kind: "delivery_fee" }])).toEqual({ ok: true });
    expect(m.rpc).toHaveBeenCalledTimes(1);
  });

  it("reports an order somebody else already handled", async () => {
    m.claimed = null;
    expect(await rejectDigitalOrder(order, "s1")).toMatchObject({ ok: false });
  });

  it("cancels each active dish once, leaving its extras to the database", async () => {
    m.rpc
      .mockResolvedValueOnce({ data: { order_status: "accepted" }, error: null })
      .mockResolvedValueOnce({ data: { order_status: "rejected" }, error: null });
    const items = [item("a"), item("a-extra", "a"), item("b"), item("c", null, "cancelled")];
    expect(await cancelAcceptedOrder(order, items)).toEqual({ ok: true });
    expect(m.rpc.mock.calls.map(([, args]) => args.p_item_id)).toEqual(["a", "b"]);
    expect(m.updates[0][1].notas).toContain("CANCELADO: PEDIDO COMPLETO");
  });

  it("says so when only part of the order could be cancelled", async () => {
    m.rpc
      .mockResolvedValueOnce({ data: { order_status: "accepted" }, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: "PAYMENT_EXCEEDS_TOTAL" } });
    const result = await cancelAcceptedOrder(order, [item("a"), item("b")]);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("Solo se canceló una parte (a)") });
  });

  it("warns that a table keeps its dishes", () => {
    expect(getCancelOrderWarning({ ...order, order_type: "in_store", mesa_numero: 4 })).toContain("mesa 4");
  });
});
