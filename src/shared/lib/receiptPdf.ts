import { saveFile } from "../../features/fiscal/lib/saveFile";
import { rasterizeReceiptHtmlToPdf } from "./receiptPdfRaster";

export type ReceiptPdfResult = { ok: true } | { ok: false; error: string };

const PDF_ERROR = "No se pudo generar el PDF.";

/**
 * Exports receipt HTML (the same HTML the thermal printer receives) as a PDF file download.
 * Desktop renders it with Chromium's PDF engine in the main process (vector, selectable text);
 * the web build (or a desktop build without that IPC) rasterizes it in the page instead.
 */
export async function exportReceiptHtmlToPdf(html: string, paperWidthMm: number, fileName: string): Promise<ReceiptPdfResult> {
  const htmlToPdf = window.electronAPI?.htmlToPdf;
  let bytes: Uint8Array;
  if (htmlToPdf) {
    const result = await htmlToPdf({ html, paperWidthMm });
    if (!result?.ok) return { ok: false, error: result?.error || PDF_ERROR };
    bytes = result.data;
  } else {
    try {
      bytes = await rasterizeReceiptHtmlToPdf(html, paperWidthMm);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : PDF_ERROR };
    }
  }
  saveFile(fileName, bytes, "application/pdf");
  return { ok: true };
}
