import { saveFile } from "../../features/fiscal/lib/saveFile";
import { openBrowserPrint } from "./thermalPrint";

export type ReceiptPdfResult = { ok: true; mode: "file" | "print-dialog" } | { ok: false; error: string };

/**
 * Exports receipt HTML (the same HTML the thermal printer receives) as a PDF.
 * Desktop renders it in the main process and saves the file; the web build has no PDF renderer,
 * so it opens the browser print dialog where the user can choose "Guardar como PDF".
 */
export async function exportReceiptHtmlToPdf(html: string, paperWidthMm: number, fileName: string): Promise<ReceiptPdfResult> {
  const htmlToPdf = window.electronAPI?.htmlToPdf;
  if (!htmlToPdf) {
    openBrowserPrint(html);
    return { ok: true, mode: "print-dialog" };
  }

  const result = await htmlToPdf({ html, paperWidthMm });
  if (!result?.ok) {
    return { ok: false, error: result?.error || "No se pudo generar el PDF." };
  }
  saveFile(fileName, result.data, "application/pdf");
  return { ok: true, mode: "file" };
}
