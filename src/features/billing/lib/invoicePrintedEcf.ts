/**
 * Pure mapper from a persisted factura + tenant + ecf_documents row to the DGII printed
 * representation (`PrintedEcf`) and QR URL, used when exporting an accepted e-CF invoice to PDF
 * without requiring the signed XML on the client.
 */
import { isEcfAcceptedStatus } from "../../../shared/lib/ecfRejection";
import {
  formatDgiiDate,
  formatDgiiDateTime,
  resolveDgiiEnvironment,
  type TenantReceiptInfo,
} from "../../../shared/lib/receiptTemplates";
import {
  buildPrintedQrUrl,
  isConsumoUnder250k,
  type PrintedEcf,
  type PrintedItem,
  type PrintedTotals,
} from "../../fiscal/lib/ecfPrintedRepresentation";

export interface InvoicePrintedFacturaInput {
  id?: string;
  ncf?: string | null;
  created_at?: string | null;
  subtotal?: number | string | null;
  itbis?: number | string | null;
  propina?: number | string | null;
  total?: number | string | null;
  cliente_nombre?: string | null;
  cliente_rnc?: string | null;
  ecf_submitted_at?: string | null;
  ecf_security_code?: string | null;
}

export interface InvoicePrintedItemInput {
  nombre?: string | null;
  cantidad?: number | string | null;
  precio_unitario?: number | string | null;
  subtotal?: number | string | null;
}

export interface InvoicePrintedTenantInput {
  rnc?: string | null;
  nombre_negocio?: string | null;
  direccion?: string | null;
  telefono?: string | null;
  ecf_environment?: TenantReceiptInfo["ecf_environment"];
}

export interface InvoicePrintedEcfDocInput {
  status?: string | null;
  dgii_security_code?: string | null;
  submitted_at?: string | null;
  accepted_at?: string | null;
  ecf_type?: string | null;
}

export type BuildInvoicePrintedEcfResult =
  | {
      ok: true;
      model: PrintedEcf;
      securityCode: string;
      qrUrl: string;
      fileName: string;
    }
  | {
      ok: false;
      message: string;
    };

function toFixedMoney(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return (Number.isFinite(n) ? n : 0).toFixed(2);
}

/**
 * Builds the `PrintedEcf` model, DGII QR URL, and PDF filename for an accepted e-CF invoice.
 */
export function buildInvoicePrintedEcf(args: {
  factura: InvoicePrintedFacturaInput;
  items: InvoicePrintedItemInput[];
  tenant: InvoicePrintedTenantInput | null | undefined;
  ecfDocument: InvoicePrintedEcfDocInput | null | undefined;
}): BuildInvoicePrintedEcfResult {
  const { factura, items, tenant, ecfDocument } = args;

  const encf = String(factura?.ncf ?? "").trim().toUpperCase();
  if (!encf || !/^E\d{2}/.test(encf)) {
    return {
      ok: false,
      message: "Esta factura no tiene un e-NCF válido para exportar a PDF.",
    };
  }

  if (!ecfDocument) {
    return {
      ok: false,
      message: "No se encontró el documento e-CF asociado a esta factura.",
    };
  }

  if (!isEcfAcceptedStatus(ecfDocument.status)) {
    return {
      ok: false,
      message: "Solo se puede descargar el PDF de comprobantes e-CF aceptados por la DGII.",
    };
  }

  const securityCode = String(
    ecfDocument.dgii_security_code ?? factura.ecf_security_code ?? ""
  ).trim();
  if (!securityCode) {
    return {
      ok: false,
      message: "El comprobante e-CF no tiene código de seguridad registrado.",
    };
  }

  const issuerRnc = String(tenant?.rnc ?? "").trim();
  if (!issuerRnc) {
    return {
      ok: false,
      message: "No se encontró el RNC del negocio para generar el PDF.",
    };
  }

  const tipoEcf = encf.slice(1, 3);
  const fechaEmision = formatDgiiDate(factura.created_at) ?? undefined;
  const fechaHoraFirma =
    formatDgiiDateTime(
      ecfDocument.submitted_at ?? factura.ecf_submitted_at ?? ecfDocument.accepted_at ?? null
    ) ?? undefined;

  const buyerRnc = factura.cliente_rnc?.trim() || undefined;
  const buyerName = factura.cliente_nombre?.trim() || undefined;
  const comprador =
    buyerRnc || buyerName
      ? {
          ...(buyerRnc ? { rnc: buyerRnc } : {}),
          ...(buyerName ? { razonSocial: buyerName } : {}),
        }
      : undefined;

  const itbisNum = Number(factura.itbis ?? 0);
  const hasItbis = Number.isFinite(itbisNum) && itbisNum > 0;
  const indicadorFacturacion = hasItbis ? "1" : "4";

  const printedItems: PrintedItem[] = (items ?? []).map((item, index) => ({
    numeroLinea: String(index + 1),
    nombreItem: item.nombre?.trim() || "Ítem",
    indicadorFacturacion,
    cantidadItem: String(Number(item.cantidad ?? 0)),
    precioUnitarioItem: toFixedMoney(item.precio_unitario),
    montoItem: toFixedMoney(item.subtotal),
  }));

  const subtotalStr = toFixedMoney(factura.subtotal);
  const itbisStr = toFixedMoney(factura.itbis);
  const totalStr = toFixedMoney(factura.total);

  const totales: PrintedTotals = hasItbis
    ? {
        MontoGravadoTotal: subtotalStr,
        MontoGravadoI1: subtotalStr,
        ITBIS1: itbisStr,
        TotalITBIS: itbisStr,
        MontoTotal: totalStr,
      }
    : {
        MontoExento: subtotalStr,
        MontoTotal: totalStr,
      };

  const phone = tenant?.telefono?.trim();
  const model: PrintedEcf = {
    tipoEcf,
    encf,
    emisor: {
      rnc: issuerRnc,
      razonSocial: tenant?.nombre_negocio?.trim() || undefined,
      direccion: tenant?.direccion?.trim() || undefined,
      telefonos: phone ? [phone] : [],
      fechaEmision,
    },
    ...(comprador ? { comprador } : {}),
    items: printedItems,
    totales,
    fechaHoraFirma,
    // Signed XML is not stored in production; signatureValue is only the renderer's fallback security-code source and is never reached because securityCode is required above.
    signatureValue: securityCode,
  };

  if (!isConsumoUnder250k(model) && (!fechaEmision || !fechaHoraFirma)) {
    return {
      ok: false,
      message: "Falta la fecha de emisión o firma digital para generar el código QR.",
    };
  }

  const environment = resolveDgiiEnvironment(tenant?.ecf_environment ?? null);
  const qrUrl = buildPrintedQrUrl(model, { environment, securityCode });

  return {
    ok: true,
    model,
    securityCode,
    qrUrl,
    fileName: `Factura-${encf}.pdf`,
  };
}
