import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

const CSS_PX_PER_MM = 96 / 25.4;
const RENDER_SCALE = 2;
const LOAD_TIMEOUT_MS = 15_000;

/**
 * Browser-only receipt PDF: renders the receipt HTML in a hidden iframe of the roll width,
 * rasterizes it and wraps it in a single-page PDF of the same width (no print dialog).
 */
export async function rasterizeReceiptHtmlToPdf(html: string, paperWidthMm: number): Promise<Uint8Array> {
  const widthPx = Math.round(paperWidthMm * CSS_PX_PER_MM);
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = `position:fixed;left:-10000px;top:0;width:${widthPx}px;height:10px;border:0;visibility:hidden;`;
  document.body.appendChild(iframe);
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Tiempo de carga del recibo agotado")), LOAD_TIMEOUT_MS);
      iframe.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      iframe.srcdoc = html;
    });
    const doc = iframe.contentDocument;
    if (!doc?.body) throw new Error("No se pudo preparar el recibo");
    await Promise.all(
      Array.from(doc.images)
        .filter((img) => !img.complete)
        .map((img) => new Promise((done) => { img.onload = done; img.onerror = done; }))
    );
    const heightPx = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
    iframe.style.height = `${heightPx}px`;

    const canvas = await html2canvas(doc.body, {
      backgroundColor: "#ffffff",
      scale: RENDER_SCALE,
      useCORS: true,
      width: widthPx,
      windowWidth: widthPx,
      height: heightPx,
      windowHeight: heightPx,
    });
    const heightMm = (canvas.height / canvas.width) * paperWidthMm;
    const pdf = new jsPDF({ unit: "mm", format: [paperWidthMm, heightMm], orientation: "portrait", compress: true });
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, paperWidthMm, heightMm);
    return new Uint8Array(pdf.output("arraybuffer"));
  } finally {
    iframe.remove();
  }
}
