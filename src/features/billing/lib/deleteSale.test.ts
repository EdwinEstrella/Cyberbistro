import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
const db: { tables: Record<string, Row[]>; log: string[]; fail: Record<string, string>; hideFacturaDelete: boolean } = {
  tables: {}, log: [], fail: {}, hideFacturaDelete: false,
};

vi.mock("../../../shared/lib/supabase", () => ({
  supabase: {
    from(table: string) {
      const filters: Array<(row: Row) => boolean> = [];
      let op = "select";
      const query = {
        select: () => query,
        delete: () => { op = "delete"; return query; },
        eq: (column: string, value: unknown) => { filters.push((row) => row[column] === value); return query; },
        in: (column: string, values: unknown[]) => { filters.push((row) => values.includes(row[column])); return query; },
        then(resolve: (result: unknown) => void) {
          const key = `${op}:${table}`;
          db.log.push(key);
          if (db.fail[key]) return resolve({ data: null, error: { message: db.fail[key] } });
          let rows = db.tables[table].filter((row) => filters.every((matches) => matches(row)));
          if (op === "delete") {
            if (table === "facturas" && db.hideFacturaDelete) rows = [];
            db.tables[table] = db.tables[table].filter((row) => !rows.includes(row));
          }
          resolve({ data: rows, error: null });
        },
      };
      return query;
    },
  },
}));

import { DEBT_WITH_PAYMENTS_MESSAGE, deleteSale } from "./invoiceDeletion";

beforeEach(() => {
  db.log = [];
  db.fail = {};
  db.hideFacturaDelete = false;
  db.tables = {
    facturas: [{ id: "f1", tenant_id: "t1" }, { id: "f2", tenant_id: "t1" }],
    consumos: [{ id: "c1", tenant_id: "t1", factura_id: "f1" }, { id: "c2", tenant_id: "t1", factura_id: "f2" }],
    cuentas_cobrar: [{ id: "d1", tenant_id: "t1", factura_id: "f1", monto_pagado: 0 }],
  };
});

describe("deleteSale", () => {
  it("deletes the invoice, its lines and the unpaid debt, and nothing of other sales", async () => {
    await deleteSale("t1", "f1");
    expect(db.tables.facturas.map((row) => row.id)).toEqual(["f2"]);
    expect(db.tables.consumos.map((row) => row.id)).toEqual(["c2"]);
    expect(db.tables.cuentas_cobrar).toEqual([]);
  });

  it("refuses a credit sale the customer already paid part of", async () => {
    db.tables.cuentas_cobrar[0].monto_pagado = 150;
    await expect(deleteSale("t1", "f1")).rejects.toThrow(DEBT_WITH_PAYMENTS_MESSAGE);
    expect(db.log.some((entry) => entry.startsWith("delete"))).toBe(false);
  });

  it("touches nothing else when the server refuses to delete the invoice", async () => {
    db.fail["delete:facturas"] = "violates foreign key";
    await expect(deleteSale("t1", "f1")).rejects.toThrow("violates foreign key");
    expect(db.tables.consumos).toHaveLength(2);
    expect(db.tables.cuentas_cobrar).toHaveLength(1);
  });

  it("does not report success when permissions hide the invoice", async () => {
    db.hideFacturaDelete = true;
    await expect(deleteSale("t1", "f1")).rejects.toThrow("Solo un administrador");
    expect(db.tables.consumos).toHaveLength(2);
  });
});
