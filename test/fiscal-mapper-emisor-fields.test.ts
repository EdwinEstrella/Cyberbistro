import { describe, expect, it } from "vitest";
import { createUnsignedEcfXml, formatDgiiPhone } from "../worker/fiscal/mapper";
import type { FiscalWorkerSnapshot } from "../worker/fiscal/types";

const NOW = new Date("2026-10-19T14:30:00.000Z");

function buildSnapshot(tenantOverrides: Record<string, unknown> = {}): FiscalWorkerSnapshot {
  return {
    ecf_secuencias_rangos: {
      E31: { start: 1, end: 100, vence: "31-12-2027" },
    },
    invoicePayload: {
      factura: {
        created_at: "2026-10-19T10:00:00.000Z",
        ncf: "E310000000005",
        subtotal: 100,
        itbis: 18,
        total: 118,
        cliente_rnc: "101758000",
        cliente_nombre: "CLIENTE PRUEBA SRL",
      },
      tenant: {
        rnc: "133488485",
        nombre_negocio: "COMEDOR NUEVO MILENIO",
        direccion: "AVE. PRINCIPAL NO. 10",
        ecf_issuer_actividad_economica: "5610",
        ecf_issuer_correo_emisor: "facturacion@nuevomilenio.com",
        telefono: "8298041740",
        ...tenantOverrides,
      },
      items: [
        {
          plato_id: 1,
          nombre: "ALMUERZO EJECUTIVO",
          cantidad: 1,
          unidad_medida: "31",
          precio_unitario: 100,
          subtotal: 100,
          itbis: 18,
        },
      ],
      payments: [{ payment_method: "efectivo", amount: 118 }],
    },
  } as unknown as FiscalWorkerSnapshot;
}

describe("formatDgiiPhone", () => {
  it("formats 10-digit strings as xxx-xxx-xxxx", () => {
    expect(formatDgiiPhone("8298041740")).toBe("829-804-1740");
    expect(formatDgiiPhone("829-804-1740")).toBe("829-804-1740");
    expect(formatDgiiPhone("(809) 520 2142")).toBe("809-520-2142");
  });

  it("drops a leading 1 from 11-digit strings", () => {
    expect(formatDgiiPhone("18095202142")).toBe("809-520-2142");
  });

  it("returns null for invalid, empty, or non-string inputs", () => {
    expect(formatDgiiPhone("12345")).toBeNull();
    expect(formatDgiiPhone("")).toBeNull();
    expect(formatDgiiPhone(null)).toBeNull();
    expect(formatDgiiPhone(undefined)).toBeNull();
    expect(formatDgiiPhone("809520214299")).toBeNull();
  });
});

describe("createUnsignedEcfXml Emisor DGII formatting", () => {
  it("formats TelefonoEmisor as xxx-xxx-xxxx when tenant.telefono is 10 digits", () => {
    const xml = createUnsignedEcfXml(buildSnapshot({ telefono: "8298041740" }), NOW);
    expect(xml).toContain("<TelefonoEmisor>829-804-1740</TelefonoEmisor>");
  });

  it("omits TablaTelefonoEmisor when tenant.telefono is invalid", () => {
    const xml = createUnsignedEcfXml(buildSnapshot({ telefono: "123" }), NOW);
    expect(xml).not.toContain("<TablaTelefonoEmisor>");
    expect(xml).not.toContain("<TelefonoEmisor>");
  });

  it("omits Sucursal when it exceeds 20 characters", () => {
    const xml = createUnsignedEcfXml(
      buildSnapshot({ ecf_issuer_sucursal: "COMEDOR NUEVO MILENIO SRL" }),
      NOW
    );
    expect(xml).not.toContain("<Sucursal>");
  });

  it("emits Sucursal when it is 20 characters or fewer and differs from business name", () => {
    const xml = createUnsignedEcfXml(
      buildSnapshot({ ecf_issuer_sucursal: "Sucursal Principal" }),
      NOW
    );
    expect(xml).toContain("<Sucursal>Sucursal Principal</Sucursal>");
  });

  it("emits Sucursal when it is exactly 20 characters", () => {
    const exact20 = "12345678901234567890";
    expect(exact20).toHaveLength(20);
    const xml = createUnsignedEcfXml(
      buildSnapshot({ ecf_issuer_sucursal: exact20 }),
      NOW
    );
    expect(xml).toContain(`<Sucursal>${exact20}</Sucursal>`);
  });

  it("omits Sucursal when it equals the business name", () => {
    const xml = createUnsignedEcfXml(
      buildSnapshot({ ecf_issuer_sucursal: "COMEDOR NUEVO MILENIO" }),
      NOW
    );
    expect(xml).not.toContain("<Sucursal>");
  });
});
