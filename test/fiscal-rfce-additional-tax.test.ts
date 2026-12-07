import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { convertECF32ToRFCE as libConvertECF32ToRFCE } from "dgii-ecf";
import { createUnsignedEcfXml } from "../worker/fiscal/mapper";
import { convertECF32ToRFCE } from "../worker/fiscal/dgiiAdapters";
import type { FiscalWorkerSnapshot } from "../worker/fiscal/types";

const NOW = new Date("2026-12-07T15:00:00.000Z");
const SIGNATURE =
  '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><SignatureValue>ABC123xyz789</SignatureValue></Signature></ECF>';

function signedE32(propina: number): string {
  const subtotal = 675;
  const itbis = 121.5;
  const snapshot = {
    ecf_secuencias_rangos: {},
    invoicePayload: {
      factura: {
        created_at: "2026-12-07T10:00:00.000Z",
        ncf: "E320000000099",
        subtotal,
        itbis,
        propina,
        total: subtotal + itbis + propina,
      },
      tenant: {
        rnc: "133488485",
        nombre_negocio: "SALPIMENTAO RESTAURANT CAFE & GRILL SRL",
        direccion: "AVE. ISABEL AGUIAR NO. 269",
        ecf_issuer_actividad_economica: "5610",
        ecf_issuer_correo_emisor: "x@y.com",
      },
      items: [{ plato_id: 1, nombre: "CHURRASCO", cantidad: 1, precio_unitario: 675, subtotal: 675, itbis: 121.5 }],
      payments: [{ payment_method: "efectivo", amount: subtotal + itbis + propina }],
    },
  } as unknown as FiscalWorkerSnapshot;
  return createUnsignedEcfXml(snapshot, NOW).replace("</ECF>", SIGNATURE);
}

function flatTotales(xml: string): string {
  return /<Totales>([\s\S]*?)<\/Totales>/.exec(xml.replace(/>\s+</g, "><"))?.[1] ?? "";
}

describe("RFCE conversion with a single additional tax (propina legal)", () => {
  it("converts an E32 with propina instead of crashing, carrying tax 001 in RFCE order", () => {
    const rfce = convertECF32ToRFCE(signedE32(67.5));

    expect(rfce.securityCode).toBe("ABC123");
    expect(flatTotales(rfce.xml)).toContain(
      "<MontoImpuestoAdicional>67.50</MontoImpuestoAdicional>" +
        "<ImpuestosAdicionales><ImpuestoAdicional>" +
        "<TipoImpuesto>001</TipoImpuesto>" +
        "<OtrosImpuestosAdicionales>67.50</OtrosImpuestosAdicionales>" +
        "</ImpuestoAdicional></ImpuestosAdicionales>" +
        "<MontoTotal>864.00</MontoTotal>",
    );
    // The RFCE additional-tax entry has no rate field (dgii-ecf RFCE mapping / sample rfce.xml).
    expect(rfce.xml).not.toContain("<TasaImpuestoAdicional>");
    expect((rfce.xml.match(/<ImpuestoAdicional>/g) || []).length).toBe(1);
  });

  it("leaves tip-free E32 conversion exactly as the library produces it", () => {
    const xml = signedE32(0);
    expect(convertECF32ToRFCE(xml)).toEqual(libConvertECF32ToRFCE(xml));
  });

  it("still delegates multi-tax tables (2+ entries) to the library unchanged", () => {
    const xml = readFileSync("modulo-ecf/src/utils/__tests__/sample/convertion/signedECF32.xml", "utf8");
    expect(convertECF32ToRFCE(xml)).toEqual(libConvertECF32ToRFCE(xml));
  });
});
