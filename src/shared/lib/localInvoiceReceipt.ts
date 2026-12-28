import { buildFacturaReceiptHtml } from "./receiptTemplates";
import { readLocalMirror } from "./localFirst";
import { cacheLogoFromUrl } from "./logoCache";
import { supabase } from "./supabase";
import { describeError } from "./errorMessage";
import { loadLastKnown, saveLastKnown } from "./lastKnownCache";
import { getThermalPrintSettings, type PaperWidthMm } from "./thermalStorage";
import { printThermalHtml, type PrintThermalResult } from "./thermalPrint";
import { isEcfInvoiceDocument, extractSecurityCode } from "./fiscalPrintGate";

type ReceiptTenant = {
  nombre_negocio: string | null;
  rnc: string | null;
  direccion: string | null;
  telefono: string | null;
  logo_url: string | null;
  menu_url?: string | null;
  moneda?: string | null;
  ecf_environment?: "test" | "certification" | "production" | null;
  logo_size_px?: number | null;
  logo_offset_x?: number | null;
  logo_offset_y?: number | null;
};

const RECEIPT_TENANT_CACHE = "receipt_tenant";

export async function loadReceiptTenantForPrint(tenantId: string): Promise<ReceiptTenant | null> {
  const localTenants = await readLocalMirror<ReceiptTenant & { id: string }>(tenantId, "tenants").catch(() => []);
  const localTenant = localTenants.find((tenant) => tenant.id === tenantId);
  if (localTenant) {
    saveLastKnown(RECEIPT_TENANT_CACHE, tenantId, localTenant);
    return localTenant;
  }

  // A remote read is only a recovery path when the local tenant mirror is absent.
  let remoteError: unknown = null;
  try {
    const { data, error } = await supabase
      .from("tenants")
      .select("nombre_negocio, rnc, direccion, telefono, logo_url, menu_url, moneda, ecf_environment, logo_size_px, logo_offset_x, logo_offset_y")
      .eq("id", tenantId)
      .maybeSingle();
    if (error) remoteError = error;
    else if (data) {
      saveLastKnown(RECEIPT_TENANT_CACHE, tenantId, data);
      return data as ReceiptTenant;
    }
  } catch (e) {
    remoteError = e;
  }

  // Cloud unreachable (or tenant missing): reuse the last tenant info we printed with.
  const cached = loadLastKnown<ReceiptTenant>(RECEIPT_TENANT_CACHE, tenantId);
  if (cached) return cached;
  if (remoteError) {
    throw new Error(describeError(remoteError, "No se pudo leer la información del negocio."));
  }
  return null;
}

async function loadLocalEcfDocument(tenantId: string, facturaId: string): Promise<Record<string, unknown> | null> {
  const localDocuments = await readLocalMirror<Record<string, unknown>>(tenantId, "ecf_documents", { factura_id: facturaId }).catch(() => []);
  return localDocuments.find((document) => document.factura_id === facturaId) ?? null;
}

export type LocalInvoiceReceiptArgs = {
  tenantId: string;
  factura: Record<string, unknown>;
  numeroFactura: number;
  /** Fallback fiscal state when the local mirror has no ecf_documents row (e.g. web, or just issued). */
  ecfDocument?: Record<string, unknown> | null;
};

export type LocalInvoiceReceiptHtml =
  | { ok: true; html: string; paperWidthMm: PaperWidthMm }
  | { ok: false; error: string };

/** Builds the exact receipt HTML used by the invoice (re)print, so other outputs (PDF) match it. */
export async function buildLocalInvoiceReceiptHtml(args: LocalInvoiceReceiptArgs): Promise<LocalInvoiceReceiptHtml> {
  const [tenant, localEcfDocument] = await Promise.all([
    loadReceiptTenantForPrint(args.tenantId),
    loadLocalEcfDocument(args.tenantId, String(args.factura.id ?? "")),
  ]);
  const ecfDocument = localEcfDocument ?? args.ecfDocument ?? null;
  if (!tenant) {
    return { ok: false, error: "No se encontró información del tenant para imprimir." };
  }

  const isEcf = isEcfInvoiceDocument(args.factura);
  const securityCode =
    extractSecurityCode(ecfDocument) ||
    extractSecurityCode(args.factura);

  if (isEcf && !securityCode) {
    return {
      ok: false,
      error: "El comprobante e-CF no puede imprimirse sin código de seguridad de la DGII.",
    };
  }

  void cacheLogoFromUrl(tenant.logo_url);
  const paperWidthMm = getThermalPrintSettings().paperWidthMm;
  const html = await buildFacturaReceiptHtml(
    {
      nombre_negocio: tenant.nombre_negocio,
      rnc: tenant.rnc,
      direccion: tenant.direccion,
      telefono: tenant.telefono,
      logo_url: tenant.logo_url,
      ecf_environment: tenant.ecf_environment ?? "certification",
      menu_url: tenant.menu_url,
      moneda: tenant.moneda || "DOP",
      logo_size_px: tenant.logo_size_px,
      logo_offset_x: tenant.logo_offset_x,
      logo_offset_y: tenant.logo_offset_y,
    },
    {
      ...args.factura,
      ecf_status: (ecfDocument?.dgii_status as string) ?? ecfDocument?.status ?? args.factura.fiscal_status ?? null,
      ecf_track_id: (ecfDocument?.dgii_track_id as string) ?? (args.factura.ecf_track_id as string) ?? null,
      ecf_security_code: (ecfDocument?.dgii_security_code as string) ?? (args.factura.ecf_security_code as string) ?? null,
      ecf_submitted_at: (ecfDocument?.submitted_at as string) ?? (ecfDocument?.accepted_at as string) ?? (args.factura.ecf_submitted_at as string) ?? null,
    } as Parameters<typeof buildFacturaReceiptHtml>[1],
    args.numeroFactura,
    paperWidthMm
  );

  return { ok: true, html, paperWidthMm };
}

export async function printLocalInvoiceReceipt(args: LocalInvoiceReceiptArgs): Promise<PrintThermalResult> {
  try {
    const receipt = await buildLocalInvoiceReceiptHtml(args);
    if (!receipt.ok) return receipt;
    return printThermalHtml(receipt.html, { printType: "sales" });
  } catch (error) {
    return { ok: false, error: describeError(error, "Error de impresión.") };
  }
}
