import { describe, expect, it } from "vitest";
import { buildCreditSaleWrites, type CreditSaleInput } from "./creditSale";

const base: CreditSaleInput = {
  tenantId: "t1", sucursalId: "s1", facturaId: "f1", customerId: "c1", total: 650, initialPayment: 0,
  cycleId: null, nowIso: "2026-12-31T12:00:00.000Z", observacion: "Venta", deviceId: "d1",
};

describe("buildCreditSaleWrites", () => {
  it("creates only the debt, due in 30 days, when nothing is paid", () => {
    const writes = buildCreditSaleWrites(base);
    expect(writes.map((w) => w.tableName)).toEqual(["cuentas_cobrar"]);
    expect(writes[0].payload).toMatchObject({ factura_id: "f1", customer_id: "c1", monto_total: 650, monto_pagado: 0 });
    expect(String(writes[0].payload?.fecha_vencimiento).slice(0, 10)).toBe("2027-01-30");
  });

  it("records the down payment as a cash collection of the open cycle", () => {
    const [debt, payment] = buildCreditSaleWrites({ ...base, initialPayment: 200, cycleId: "cy1" });
    expect(debt.payload).toMatchObject({ monto_pagado: 200 });
    expect(payment.tableName).toBe("cxc_pagos");
    expect(payment.payload).toMatchObject({ cuenta_cobrar_id: debt.rowId, monto: 200, metodo_pago: "efectivo", cycle_id: "cy1" });
  });

  it("refuses a down payment that no drawer would receive", () => {
    expect(() => buildCreditSaleWrites({ ...base, initialPayment: 200 })).toThrow(/caja abierta/);
  });
});
