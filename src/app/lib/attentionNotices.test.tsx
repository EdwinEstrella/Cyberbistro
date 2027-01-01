import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { PendingOrder } from "../../features/pedidos/lib/pendingOrders";
import type { ServiceAlert } from "../../features/tables/lib/serviceAlerts";
import { AttentionToasts } from "../components/AttentionToasts";
import { buildAttentionNotices } from "./attentionNotices";

const NOW = Date.parse("2026-12-31T18:00:00Z");
const order = (id: string, numero: number) =>
  ({ order: { id, numero_pedido: numero }, items: [], overCreditLimit: false }) as unknown as PendingOrder;
const alert = (id: string, over: Partial<ServiceAlert> = {}): ServiceAlert => ({
  id,
  mesaNumero: 5,
  kind: "bill",
  createdAt: "2026-12-31T17:50:00Z",
  sucursalId: "s1",
  ...over,
});
const build = (over: Partial<Parameters<typeof buildAttentionNotices>[0]> = {}) =>
  buildAttentionNotices({
    orders: [order("o1", 7), order("o2", 8)],
    orderOnCardId: null,
    alerts: [alert("b1")],
    sucursalId: "s1",
    dismissedIds: new Set(),
    now: NOW,
    describeOrder: () => "Para llevar",
    ...over,
  });

describe("attention notices", () => {
  it("announces bills first, then new orders", () => {
    expect(build().map((n) => n.title)).toEqual(["Mesa 5 pide la cuenta", "Pedido nuevo #7", "Pedido nuevo #8"]);
  });

  it("does not repeat the order on the Venta card nor what was closed with the X", () => {
    expect(build({ orderOnCardId: "o1", dismissedIds: new Set(["b1"]) }).map((n) => n.id)).toEqual(["o2"]);
  });

  it("ignores waiter calls, other branches and requests from hours ago", () => {
    const alerts = [
      alert("w", { kind: "waiter" }),
      alert("other", { sucursalId: "s2" }),
      alert("old", { createdAt: "2026-12-31T10:00:00Z" }),
    ];
    expect(build({ orders: [], alerts })).toEqual([]);
  });

  it("renders a button to go there and an X for each notice", () => {
    const html = renderToStaticMarkup(
      <AttentionToasts notices={build()} besideCart onOpen={vi.fn()} onDismiss={vi.fn()} />
    );
    expect(html).toContain("Quitar aviso: Pedido nuevo #7");
    expect(html).toContain("Mesa 5 pide la cuenta");
    expect(html).toContain("bottom-4 right-4");
  });
});
