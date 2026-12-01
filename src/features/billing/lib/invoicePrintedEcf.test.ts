import { describe, expect, it } from "vitest";
import { buildInvoicePrintedEcf } from "./invoicePrintedEcf";

const baseTenant = {
  rnc: "133488485",
  nombre_negocio: "Salpimentao SRL",
  direccion: "Av. Winston Churchill 10",
  telefono: "809-555-0100",
  ecf_environment: "production" as const,
};

const baseFactura = {
  id: "fac-1",
  ncf: "E310000000003",
  created_at: "2026-11-30T20:22:13.000Z",
  subtotal: 37560,
  itbis: 6760.8,
  propina: 0,
  total: 44320.8,
  cliente_nombre: "CASA RODRIGUEZ SAS",
  cliente_rnc: "101758001",
};

const baseItems = [
  {
    nombre: "Servicio de comida",
    cantidad: 2,
    precio_unitario: 18780,
    subtotal: 37560,
  },
];

const baseEcfDoc = {
  status: "accepted",
  dgii_security_code: "AbC123",
  submitted_at: "2026-11-30T20:22:15.000Z",
  ecf_type: "31",
};

describe("buildInvoicePrintedEcf", () => {
  it("builds PrintedEcf and standard DGII QR URL for accepted E31 with ITBIS in production", () => {
    const res = buildInvoicePrintedEcf({
      factura: baseFactura,
      items: baseItems,
      tenant: baseTenant,
      ecfDocument: baseEcfDoc,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.fileName).toBe("Factura-E310000000003.pdf");
    expect(res.securityCode).toBe("AbC123");
    expect(res.model.tipoEcf).toBe("31");
    expect(res.model.encf).toBe("E310000000003");
    expect(res.model.emisor).toEqual({
      rnc: "133488485",
      razonSocial: "Salpimentao SRL",
      direccion: "Av. Winston Churchill 10",
      telefonos: ["809-555-0100"],
      fechaEmision: "30-11-2026",
    });
    expect(res.model.comprador).toEqual({
      rnc: "101758001",
      razonSocial: "CASA RODRIGUEZ SAS",
    });
    expect(res.model.items).toEqual([
      {
        numeroLinea: "1",
        nombreItem: "Servicio de comida",
        indicadorFacturacion: "1",
        cantidadItem: "2",
        precioUnitarioItem: "18780.00",
        montoItem: "37560.00",
      },
    ]);
    expect(res.model.totales).toEqual({
      MontoGravadoTotal: "37560.00",
      MontoGravadoI1: "37560.00",
      ITBIS1: "6760.80",
      TotalITBIS: "6760.80",
      MontoTotal: "44320.80",
    });

    expect(res.qrUrl).toContain("https://ecf.dgii.gov.do/ecf/consultatimbre?");
    expect(res.qrUrl).toContain("rncemisor=133488485");
    expect(res.qrUrl).toContain("RncComprador=101758001");
    expect(res.qrUrl).toContain("encf=E310000000003");
    expect(res.qrUrl).toContain("fechaemision=30-11-2026");
    expect(res.qrUrl).toContain("fechafirma=30-11-2026%2016%3A22%3A15");
    expect(res.qrUrl).toContain("codigoseguridad=AbC123");
  });

  it("allows accepted_conditional status", () => {
    const res = buildInvoicePrintedEcf({
      factura: baseFactura,
      items: baseItems,
      tenant: baseTenant,
      ecfDocument: { ...baseEcfDoc, status: "accepted_conditional" },
    });

    expect(res.ok).toBe(true);
  });

  it("returns ok:false for non-e-CF ncf", () => {
    const res = buildInvoicePrintedEcf({
      factura: { ...baseFactura, ncf: "B0100000001" },
      items: baseItems,
      tenant: baseTenant,
      ecfDocument: baseEcfDoc,
    });

    expect(res.ok).toBe(false);
  });

  it("returns ok:false when ecfDocument is missing", () => {
    const res = buildInvoicePrintedEcf({
      factura: baseFactura,
      items: baseItems,
      tenant: baseTenant,
      ecfDocument: null,
    });

    expect(res.ok).toBe(false);
  });

  it("returns ok:false when ecfDocument status is not accepted", () => {
    const res = buildInvoicePrintedEcf({
      factura: baseFactura,
      items: baseItems,
      tenant: baseTenant,
      ecfDocument: { ...baseEcfDoc, status: "submitted" },
    });

    expect(res.ok).toBe(false);
  });

  it("returns ok:false when security code is missing", () => {
    const res = buildInvoicePrintedEcf({
      factura: baseFactura,
      items: baseItems,
      tenant: baseTenant,
      ecfDocument: { ...baseEcfDoc, dgii_security_code: null },
    });

    expect(res.ok).toBe(false);
  });

  it("falls back to factura.ecf_security_code when ecfDocument.dgii_security_code is missing", () => {
    const res = buildInvoicePrintedEcf({
      factura: { ...baseFactura, ecf_security_code: "XyZ789" },
      items: baseItems,
      tenant: baseTenant,
      ecfDocument: { ...baseEcfDoc, dgii_security_code: null },
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.securityCode).toBe("XyZ789");
    expect(res.qrUrl).toContain("codigoseguridad=XyZ789");
  });

  it("builds consumo FC QR URL for E32 under 250k", () => {
    const res = buildInvoicePrintedEcf({
      factura: {
        ...baseFactura,
        ncf: "E320000000008",
        subtotal: 1000,
        itbis: 0,
        total: 1000,
        cliente_nombre: null,
        cliente_rnc: null,
      },
      items: [
        {
          nombre: "Plato del día",
          cantidad: 1,
          precio_unitario: 1000,
          subtotal: 1000,
        },
      ],
      tenant: { ...baseTenant, ecf_environment: "certification" },
      ecfDocument: { ...baseEcfDoc, ecf_type: "32" },
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.model.tipoEcf).toBe("32");
    expect(res.model.comprador).toBeUndefined();
    expect(res.model.items[0].indicadorFacturacion).toBe("4");
    expect(res.model.totales).toEqual({
      MontoExento: "1000.00",
      MontoTotal: "1000.00",
    });
    expect(res.qrUrl).toContain("https://fc.dgii.gov.do/certecf/consultatimbrefc?");
    expect(res.qrUrl).toContain("encf=E320000000008");
    expect(res.qrUrl).toContain("codigoseguridad=AbC123");
  });

  it("omits comprador when cliente fields are empty", () => {
    const res = buildInvoicePrintedEcf({
      factura: {
        ...baseFactura,
        cliente_nombre: "   ",
        cliente_rnc: "",
      },
      items: baseItems,
      tenant: baseTenant,
      ecfDocument: baseEcfDoc,
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.model.comprador).toBeUndefined();
  });
});
