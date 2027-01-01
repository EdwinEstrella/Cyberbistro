import { type PaperWidthMm } from "./thermalStorage";
import { getLogoUrlForPrint } from "./logoCache";
import QRCode from "qrcode";
import { isCreditNoteInvoice } from "./invoiceKind";
import { isEcfRejectedStatus } from "./ecfRejection";
import { formatPaymentMethodLabel } from "./paymentMethodLabel";
import { parseConsumoOpciones } from "./consumoOpciones";
import { parseOptionSnapshot } from "../../features/menu/lib/modifiers";

export interface TenantReceiptInfo {
  nombre_negocio: string | null;
  rnc: string | null;
  direccion: string | null;
  telefono: string | null;
  logo_url: string | null;
  ecf_environment?: "test" | "certification" | "production" | null;
  moneda?: string | null;
  logo_size_px?: number | null;
  logo_offset_x?: number | null;
  logo_offset_y?: number | null;
  menu_url?: string | null;
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function thermalStyles(paperWidthMm: PaperWidthMm): string {
  const bodyMax = paperWidthMm === 58 ? "48mm" : "72mm";
  return `
    @page { size: ${paperWidthMm}mm auto; margin: 2mm; }
    * { box-sizing: border-box; }
    html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: Consolas, 'Courier New', Courier, monospace;
      font-size: 16px;
      font-weight: 600;
      line-height: 1.35;
      width: ${bodyMax};
      max-width: ${bodyMax};
      margin: 0 auto;
      padding: 2mm;
      color: #000;
      background: #fff;
    }
    h1 { text-align: center; font-size: 21px; margin: 0 0 4px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }
    h2 { text-align: center; font-size: 17px; margin: 0 0 6px; font-weight: 700; letter-spacing: 0.5px; }
    .center { text-align: center; }
    .divider { border: none; border-top: 1px dashed #000; margin: 6px 0; }
    .double-divider { border: none; border-top: 3px double #000; margin: 8px 0; }
    table { width: 100%; border-collapse: collapse; }
    .header-row td { padding: 3px 0; font-size: 14px; font-weight: 600; }
    .total { font-weight: 700; font-size: 17px; }
    .total-xl td { font-weight: 700; font-size: 20px; padding-top: 4px; }
    .footer { text-align: center; font-size: 13px; margin-top: 8px; font-weight: 600; }
    .logo-wrap { display: flex; align-items: flex-start; justify-content: center; overflow: visible; }
    .logo-wrap img { max-width: 100%; object-fit: contain; display: block; }
    .item-row td { padding: 3px 0; vertical-align: top; }
    .fdo-company-line { text-align: center; font-size: 14px; margin: 2px 0; font-weight: 600; }
    .fdo-items-head th { text-align: left; font-size: 14px; padding: 5px 0 3px; border-bottom: 2px solid #000; font-weight: 700; }
    .fdo-items-head th.r { text-align: right; }
    .fdo-items-head th.c { text-align: center; }
    .fdo-item-name { font-weight: 700; padding-top: 5px; font-size: 16px; }
    .fdo-item-options { font-size: 12px; font-weight: 500; color: #444; padding: 1px 0 2px; }
    .fdo-item-sub td { font-size: 14px; padding: 2px 0 3px; font-weight: 600; }
    .fdo-pay-row td { font-size: 14px; padding: 3px 0; font-weight: 600; }
  `;
}

function headerBlock(t: TenantReceiptInfo, opts?: { omitRnc?: boolean }): string {
  const nombre = escapeHtml(t.nombre_negocio || "Cloudix");
  const logoSize = clampNumber(t.logo_size_px, 32, 90, 52);
  const logoX = clampNumber(t.logo_offset_x, -28, 28, 0);
  const logoY = clampNumber(t.logo_offset_y, -12, 18, 0);
  const logoBoxHeight = logoSize + Math.max(logoY, 0) + 8;

  const resolvedLogoUrl = getLogoUrlForPrint(t.logo_url);
  // Data URLs are safe (no user input) and must NOT be escaped (escapeHtml breaks base64)
  const logoSrc = resolvedLogoUrl
    ? (resolvedLogoUrl.startsWith("data:") ? resolvedLogoUrl : escapeHtml(resolvedLogoUrl))
    : null;

  const logo = logoSrc
    ? `<div class="logo-wrap" style="height:${logoBoxHeight}px;margin-bottom:${Math.max(2, 8 - logoY)}px"><img src="${logoSrc}" alt="" style="max-height:${logoSize}px;transform:translate(${logoX}px, ${logoY}px)" /></div>`
    : "";
  const rncTrim = t.rnc?.trim() ?? "";
  const rnc =
    !opts?.omitRnc && rncTrim
      ? `<p class="fdo-company-line" style="font-weight:bold">RNC: ${escapeHtml(rncTrim)}</p>`
      : "";
  const dir = t.direccion
    ? `<p class="fdo-company-line">${escapeHtml(t.direccion)}</p>`
    : "";
  const tel = t.telefono
    ? `<p class="fdo-company-line">Tel: ${escapeHtml(t.telefono)}</p>`
    : "";
  return `${logo}<h1>${nombre}</h1>${rnc}${dir}${tel}`;
}

/** Fecha/hora República Dominicana (misma idea que FacturaDo-Taller). */
function formatFacturaDateParts(iso: string | undefined | null): { date: string; time: string } {
  const d = new Date(iso || Date.now());
  const date = new Intl.DateTimeFormat("es-DO", {
    timeZone: "America/Santo_Domingo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
  const time = new Intl.DateTimeFormat("es-DO", {
    timeZone: "America/Santo_Domingo",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
  return { date, time };
}

function formatDgiiDate(iso: string | undefined | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Santo_Domingo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(d);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}-${get("month")}-${get("year")}`;
}

function formatDgiiDateTime(iso: string | undefined | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Santo_Domingo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("day")}-${get("month")}-${get("year")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

function resolveDgiiEnvironment(environment: TenantReceiptInfo["ecf_environment"]): "testecf" | "certecf" | "ecf" {
  if (environment === "production") return "ecf";
  if (environment === "certification") return "certecf";
  return "testecf";
}

export function buildDgiiEcfQrUrl(args: {
  issuerRnc: string;
  buyerRnc: string;
  encf: string;
  total: number;
  issuedAt: string;
  signedAt: string;
  securityCode: string;
  environment: TenantReceiptInfo["ecf_environment"];
}): string {
  const envSegment = resolveDgiiEnvironment(args.environment);
  const isE32Fc = /^E32/i.test(args.encf) && args.total < 250000;

  if (isE32Fc) {
    return `https://fc.dgii.gov.do/${envSegment}/consultatimbrefc?rncemisor=${encodeURIComponent(args.issuerRnc)}&encf=${encodeURIComponent(args.encf)}&montototal=${encodeURIComponent(args.total.toFixed(2))}&codigoseguridad=${encodeURIComponent(args.securityCode)}`;
  }

  const buyerParam = args.buyerRnc && !/E43/i.test(args.encf) && !/E47/i.test(args.encf)
    ? `RncComprador=${encodeURIComponent(args.buyerRnc)}&`
    : "";

  return `https://ecf.dgii.gov.do/${envSegment}/consultatimbre?rncemisor=${encodeURIComponent(args.issuerRnc)}&${buyerParam}encf=${encodeURIComponent(args.encf)}&fechaemision=${encodeURIComponent(args.issuedAt)}&montototal=${encodeURIComponent(args.total.toFixed(2))}&fechafirma=${encodeURIComponent(args.signedAt)}&codigoseguridad=${encodeURIComponent(args.securityCode)}`;
}

function tenantCurrencyCode(tenant: TenantReceiptInfo): "DOP" | "ARS" {
  return String(tenant.moneda || "").trim().toUpperCase() === "ARS" ? "ARS" : "DOP";
}

function currencySymbol(tenant: TenantReceiptInfo): string {
  return tenantCurrencyCode(tenant) === "ARS" ? "AR$" : "RD$";
}

function currencyLocale(tenant: TenantReceiptInfo): string {
  return tenantCurrencyCode(tenant) === "ARS" ? "es-AR" : "es-DO";
}

function rdFixed(n: number, tenant: TenantReceiptInfo): string {
  return `${currencySymbol(tenant)} ${Number(n).toFixed(2)}`;
}

function formatExtraPriceTag(extraPrice: number): string {
  const safe = Number.isFinite(extraPrice) ? extraPrice : 0;
  return Number.isInteger(safe) ? `(+${safe})` : `(+${safe.toFixed(2)})`;
}

function formatFacturaItemOptionsLine(item: {
  descripcion?: string | null;
  opciones?: unknown;
}): string | null {
  const parsedOptions = parseOptionSnapshot(item.opciones);
  if (parsedOptions.length > 0) {
    const parts = parsedOptions.map((opt) => {
      const label = opt.quantity > 1 ? `${opt.quantity}x ${opt.option_name}` : opt.option_name;
      return opt.extra_price > 0 ? `${label} ${formatExtraPriceTag(opt.extra_price)}` : label;
    });
    return `c/ ${parts.join(", ")}`;
  }

  const desc = typeof item.descripcion === "string" ? item.descripcion.trim() : "";
  if (!desc) return null;
  return /^c\//i.test(desc) ? desc : `c/ ${desc}`;
}

interface ParsedOrderSlipOption {
  optionName: string;
  quantity: number;
  required: boolean;
}

function parseOrderSlipOptions(rawOpciones: unknown): ParsedOrderSlipOption[] {
  const parsed = parseConsumoOpciones(rawOpciones);
  if (!parsed || parsed.length === 0) return [];

  const options: ParsedOrderSlipOption[] = [];
  for (const entry of parsed) {
    const optionName = typeof entry.option_name === "string" ? entry.option_name.trim() : "";
    const quantity = Number(entry.quantity ?? 1);
    if (!optionName || !Number.isInteger(quantity) || quantity <= 0) continue;
    const required = entry.required === true || entry.obligatorio === true;
    options.push({ optionName, quantity, required });
  }

  // Required-group choices first, preserving snapshot order within each tier.
  return options.sort((a, b) => (a.required === b.required ? 0 : a.required ? -1 : 1));
}

export interface FacturaReceiptItem {
  cantidad: number;
  nombre: string;
  categoria?: string;
  precio_unitario?: number;
  subtotal?: number;
  descripcion?: string | null;
  opciones?: unknown;
}

export async function buildFacturaReceiptHtml(
  tenant: TenantReceiptInfo,
  factura: {
    items: Array<FacturaReceiptItem>;
    subtotal: number;
    itbis: number;
    total: number;
    metodo_pago: string;
    mesa_numero: number | null;
    notas: string | null;
    pagada_at?: string | null;
    created_at?: string;
    /** Cobro / facturación electrónica ticket (estilo FacturaDo). */
    estado?: "pagada" | "pendiente" | "cancelada" | string;
    propina?: number;
    monto_recibido?: number | null;
    cambio_devuelto?: number | null;
    cliente_nombre?: string | null;
    cliente_rnc?: string | null;
    ncf?: string | null;
    ncf_tipo?: string | null;
    ecf_status?: string | null;
    ecf_track_id?: string | null;
    ecf_security_code?: string | null;
    ecf_submitted_at?: string | null;
    /** E34 credit note fields (facturas row with estado nota_credito). */
    credit_note_of?: string | null;
    ref_ncf?: string | null;
    ref_fecha_emision?: string | null;
    ref_codigo_modificacion?: number | string | null;
    ref_razon_modificacion?: string | null;
  },
  numeroFactura: number,
  paperWidthMm: PaperWidthMm
): Promise<string> {
  if (isCreditNoteInvoice(factura)) return buildCreditNoteReceiptHtml(tenant, factura, paperWidthMm);
  const when = factura.pagada_at || factura.created_at || new Date().toISOString();
  const { date: fechaStr, time: horaStr } = formatFacturaDateParts(when);
  const mesaLabel =
    factura.mesa_numero != null && factura.mesa_numero !== 0
      ? String(factura.mesa_numero)
      : "Para llevar";

  const estadoRaw = (factura.estado || "pagada").toLowerCase();
  const estadoEtiqueta =
    estadoRaw === "pagada" ? "PAGADO" : estadoRaw === "pendiente" ? "PENDIENTE" : estadoRaw === "cancelada" ? "CANCELADA" : String(factura.estado || "").toUpperCase();

  const clienteRnc = (factura.cliente_rnc || "").trim();
  const ncf = (factura.ncf || "").trim();
  const ecfSecurityCode = (factura.ecf_security_code || "").trim();
  const propina = Number(factura.propina ?? 0);
  const montoRecibido = Number(factura.monto_recibido);
  const cambioDevuelto = Number(factura.cambio_devuelto);
  const hasCashChange =
    factura.metodo_pago.toLowerCase() === "efectivo" &&
    Number.isFinite(montoRecibido) &&
    montoRecibido > 0 &&
    Number.isFinite(cambioDevuelto) &&
    cambioDevuelto >= 0;

  const itemsRows = factura.items
    .map((item) => {
      const qty = item.cantidad;
      const pu = Number(item.precio_unitario ?? 0);
      const line = Number(item.subtotal ?? qty * pu);
      const precioStr = rdFixed(pu, tenant);
      const categoria = (item.categoria || "").trim();
      const categoriaRow =
        categoria !== ""
          ? `<tr><td colspan="3" style="font-size:13px;font-weight:700;padding-top:5px;padding-bottom:0">${escapeHtml(categoria)}</td></tr>`
          : "";
      const optionsLine = formatFacturaItemOptionsLine(item);
      const optionsRow = optionsLine
        ? `
    <tr><td colspan="3" class="fdo-item-options" style="font-size:12px;font-weight:500;color:#444;padding:1px 0 2px">${escapeHtml(optionsLine)}</td></tr>`
        : "";
      return `
    ${categoriaRow}
    <tr><td colspan="3" class="fdo-item-name" style="padding-top:${categoria !== "" ? "1px" : "5px"}">${escapeHtml(item.nombre)}</td></tr>${optionsRow}
    <tr class="fdo-item-sub">
      <td colspan="2">${precioStr} × ${qty}</td>
      <td style="text-align:right;font-weight:bold">${rdFixed(line, tenant)}</td>
    </tr>`;
    })
    .join("");

  const clienteNombre = (factura.cliente_nombre || "").trim();
  let metaCliente = "";
  if (clienteNombre !== "") {
    metaCliente += `<tr class="header-row"><td>Cliente</td><td style="text-align:right">${escapeHtml(clienteNombre)}</td></tr>`;
  }
  if (clienteRnc !== "") {
    metaCliente += `<tr class="header-row"><td>RNC/Céd.</td><td style="text-align:right">${escapeHtml(clienteRnc)}</td></tr>`;
  }
  const metaNcf =
    ncf !== ""
      ? `<tr class="header-row"><td>NCF</td><td style="text-align:right;font-weight:bold;font-size:14px">${escapeHtml(ncf)}</td></tr>`
      : "";

  const isEcfNcf = ncf.toUpperCase().startsWith("E");
  const ecfRejected = isEcfNcf && isEcfRejectedStatus(factura.ecf_status);

  let metaEcf = "";
  if (isEcfNcf) {
    const rejectionBanner = ecfRejected
      ? `<tr class="header-row"><td colspan="2" style="text-align:center;font-weight:bold;font-size:12px;padding:6px 0;border:1px dashed #000">Comprobante RECHAZADO por la DGII. Sin validez fiscal.</td></tr>`
      : "";
    const rejectionAction = ecfRejected
      ? `<tr class="header-row"><td colspan="2" style="text-align:center;font-weight:bold;font-size:12px;padding:6px 0;border:1px dashed #000">Accion recomendada: revisar datos fiscales y reenviar el comprobante.</td></tr>`
      : "";
    const pendingWarning =
      factura.ecf_status !== "accepted" && !ecfRejected
        ? `<tr class="header-row"><td colspan="2" style="text-align:center;font-weight:bold;font-size:12px;padding:6px 0;border:1px dashed #000">Documento pendiente de envio a DGII. La validez fiscal se confirmara al sincronizar.</td></tr>`
        : "";
    metaEcf += pendingWarning;
    metaEcf += rejectionBanner;
    metaEcf += rejectionAction;
  }

  const propinaRow =
    propina > 0
      ? `<tr><td>Propina</td><td style="text-align:right">${rdFixed(propina, tenant)}</td></tr>`
      : "";
  const cashChangeRows = hasCashChange
    ? `
    <tr><td>Recibido</td><td style="text-align:right">${rdFixed(montoRecibido, tenant)}</td></tr>
    <tr><td>Cambio</td><td style="text-align:right">${rdFixed(cambioDevuelto, tenant)}</td></tr>`
    : "";

  let qrSection = "";
  const issuerRnc = (tenant.rnc || "").trim();
  const dgiiIssuedAt = formatDgiiDate(factura.created_at ?? when);
  const dgiiSignedAt = formatDgiiDateTime(factura.ecf_submitted_at ?? null);
  const isE32Fc = /^E32/i.test(ncf) && Number(factura.total) < 250000;
  const canRenderDgiiQr = ncf.toUpperCase().startsWith("E") && issuerRnc !== "" && ncf !== "" && ecfSecurityCode !== "" && !!dgiiIssuedAt && (isE32Fc || !!dgiiSignedAt);
  if (ecfRejected) {
    // A rejected e-CF does not exist for DGII: its locally computed security code must not be
    // presented as a verifiable QR, and the menu QR would only distract from the rejection notice.
    qrSection = "";
  } else if (canRenderDgiiQr) {
    const verificationUrl = buildDgiiEcfQrUrl({
      issuerRnc,
      buyerRnc: clienteRnc,
      encf: ncf,
      total: Number(factura.total),
      issuedAt: dgiiIssuedAt!,
      signedAt: dgiiSignedAt || "",
      securityCode: ecfSecurityCode,
      environment: tenant.ecf_environment,
    });
    try {
      const qrDataUrl = await QRCode.toDataURL(verificationUrl, { margin: 1, width: 150 });
      qrSection = `
        <div class="divider"></div>
        <div class="center" style="margin: 12px 0 8px">
          <img src="${qrDataUrl}" style="width: 120px; height: 120px;" />
          <div style="font-size:10px;margin-top:4px;word-wrap:break-word;padding:0 10px;">
            <a href="${verificationUrl}" style="color:inherit;text-decoration:none">Verificar comprobante</a>
          </div>
          <div style="font-size:10px;margin-top:2px;">Codigo de seguridad: ${escapeHtml(ecfSecurityCode)}</div>
          ${dgiiSignedAt ? `<div style="font-size:10px;margin-top:2px;">Fecha de firma: ${escapeHtml(dgiiSignedAt)}</div>` : ""}
        </div>
      `;
    } catch (err) {
      console.error("Failed to generate DGII QR code", err);
    }
  } else if (tenant.menu_url && tenant.menu_url.trim() !== "") {
    // Non-electronic invoice -> show Menu QR if available
    try {
      const qrDataUrl = await QRCode.toDataURL(tenant.menu_url, { margin: 1, width: 150 });
      qrSection = `
        <div class="divider"></div>
        <div class="center" style="margin: 12px 0 8px">
          <img src="${qrDataUrl}" style="width: 120px; height: 120px;" />
          <div style="font-size:11px;margin-top:4px;word-wrap:break-word;padding:0 10px;">
            ¡Escanea para ver nuestro Menú!
          </div>
        </div>
      `;
    } catch (err) {
      console.error("Failed to generate Menu QR code", err);
    }
  }

  const body = `
    ${headerBlock(tenant)}
    <div class="divider"></div>
    <table>
      <tr class="header-row"><td><strong>${numeroFactura === 0 ? "Pre-cuenta" : "Factura"}</strong></td><td style="text-align:right;font-weight:bold">${numeroFactura === 0 ? "" : `#${String(numeroFactura).padStart(6, "0")}`}</td></tr>
      <tr class="header-row"><td>Fecha</td><td style="text-align:right">${escapeHtml(fechaStr)}</td></tr>
    <tr class="header-row"><td>Hora</td><td style="text-align:right">${escapeHtml(horaStr)}</td></tr>
    ${metaCliente}
    ${metaNcf}
    ${metaEcf}
    <tr class="header-row"><td>Mesa</td><td style="text-align:right">${escapeHtml(mesaLabel)}</td></tr>
    <tr class="header-row"><td>Método</td><td style="text-align:right">${escapeHtml(formatPaymentMethodLabel(factura.metodo_pago).toUpperCase())}</td></tr>
  </table>
  <div class="divider"></div>
  <table>
    <thead class="fdo-items-head"><tr><th>Desc</th><th class="r">Cant</th><th class="r">Total</th></tr></thead>
    <tbody>${itemsRows}</tbody>
  </table>
  <div class="divider"></div>
  <table>
    <tr><td>Subtotal</td><td style="text-align:right">${rdFixed(factura.subtotal, tenant)}</td></tr>
    <tr><td>ITBIS</td><td style="text-align:right">${rdFixed(factura.itbis, tenant)}</td></tr>
    ${propinaRow}
    <tr class="total-xl"><td>TOTAL</td><td style="text-align:right">${rdFixed(factura.total, tenant)}</td></tr>
    ${cashChangeRows}
  </table>
  <div class="divider"></div>
  <table>
    <tr class="fdo-pay-row"><td>Estado</td><td style="text-align:right;font-weight:bold">${escapeHtml(estadoEtiqueta)}</td></tr>
  </table>
  ${factura.notas ? `<div class="divider"></div><div style="font-size:14px;font-weight:600"><b>Notas:</b> ${escapeHtml(factura.notas)}</div>` : ""}
  ${qrSection}
  <div class="double-divider"></div>
  <div class="footer">
    <p style="margin:0 0 4px">¡Gracias por su compra!</p>
  </div>
  <div class="center" style="font-size:13px;font-weight:600">${escapeHtml(new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", hour12: true }))}</div>
  `;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${numeroFactura === 0 ? "Pre-cuenta" : "Factura"}</title><style>${thermalStyles(paperWidthMm)}</style></head><body>${body}</body></html>`;
}

type FacturaReceiptInput = Parameters<typeof buildFacturaReceiptHtml>[1];

const MODIFICATION_CODE_LABELS: Record<string, string> = {
  "1": "Anulación total",
  "2": "Corrección de texto",
  "3": "Corrección de montos",
  "4": "Reemplazo NCF de contingencia",
  "5": "Referencia FC",
};

/** "2026-10-10" (date column) or a full ISO timestamp -> "10-10-2026"; unparseable values are echoed. */
function formatReferenceDate(value: string | null | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnly) return `${dateOnly[3]}-${dateOnly[2]}-${dateOnly[1]}`;
  return formatDgiiDate(raw) ?? raw;
}

/**
 * DGII printed representation of an E34 credit note for the thermal printer. Same policy as the sale
 * e-CF receipt: QR + security code + signature date only once DGII accepted it; otherwise a pending line.
 */
async function buildCreditNoteReceiptHtml(
  tenant: TenantReceiptInfo,
  factura: FacturaReceiptInput,
  paperWidthMm: PaperWidthMm
): Promise<string> {
  const when = factura.created_at || new Date().toISOString();
  const { date: fechaStr, time: horaStr } = formatFacturaDateParts(when);
  const ncf = (factura.ncf || "").trim();
  const securityCode = (factura.ecf_security_code || "").trim();
  const clienteNombre = (factura.cliente_nombre || "").trim();
  const clienteRnc = (factura.cliente_rnc || "").trim();
  const issuerRnc = (tenant.rnc || "").trim();
  const accepted = factura.ecf_status === "accepted";
  const issuedAt = formatDgiiDate(when);
  const signedAt = formatDgiiDateTime(factura.ecf_submitted_at ?? null);

  const itemsRows = (factura.items ?? [])
    .map((item) => {
      const pu = Number(item.precio_unitario ?? 0);
      const line = Number(item.subtotal ?? item.cantidad * pu);
      const optionsLine = formatFacturaItemOptionsLine(item);
      const optionsRow = optionsLine
        ? `
    <tr><td colspan="3" class="fdo-item-options" style="font-size:12px;font-weight:500;color:#444;padding:1px 0 2px">${escapeHtml(optionsLine)}</td></tr>`
        : "";
      return `
    <tr><td colspan="3" class="fdo-item-name">${escapeHtml(item.nombre)}</td></tr>${optionsRow}
    <tr class="fdo-item-sub"><td colspan="2">${rdFixed(pu, tenant)} × ${item.cantidad}</td><td style="text-align:right;font-weight:bold">${rdFixed(line, tenant)}</td></tr>`;
    })
    .join("");

  const codeKey = String(factura.ref_codigo_modificacion ?? "").trim();
  const codeLabel = codeKey ? MODIFICATION_CODE_LABELS[codeKey] ?? `Código ${codeKey}` : null;
  const refDate = formatReferenceDate(factura.ref_fecha_emision);
  const razon = (factura.ref_razon_modificacion || "").trim();
  const refRows = [
    `<tr class="header-row"><td>NCF modificado</td><td style="text-align:right;font-weight:bold;font-size:14px">${escapeHtml((factura.ref_ncf || "").trim() || "-")}</td></tr>`,
    refDate ? `<tr class="header-row"><td>Fecha NCF modificado</td><td style="text-align:right">${escapeHtml(refDate)}</td></tr>` : "",
    codeLabel ? `<tr class="header-row"><td>Modificación</td><td style="text-align:right">${escapeHtml(codeLabel)}</td></tr>` : "",
    razon ? `<tr class="header-row"><td>Razón</td><td style="text-align:right">${escapeHtml(razon)}</td></tr>` : "",
  ].join("");

  let qrBlock = "";
  if (accepted && securityCode !== "" && issuerRnc !== "" && ncf !== "" && issuedAt && signedAt) {
    const verificationUrl = buildDgiiEcfQrUrl({
      issuerRnc,
      buyerRnc: clienteRnc,
      encf: ncf,
      total: Number(factura.total),
      issuedAt,
      signedAt,
      securityCode,
      environment: tenant.ecf_environment,
    });
    try {
      const qrDataUrl = await QRCode.toDataURL(verificationUrl, { margin: 1, width: 150 });
      qrBlock = `
        <div class="divider"></div>
        <div class="center" style="margin: 12px 0 8px">
          <img src="${qrDataUrl}" style="width: 120px; height: 120px;" />
          <div style="font-size:10px;margin-top:4px;word-wrap:break-word;padding:0 10px;">
            <a href="${verificationUrl}" style="color:inherit;text-decoration:none">Verificar comprobante</a>
          </div>
          <div style="font-size:10px;margin-top:2px;">Codigo de seguridad: ${escapeHtml(securityCode)}</div>
          <div style="font-size:10px;margin-top:2px;">Fecha de firma: ${escapeHtml(signedAt)}</div>
        </div>`;
    } catch (err) {
      console.error("Failed to generate DGII QR code", err);
    }
  }

  const fiscalRow = accepted
    ? ""
    : isEcfRejectedStatus(factura.ecf_status)
    ? `<tr class="header-row"><td>Estado e-CF</td><td style="text-align:right;font-weight:bold;font-size:13px">RECHAZADO POR DGII</td></tr>`
    : `<tr class="header-row"><td colspan="2" style="text-align:center;font-weight:bold;font-size:12px;padding:6px 0;border:1px dashed #000">Pendiente de aceptación DGII. La validez fiscal se confirmará al sincronizar.</td></tr>`;

  const body = `
    ${headerBlock(tenant)}
    <h2>NOTA DE CRÉDITO ELECTRÓNICA</h2>
    <div class="divider"></div>
    <table>
      <tr class="header-row"><td>e-NCF</td><td style="text-align:right;font-weight:bold;font-size:14px">${escapeHtml(ncf)}</td></tr>
      <tr class="header-row"><td>Fecha</td><td style="text-align:right">${escapeHtml(fechaStr)}</td></tr>
      <tr class="header-row"><td>Hora</td><td style="text-align:right">${escapeHtml(horaStr)}</td></tr>
      ${clienteNombre ? `<tr class="header-row"><td>Cliente</td><td style="text-align:right">${escapeHtml(clienteNombre)}</td></tr>` : ""}
      ${clienteRnc ? `<tr class="header-row"><td>RNC/Céd.</td><td style="text-align:right">${escapeHtml(clienteRnc)}</td></tr>` : ""}
    </table>
    <div class="divider"></div>
    <table>${refRows}</table>
    <div class="divider"></div>
    <table>
      <thead class="fdo-items-head"><tr><th>Desc</th><th class="r">Cant</th><th class="r">Total</th></tr></thead>
      <tbody>${itemsRows}</tbody>
    </table>
    <div class="divider"></div>
    <table>
      <tr><td>Subtotal</td><td style="text-align:right">${rdFixed(factura.subtotal, tenant)}</td></tr>
      <tr><td>ITBIS</td><td style="text-align:right">${rdFixed(factura.itbis, tenant)}</td></tr>
      <tr class="total-xl"><td>TOTAL</td><td style="text-align:right">${rdFixed(factura.total, tenant)}</td></tr>
    </table>
    ${fiscalRow ? `<div class="divider"></div><table>${fiscalRow}</table>` : ""}
    ${qrBlock}
    <div class="double-divider"></div>
  `;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Nota de crédito</title><style>${thermalStyles(paperWidthMm)}</style></head><body>${body}</body></html>`;
}

interface OrderSlipFormatOptions {
  title: string;
  docTitle: string;
  numberLabel: string;
  notePrefix: string;
  footerText: string;
}

export interface OrderSlipItem {
  nombre: string;
  cantidad: number;
  precio?: number;
  categoria?: string;
  notas?: string;
  opciones?: unknown;
}

export interface DispatchSlipReceiptData {
  id?: string | null;
  numero_comanda?: number | null;
  numero_pedido?: number | string | null;
  mesa_numero: number | null;
  mesa_label?: string | null;
  items: Array<OrderSlipItem>;
  notas?: string | null;
  created_at?: string | null;
}

function buildOrderSlipBaseHtml(
  tenant: TenantReceiptInfo,
  slip: DispatchSlipReceiptData,
  paperWidthMm: PaperWidthMm,
  opts: OrderSlipFormatOptions
): string {
  const when = slip.created_at || new Date().toISOString();
  const { date: fechaStr, time: horaStr } = formatFacturaDateParts(when);
  const rawNum =
    slip.numero_pedido != null
      ? slip.numero_pedido
      : slip.numero_comanda != null
        ? slip.numero_comanda
        : slip.id
          ? slip.id.slice(0, 8).toUpperCase()
          : null;
  const num = rawNum != null ? (typeof rawNum === "number" ? String(rawNum).padStart(4, "0") : String(rawNum)) : "—";
  const mesaLabel =
    slip.mesa_label != null && slip.mesa_label.trim() !== ""
      ? slip.mesa_label.trim()
      : slip.mesa_numero != null && slip.mesa_numero !== 0
        ? String(slip.mesa_numero)
        : slip.mesa_numero === 0
          ? "Para llevar"
          : "—";

  const rows = slip.items
    .map((it) => {
      const cat = (it.categoria || "").trim();
      const catCell =
        cat !== ""
          ? `<span style="font-size:14px">[${escapeHtml(cat)}]</span>`
          : `<span style="font-size:14px">—</span>`;
      const optionLines = parseOrderSlipOptions(it.opciones)
        .map((opt) => {
          const optText = opt.quantity > 1 ? `${opt.quantity}x ${opt.optionName}` : opt.optionName;
          return `<tr><td colspan="2" class="fdo-item-sub" style="padding:0 0 2px 10px;font-size:13px">&gt; ${escapeHtml(
            optText
          )}</td></tr>`;
        })
        .join("");
      const notasLine = (it.notas || "").trim()
        ? `<tr><td colspan="2" class="fdo-item-sub" style="padding-top:0;padding-bottom:6px;font-size:13px">↳ ${escapeHtml(
            (it.notas || "").trim()
          )}</td></tr>`
        : "";
      return `
    <tr><td colspan="2" class="fdo-item-name">${escapeHtml(it.nombre)}</td></tr>
    <tr class="fdo-item-sub">
      <td>${catCell}</td>
      <td style="text-align:right;font-weight:bold;font-size:17px">${it.cantidad}×</td>
    </tr>${optionLines}${notasLine}`;
    })
    .join("");

  const body = `
  ${headerBlock(tenant)}
  <div class="divider"></div>
  <h2>${escapeHtml(opts.title)}</h2>
  <table>
    <tr class="header-row"><td><strong>${escapeHtml(opts.numberLabel)}</strong></td><td style="text-align:right;font-weight:bold">#${escapeHtml(num)}</td></tr>
    <tr class="header-row"><td>Fecha</td><td style="text-align:right">${escapeHtml(fechaStr)}</td></tr>
    <tr class="header-row"><td>Hora</td><td style="text-align:right">${escapeHtml(horaStr)}</td></tr>
    <tr class="header-row"><td>Mesa</td><td style="text-align:right;font-weight:bold">${escapeHtml(mesaLabel)}</td></tr>
  </table>
  <div class="divider"></div>
  <table>
    <thead class="fdo-items-head"><tr><th>Plato</th><th class="r">Cant.</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  ${slip.notas ? `<div class="divider"></div><div style="font-size:14px;font-weight:600"><b>${escapeHtml(opts.notePrefix)}:</b> ${escapeHtml(slip.notas)}</div>` : ""}
  <div class="double-divider"></div>
  <div class="footer">
    <p style="margin:0 0 4px">${escapeHtml(opts.footerText)}</p>
    <p style="margin:0;font-size:13px;font-weight:600">Cloudix OS</p>
  </div>
  <div class="divider"></div>
  <div class="center" style="font-size:13px;font-weight:600">${escapeHtml(new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", hour12: true }))}</div>
  `;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(opts.docTitle)}</title><style>${thermalStyles(paperWidthMm)}</style></head><body>${body}</body></html>`;
}

export function buildComandaReceiptHtml(
  tenant: TenantReceiptInfo,
  comanda: {
    id: string;
    numero_comanda?: number | null;
    mesa_numero: number | null;
    items: Array<OrderSlipItem>;
    notas?: string | null;
    created_at?: string | null;
  },
  paperWidthMm: PaperWidthMm
): string {
  return buildOrderSlipBaseHtml(tenant, comanda, paperWidthMm, {
    title: "COMANDA — COCINA",
    docTitle: "Comanda",
    numberLabel: "Comanda",
    notePrefix: "Nota cocina",
    footerText: "Preparar en orden de llegada",
  });
}

export function buildDispatchSlipHtml(
  tenant: TenantReceiptInfo,
  slip: DispatchSlipReceiptData,
  paperWidthMm: PaperWidthMm
): string {
  return buildOrderSlipBaseHtml(tenant, slip, paperWidthMm, {
    title: "PEDIDO",
    docTitle: "Pedido",
    numberLabel: "Pedido",
    notePrefix: "Nota",
    footerText: "Despachar en orden de llegada",
  });
}

/** Una línea de ítem para ticket de separar cuenta (mismo estilo que factura térmica). */
export function buildThermalSplitLineHtml(
  platoNombre: string,
  cantidad: number,
  importeLinea: number,
  currencyCode: "DOP" | "ARS" = "DOP"
): string {
  const line = Number(importeLinea);
  const symbol = currencyCode === "ARS" ? "AR$" : "RD$";
  return `
    <tr><td colspan="2" class="fdo-item-name">${escapeHtml(platoNombre)}</td></tr>
    <tr class="fdo-item-sub">
      <td>${cantidad}×</td>
      <td style="text-align:right;font-weight:bold">${symbol} ${line.toFixed(2)}</td>
    </tr>`;
}

function splitSection(
  tenant: TenantReceiptInfo,
  opts: {
    mesaNumero: number | null;
    personIndex: number;
    splitParts: number;
    rowsHtml: string;
    totalLine: string;
    pageBreakBefore: boolean;
  }
): string {
  const mesa = opts.mesaNumero != null ? `Mesa ${opts.mesaNumero}` : "Para llevar";
  const br = opts.pageBreakBefore ? ' style="page-break-before:always"' : "";
  return `
  <section${br}>
  ${headerBlock(tenant)}
  <div class="divider"></div>
  <h2>SEPARAR CUENTA</h2>
  <table>
    <tr class="header-row"><td>Ubicación</td><td style="text-align:right;font-weight:bold">${escapeHtml(mesa)}</td></tr>
    <tr class="header-row"><td>Parte</td><td style="text-align:right;font-weight:bold">Persona ${opts.personIndex} de ${opts.splitParts}</td></tr>
  </table>
  <div class="divider"></div>
  <table>
    <thead class="fdo-items-head"><tr><th>Concepto</th><th class="r">Importe</th></tr></thead>
    <tbody>${opts.rowsHtml}</tbody>
  </table>
  <div class="divider"></div>
  <table><tr class="total-xl"><td>TOTAL</td><td style="text-align:right">${opts.totalLine}</td></tr></table>
  <div class="double-divider"></div>
  <div class="footer" style="font-size:13px">Cloudix OS — cuenta dividida</div>
  </section>`;
}

/** Varias copias de cuenta dividida en un solo documento (saltos de página entre personas). */
export function buildSplitTicketHtml(
  tenant: TenantReceiptInfo,
  parts: Array<{ personIndex: number; splitParts: number; rowsHtml: string; totalLine: string }>,
  mesaNumero: number | null,
  paperWidthMm: PaperWidthMm
): string {
  const sections = parts.map((p, i) =>
    splitSection(tenant, {
      ...p,
      mesaNumero,
      pageBreakBefore: i > 0,
    })
  );
  const body = sections.join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Split</title><style>${thermalStyles(paperWidthMm)}</style></head><body>${body}</body></html>`;
}

/** Resumen para ticket térmico de cierre de día / caja. */
export interface CierreDiaThermalData {
  /** Fecha del día operativo (texto local). */
  fechaOperacion: string;
  cicloNumero?: number;
  /** Momento en que se generó el reporte (texto, respaldo). */
  generadoEn: string;
  /** ISO para Fecha/Hora en zona DO (misma lógica que factura/comanda). */
  generadoAtIso?: string;
  abiertoAtIso?: string;
  cerradoAtIso?: string;
  facturasPagadas: number;
  facturasPendientes?: number;
  totalPagado: number;
  subtotalPagado: number;
  itbisPagado: number;
  propinaPagado?: number;
  /** Sold on credit in the cycle: not collected yet, so it is outside the total. */
  totalCredito?: number;
  gastosTotal?: number;
  gastosCantidad?: number;
  netoOperativo?: number;
  efectivoInicial?: number;
  cajaEsperada?: number;
  /** Filas ordenadas para el ticket. */
  porMetodo: Array<{ etiqueta: string; cantidad: number; total: number }>;
  ticketPromedioPagado?: number;
}

function rd(n: number, tenant: TenantReceiptInfo): string {
  return `${currencySymbol(tenant)} ${Number(n).toLocaleString(currencyLocale(tenant), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function buildCierreDiaReceiptHtml(
  tenant: TenantReceiptInfo,
  data: CierreDiaThermalData,
  paperWidthMm: PaperWidthMm
): string {
  const metodoRows = data.porMetodo
    .map(
      (m) => `
    <tr class="fdo-item-sub">
      <td style="width:55%">${escapeHtml(m.etiqueta)}</td>
      <td style="width:20%;text-align:center;font-weight:bold">${m.cantidad}</td>
      <td style="width:25%;text-align:right;font-weight:bold">${rd(m.total, tenant)}</td>
    </tr>`
    )
    .join("");

  const genIso = data.generadoAtIso?.trim();
  const genParts = genIso ? formatFacturaDateParts(genIso) : null;
  const abiertoParts = data.abiertoAtIso?.trim() ? formatFacturaDateParts(data.abiertoAtIso) : null;
  const cerradoParts = data.cerradoAtIso?.trim() ? formatFacturaDateParts(data.cerradoAtIso) : null;
  const generadoRows = genParts
    ? `
    <tr class="header-row"><td>Impreso — Fecha</td><td style="text-align:right;font-size:14px">${escapeHtml(genParts.date)}</td></tr>
    <tr class="header-row"><td>Impreso — Hora</td><td style="text-align:right;font-size:14px">${escapeHtml(genParts.time)}</td></tr>`
    : `<tr class="header-row"><td>Generado</td><td style="text-align:right;font-size:14px">${escapeHtml(data.generadoEn)}</td></tr>`;
  const cicloRows = `
    ${
      data.cicloNumero != null
        ? `<tr class="header-row"><td>Ciclo</td><td style="text-align:right;font-weight:bold;font-size:14px">#${data.cicloNumero}</td></tr>`
        : ""
    }
    ${
      abiertoParts
        ? `<tr class="header-row"><td>Apertura</td><td style="text-align:right;font-size:14px">${escapeHtml(abiertoParts.date)} ${escapeHtml(abiertoParts.time)}</td></tr>`
        : ""
    }
    ${
      cerradoParts
        ? `<tr class="header-row"><td>Cierre</td><td style="text-align:right;font-size:14px">${escapeHtml(cerradoParts.date)} ${escapeHtml(cerradoParts.time)}</td></tr>`
        : ""
    }`;

  const body = `
  ${headerBlock(tenant)}
  <div class="divider"></div>
  <h2>CIERRE DE DÍA</h2>
  <table>
    <tr class="header-row"><td><strong>Día operativo</strong></td><td style="text-align:right;font-weight:bold;font-size:14px">${escapeHtml(data.fechaOperacion)}</td></tr>
    ${cicloRows}
    ${generadoRows}
  </table>
  <div class="double-divider"></div>
  <table>
    <tr class="header-row"><td>Facturas emitidas</td><td style="text-align:right;font-weight:bold">${data.facturasPagadas}</td></tr>
  </table>
  <div class="divider"></div>
  <table>
    <tr class="total-xl"><td>TOTAL COBRADO</td><td style="text-align:right">${rd(data.totalPagado, tenant)}</td></tr>
    <tr class="header-row"><td>Subtotal</td><td style="text-align:right">${rd(data.subtotalPagado, tenant)}</td></tr>
    <tr class="header-row"><td>ITBIS</td><td style="text-align:right">${rd(data.itbisPagado, tenant)}</td></tr>
    ${(data.propinaPagado ?? 0) > 0 ? `<tr class="header-row"><td>Propina legal</td><td style="text-align:right">${rd(data.propinaPagado ?? 0, tenant)}</td></tr>` : ""}
    ${(data.totalCredito ?? 0) > 0 ? `<tr class="header-row"><td>Vendido a crédito</td><td style="text-align:right">${rd(data.totalCredito ?? 0, tenant)}</td></tr>` : ""}
    <tr class="header-row"><td>Efectivo inicial</td><td style="text-align:right">${rd(data.efectivoInicial ?? 0, tenant)}</td></tr>
    <tr class="header-row"><td>Caja esperada</td><td style="text-align:right;font-weight:bold">${rd(data.cajaEsperada ?? data.totalPagado - (data.gastosTotal ?? 0), tenant)}</td></tr>
  </table>
  ${
    (data.gastosTotal ?? 0) > 0
      ? `
  <div class="divider"></div>
  <table>
    <tr class="header-row"><td>Gastos del ciclo</td><td style="text-align:right;font-weight:bold">${rd(data.gastosTotal ?? 0, tenant)}</td></tr>
    <tr class="header-row"><td>Registros de gasto</td><td style="text-align:right">${data.gastosCantidad ?? 0}</td></tr>
    <tr class="total-xl"><td>NETO OPERATIVO</td><td style="text-align:right">${rd(data.netoOperativo ?? data.totalPagado - (data.gastosTotal ?? 0), tenant)}</td></tr>
  </table>`
      : ""
  }
  <div class="double-divider"></div>
  <table>
    <thead class="fdo-items-head"><tr><th>Método</th><th class="c">#</th><th class="r">Total</th></tr></thead>
    <tbody>${metodoRows || `<tr><td colspan="3" class="center" style="font-size:14px;padding:6px 0;font-weight:600">Sin ventas pagadas</td></tr>`}</tbody>
  </table>
  <div class="double-divider"></div>
  <div class="footer">
    <p style="margin:0 0 4px">Conserve para control interno</p>
    <p style="margin:6px 0 0;font-size:13px;font-weight:600">Cloudix OS — Cierre</p>
  </div>
  <div class="divider"></div>
  <div class="center" style="font-size:13px;font-weight:600">${escapeHtml(new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", hour12: true }))}</div>
  `;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Cierre día</title><style>${thermalStyles(paperWidthMm)}</style></head><body>${body}</body></html>`;
}

export interface NominaReceiptData {
  empleadoNombre: string;
  empleadoCargo?: string | null;
  empleadoIdentificacion?: string | null;
  periodo: string;
  frecuencia?: string | null;
  fechaPagoIso?: string | null;
  metodoPago?: string | null;
  salarioBase: number;
  adicionales?: number;
  deducciones?: number;
  totalDebido: number;
  montoPagado: number;
  balancePendiente?: number;
  notas?: string | null;
  ajustesDetalle?: Array<{ descripcion: string; monto: number; tipo: "adicion" | "deduccion" }>;
}

export function buildNominaReceiptHtml(
  tenant: TenantReceiptInfo,
  data: NominaReceiptData,
  paperWidthMm: PaperWidthMm
): string {
  const when = data.fechaPagoIso || new Date().toISOString();
  const { date: fechaStr, time: horaStr } = formatFacturaDateParts(when);

  const freqLabel = (data.frecuencia || "").toLowerCase();
  const frecuenciaText =
    freqLabel === "monthly" || freqLabel === "mensual"
      ? "Mensual"
      : freqLabel === "biweekly" || freqLabel === "quincenal"
      ? "Quincenal"
      : freqLabel === "weekly" || freqLabel === "semanal"
      ? "Semanal"
      : data.frecuencia || "Mensual";

  const deduccionesItems = (data.ajustesDetalle || []).filter((aj) => aj.tipo === "deduccion");
  const adicionalesItems = (data.ajustesDetalle || []).filter((aj) => aj.tipo === "adicion");

  const body = `
  ${headerBlock(tenant)}
  <div class="divider"></div>
  <h2>RECIBO DE NÓMINA</h2>
  <table>
    <tr class="header-row"><td><strong>Empleado</strong></td><td style="text-align:right;font-weight:bold;font-size:15px">${escapeHtml(data.empleadoNombre)}</td></tr>
    ${data.empleadoCargo ? `<tr class="header-row"><td>Cargo</td><td style="text-align:right">${escapeHtml(data.empleadoCargo)}</td></tr>` : ""}
    ${data.empleadoIdentificacion ? `<tr class="header-row"><td>Cédula/ID</td><td style="text-align:right">${escapeHtml(data.empleadoIdentificacion)}</td></tr>` : ""}
    <tr class="header-row"><td>Período</td><td style="text-align:right;font-weight:bold">${escapeHtml(data.periodo)}</td></tr>
    <tr class="header-row"><td>Modalidad</td><td style="text-align:right">${escapeHtml(frecuenciaText)}</td></tr>
    <tr class="header-row"><td>Fecha de pago</td><td style="text-align:right">${escapeHtml(fechaStr)} ${escapeHtml(horaStr)}</td></tr>
    ${data.metodoPago ? `<tr class="header-row"><td>Método</td><td style="text-align:right">${escapeHtml(formatPaymentMethodLabel(data.metodoPago).toUpperCase())}</td></tr>` : ""}
  </table>
  <div class="divider"></div>
  <table>
    <tr class="header-row"><td>Salario del período</td><td style="text-align:right">${rd(data.salarioBase, tenant)}</td></tr>
    ${
      adicionalesItems.length > 0
        ? adicionalesItems
            .map(
              (a) =>
                `<tr class="header-row"><td>(+) ${escapeHtml(a.descripcion)}</td><td style="text-align:right;color:#000">+${rd(a.monto, tenant)}</td></tr>`
            )
            .join("")
        : (data.adicionales ?? 0) > 0
        ? `<tr class="header-row"><td>(+) Bonificación</td><td style="text-align:right;color:#000">+${rd(data.adicionales ?? 0, tenant)}</td></tr>`
        : ""
    }
    ${
      deduccionesItems.length > 0
        ? deduccionesItems
            .map(
              (d) =>
                `<tr class="header-row"><td>(-) ${escapeHtml(d.descripcion)}</td><td style="text-align:right;color:#000">-${rd(d.monto, tenant)}</td></tr>`
            )
            .join("")
        : (data.deducciones ?? 0) > 0
        ? `<tr class="header-row"><td>(-) Descuento</td><td style="text-align:right;color:#000">-${rd(data.deducciones ?? 0, tenant)}</td></tr>`
        : ""
    }
    <tr class="header-row"><td><strong>Total devengado</strong></td><td style="text-align:right;font-weight:bold">${rd(data.totalDebido, tenant)}</td></tr>
  </table>
  <div class="divider"></div>
  <table>
    <tr class="total-xl"><td>TOTAL PAGADO</td><td style="text-align:right">${rd(data.montoPagado, tenant)}</td></tr>
    ${
      (data.balancePendiente ?? 0) > 0
        ? `<tr class="header-row"><td style="color:#000">Balance pendiente</td><td style="text-align:right;font-weight:bold;color:#000">${rd(data.balancePendiente ?? 0, tenant)}</td></tr>`
        : ""
    }
  </table>
  ${data.notas ? `<div class="divider"></div><div style="font-size:13px;font-weight:600"><b>Notas:</b> ${escapeHtml(data.notas)}</div>` : ""}
  <div class="divider"></div>
  <table style="margin-top:22px;margin-bottom:8px">
    <tr>
      <td style="width:46%;text-align:center;vertical-align:bottom;padding-top:28px;border-top:1px dashed #000;font-size:12px;font-weight:600">
        Firma del Empleado
      </td>
      <td style="width:8%"></td>
      <td style="width:46%;text-align:center;vertical-align:bottom;padding-top:28px;border-top:1px dashed #000;font-size:12px;font-weight:600">
        Firma Autorizada
      </td>
    </tr>
  </table>
  <div class="double-divider"></div>
  <div class="footer">
    <p style="margin:0 0 4px">Comprobante de Pago de Nómina</p>
    <p style="margin:4px 0 0;font-size:12px;font-weight:600">Cloudix OS — Nómina</p>
  </div>
  <div class="divider"></div>
  <div class="center" style="font-size:12px;font-weight:600">${escapeHtml(new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", hour12: true }))}</div>
  `;

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Comprobante de Nómina - ${escapeHtml(data.empleadoNombre)}</title><style>${thermalStyles(paperWidthMm)}</style></head><body>${body}</body></html>`;
}

