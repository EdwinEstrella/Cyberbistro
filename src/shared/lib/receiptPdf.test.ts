import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveFile: vi.fn(),
  rasterizeReceiptHtmlToPdf: vi.fn(),
}));

vi.mock("../../features/fiscal/lib/saveFile", () => ({ saveFile: mocks.saveFile }));
vi.mock("./receiptPdfRaster", () => ({ rasterizeReceiptHtmlToPdf: mocks.rasterizeReceiptHtmlToPdf }));

import { exportReceiptHtmlToPdf } from "./receiptPdf";

const HTML = "<html><body>Factura</body></html>";
const PDF_BYTES = new Uint8Array([37, 80, 68, 70]);

describe("exportReceiptHtmlToPdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("window", {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the receipt HTML on desktop and saves it as a PDF file", async () => {
    const htmlToPdf = vi.fn().mockResolvedValue({ ok: true, data: PDF_BYTES });
    vi.stubGlobal("window", { electronAPI: { htmlToPdf } });

    const result = await exportReceiptHtmlToPdf(HTML, 80, "Factura-E310000000006.pdf");

    expect(result).toEqual({ ok: true });
    expect(htmlToPdf).toHaveBeenCalledWith({ html: HTML, paperWidthMm: 80 });
    expect(mocks.saveFile).toHaveBeenCalledWith("Factura-E310000000006.pdf", PDF_BYTES, "application/pdf");
    expect(mocks.rasterizeReceiptHtmlToPdf).not.toHaveBeenCalled();
  });

  it("returns the main-process error and saves nothing when desktop rendering fails", async () => {
    const htmlToPdf = vi.fn().mockResolvedValue({ ok: false, error: "Tiempo de generación del PDF agotado" });
    vi.stubGlobal("window", { electronAPI: { htmlToPdf } });

    const result = await exportReceiptHtmlToPdf(HTML, 58, "Factura-000001.pdf");

    expect(result).toEqual({ ok: false, error: "Tiempo de generación del PDF agotado" });
    expect(mocks.saveFile).not.toHaveBeenCalled();
  });

  it("downloads a rasterized PDF directly when there is no desktop PDF renderer (web)", async () => {
    mocks.rasterizeReceiptHtmlToPdf.mockResolvedValue(PDF_BYTES);

    const result = await exportReceiptHtmlToPdf(HTML, 80, "Factura-000001.pdf");

    expect(result).toEqual({ ok: true });
    expect(mocks.rasterizeReceiptHtmlToPdf).toHaveBeenCalledWith(HTML, 80);
    expect(mocks.saveFile).toHaveBeenCalledWith("Factura-000001.pdf", PDF_BYTES, "application/pdf");
  });

  it("returns an error and saves nothing when the web rasterization fails", async () => {
    mocks.rasterizeReceiptHtmlToPdf.mockRejectedValue(new Error("Tiempo de carga del recibo agotado"));

    const result = await exportReceiptHtmlToPdf(HTML, 80, "Factura-000001.pdf");

    expect(result).toEqual({ ok: false, error: "Tiempo de carga del recibo agotado" });
    expect(mocks.saveFile).not.toHaveBeenCalled();
  });
});
