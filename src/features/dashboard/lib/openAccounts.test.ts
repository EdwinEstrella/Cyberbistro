import { describe, expect, it } from "vitest";
import { applyOpenAccounts } from "./openAccounts";

describe("applyOpenAccounts", () => {
  it("occupies tables with open dishes and frees the ones already charged", () => {
    const mesas = [
      { id: "1", numero: 1, estado: "libre" },
      { id: "2", numero: 2, estado: "ocupada", deuda_pendiente: 500, items_pendientes: 2 },
    ];
    const rows = [
      { mesa_numero: 1, subtotal: "250.00", estado: "enviado_cocina" },
      { mesa_numero: 1, subtotal: 30, estado: "entregado" },
      { mesa_numero: 2, subtotal: 500, estado: "pagado" },
      { mesa_numero: null, subtotal: 99, estado: "entregado" },
    ];
    expect(applyOpenAccounts(mesas, rows)).toEqual([
      { id: "1", numero: 1, estado: "ocupada", deuda_pendiente: 280, items_pendientes: 2 },
      { id: "2", numero: 2, estado: "libre", deuda_pendiente: 0, items_pendientes: 0 },
    ]);
  });
});
