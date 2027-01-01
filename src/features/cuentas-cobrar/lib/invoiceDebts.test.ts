import { describe, expect, it } from "vitest";
import { groupDebtsByInvoice, groupPayments, splitPayment, type DebtRow } from "./invoiceDebts";

const debt = (id: string, over: Partial<DebtRow> = {}): DebtRow => ({
  id,
  tenant_id: "t",
  sucursal_id: null,
  factura_id: "f1",
  customer_id: "c",
  monto_total: 100,
  monto_pagado: 0,
  fecha_emision: `2026-12-0${id}T12:00:00Z`,
  fecha_vencimiento: `2027-01-0${id}T12:00:00Z`,
  estado: "pendiente",
  observacion: null,
  ...over,
});

describe("groupDebtsByInvoice", () => {
  it("shows the orders of one invoice as one debt", () => {
    const [row, ...rest] = groupDebtsByInvoice([debt("2", { monto_total: 0.2 }), debt("1", { monto_total: 0.1 })]);
    expect(rest).toEqual([]);
    expect(row).toMatchObject({ monto_total: 0.3, monto_pagado: 0, estado: "pendiente" });
    expect(row.fecha_vencimiento).toBe("2027-01-01T12:00:00Z");
    expect(row.partes).toHaveLength(2);
  });

  it("is partial until every order is paid", () => {
    const paid = debt("1", { monto_pagado: 100, estado: "pagada" });
    expect(groupDebtsByInvoice([paid, debt("2")])[0].estado).toBe("parcial");
    expect(groupDebtsByInvoice([paid, { ...paid, id: "2" }])[0].estado).toBe("pagada");
  });

  it("keeps debts without an invoice apart and drops cancelled ones", () => {
    const rows = [debt("1", { factura_id: null }), debt("2", { factura_id: null }), debt("3", { estado: "anulada" })];
    expect(groupDebtsByInvoice(rows).map((r) => r.id)).toEqual(["1", "2"]);
  });
});

describe("splitPayment", () => {
  it("pays the oldest debts first and adds up exactly", () => {
    const parts = splitPayment([debt("2"), debt("1", { monto_pagado: 30 }), debt("3")], 150.55);
    expect(parts).toEqual([
      { cuentaCobrarId: "1", monto: 70 },
      { cuentaCobrarId: "2", monto: 80.55 },
    ]);
  });

  it("refuses more than what is owed, and zero", () => {
    expect(() => splitPayment([debt("1")], 100.01)).toThrow(/excede/);
    expect(() => splitPayment([debt("1")], 0)).toThrow(/mayor a cero/);
  });
});

describe("groupPayments", () => {
  it("joins the pieces of one payment and leaves the others alone", () => {
    const base = { fecha_pago: "2026-12-31T10:00:00Z", metodo_pago: "transferencia" };
    const rows = [
      { ...base, cuenta_cobrar_id: "1", monto: 70 },
      { ...base, cuenta_cobrar_id: "2", monto: 80.55 },
      { ...base, cuenta_cobrar_id: "9", monto: 5 },
    ];
    expect(groupPayments(rows, (id) => (id === "9" ? null : "f1")).map((r) => r.monto)).toEqual([150.55, 5]);
  });
});
