import { describe, expect, it } from "vitest";
import { createUnsignedEcfXml } from "../worker/fiscal/mapper";
import type { FiscalWorkerSnapshot } from "../worker/fiscal/types";

const NOW = new Date("2026-12-07T14:30:00.000Z");

function e31Snapshot(overrides: {
  subtotal: number;
  itbis: number;
  propina?: number;
  total: number;
}): FiscalWorkerSnapshot {
  return {
    ecf_secuencias_rangos: {
      E31: { start: 1, end: 100, vence: "31-12-2027" },
    },
    invoicePayload: {
      factura: {
        created_at: "2026-12-07T10:00:00.000Z",
        ncf: "E310000000032",
        cliente_rnc: "430355879",
        cliente_nombre: "ASONADEDI RD",
        subtotal: overrides.subtotal,
        itbis: overrides.itbis,
        ...(overrides.propina !== undefined ? { propina: overrides.propina } : {}),
        total: overrides.total,
      },
      tenant: {
        rnc: "133488485",
        nombre_negocio: "SALPIMENTAO RESTAURANT CAFE & GRILL SRL",
        direccion: "AVE. ISABEL AGUIAR NO. 269",
        ecf_issuer_actividad_economica: "5610",
        ecf_issuer_correo_emisor: "x@y.com",
      },
      items: [
        {
          plato_id: 1,
          nombre: "ALMUERZO",
          cantidad: 1,
          precio_unitario: overrides.subtotal,
          subtotal: overrides.subtotal,
          itbis: overrides.itbis,
        },
      ],
      payments: [{ payment_method: "efectivo", amount: overrides.total }],
    },
  } as unknown as FiscalWorkerSnapshot;
}

describe("DGII e-CF propina legal (additional tax 001)", () => {
  it("declares propina as additional tax 001 and keeps MontoTotal inclusive (factura 7473 numbers)", () => {
    const xml = createUnsignedEcfXml(
      e31Snapshot({ subtotal: 675, itbis: 121.5, propina: 67.5, total: 864 }),
      NOW,
    );

    // MontoImpuestoAdicional holds the sum of additional taxes.
    expect(xml).toContain("<MontoImpuestoAdicional>67.50</MontoImpuestoAdicional>");

    // The ImpuestosAdicionales table carries code 001 (propina legal), rate 10, amount in
    // OtrosImpuestosAdicionales (the amount field for codes 001-005).
    expect(xml).toContain("<ImpuestosAdicionales>");
    expect(xml).toContain("<ImpuestoAdicional>");
    expect(xml).toContain("<TipoImpuesto>001</TipoImpuesto>");
    expect(xml).toContain("<TasaImpuestoAdicional>10</TasaImpuestoAdicional>");
    expect(xml).toContain("<OtrosImpuestosAdicionales>67.50</OtrosImpuestosAdicionales>");

    // MontoTotal = MontoGravadoTotal + TotalITBIS + MontoImpuestoAdicional = 675 + 121.50 + 67.50.
    expect(xml).toContain("<MontoTotal>864.00</MontoTotal>");

    // DGII XSD order inside Totales: MontoImpuestoAdicional -> ImpuestosAdicionales -> MontoTotal.
    const iMonto = xml.indexOf("<MontoImpuestoAdicional>");
    const iTable = xml.indexOf("<ImpuestosAdicionales>");
    const iTotal = xml.indexOf("<MontoTotal>");
    expect(iMonto).toBeGreaterThan(-1);
    expect(iMonto).toBeLessThan(iTable);
    expect(iTable).toBeLessThan(iTotal);

    // Single FechaHoraFirma (unsigned doc is otherwise well-formed).
    expect((xml.match(/<FechaHoraFirma>/g) || []).length).toBe(1);
  });

  it("tags every billed line with additional tax 001 so the detail matches the header (DGII 11094)", () => {
    const snapshot = e31Snapshot({ subtotal: 675, itbis: 121.5, propina: 67.5, total: 864 });
    const payload = (snapshot as unknown as { invoicePayload: { items: unknown[] } }).invoicePayload;
    payload.items = [
      { plato_id: 1, nombre: "CHURRASCO", cantidad: 1, precio_unitario: 475, subtotal: 475, itbis: 85.5 },
      { plato_id: 2, nombre: "JUGO", cantidad: 2, precio_unitario: 100, subtotal: 200, itbis: 36 },
      { plato_id: 3, nombre: "ARROZ (acompañante)", cantidad: 1, precio_unitario: 0, subtotal: 0, itbis: 0 },
    ];

    const xml = createUnsignedEcfXml(snapshot, NOW);
    const items = xml.match(/<Item>[\s\S]*?<\/Item>/g) || [];
    expect(items).toHaveLength(3);

    for (const item of items.slice(0, 2)) {
      // The serializer pretty-prints, so compare structure with inter-tag whitespace removed.
      expect(item.replace(/>\s+</g, "><")).toContain(
        "<TablaImpuestoAdicional><ImpuestoAdicional><TipoImpuesto>001</TipoImpuesto></ImpuestoAdicional></TablaImpuestoAdicional><MontoItem>",
      );
      // XSD order: TablaImpuestoAdicional comes right before MontoItem.
      expect(item.indexOf("<TablaImpuestoAdicional>")).toBeLessThan(item.indexOf("<MontoItem>"));
      expect(item.indexOf("<PrecioUnitarioItem>")).toBeLessThan(item.indexOf("<TablaImpuestoAdicional>"));
    }
    // A zero-amount line contributes nothing to the tip, so it is not tagged.
    expect(items[2]).not.toContain("<TablaImpuestoAdicional>");

    // DGII recomputes the header amount from tagged lines: sum(MontoItem) * 10% must equal it.
    const taggedSum = items
      .filter((item) => item.includes("<TipoImpuesto>001</TipoImpuesto>"))
      .map((item) => Number(/<MontoItem>([^<]+)<\/MontoItem>/.exec(item)?.[1] ?? 0))
      .reduce((acc, value) => acc + value, 0);
    expect((taggedSum * 0.1).toFixed(2)).toBe("67.50");
    expect(xml).toContain("<OtrosImpuestosAdicionales>67.50</OtrosImpuestosAdicionales>");
  });

  it("emits no additional-tax block when there is no propina (unchanged for tip-free invoices)", () => {
    const xml = createUnsignedEcfXml(
      e31Snapshot({ subtotal: 100, itbis: 18, propina: 0, total: 118 }),
      NOW,
    );

    expect(xml).not.toContain("<MontoImpuestoAdicional>");
    expect(xml).not.toContain("<ImpuestosAdicionales>");
    expect(xml).not.toContain("<TablaImpuestoAdicional>");
    expect(xml).not.toContain("<TipoImpuesto>");
    expect(xml).toContain("<MontoTotal>118.00</MontoTotal>");
  });

  it("accepts subtotal + itbis + propina == total and rejects a real mismatch", () => {
    // 7473 shape no longer throws now that propina is part of the balance.
    expect(() =>
      createUnsignedEcfXml(e31Snapshot({ subtotal: 675, itbis: 121.5, propina: 67.5, total: 864 }), NOW),
    ).not.toThrow();

    // A genuine imbalance (total off by more than the rounding tolerance) still fails closed.
    expect(() =>
      createUnsignedEcfXml(e31Snapshot({ subtotal: 675, itbis: 121.5, propina: 67.5, total: 900 }), NOW),
    ).toThrow(/total mismatch/);
  });
});
