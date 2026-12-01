import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  saveFile: vi.fn(),
  openBrowserPrint: vi.fn(),
}));

vi.mock("../../features/fiscal/lib/saveFile", () => ({ saveFile: mocks.saveFile }));
vi.mock("./thermalPrint", () => ({ openBrowserPrint: mocks.openBrowserPrint }));

import { exportReceiptHtmlToPdf } from "./receiptPdf";

const HTML = "<html><body>Factura</body></html>";

describe("exportReceiptHtmlToPdf", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("window", {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the receipt HTML on desktop and saves it as a PDF file", async () => {
    const data = new Uint8Array([37, 80, 68, 70]);
    const htmlToPdf = vi.fn().mockResolvedValue({ ok: true, data });
    vi.stubGlobal("window", { electronAPI: { htmlToPdf } });

    const result = await exportReceiptHtmlToPdf(HTML, 80, "Factura-E310000000006.pdf");

    expect(result).toEqual({ ok: true, mode: "file" });
    expect(htmlToPdf).toHaveBeenCalledWith({ html: HTML, paperWidthMm: 80 });
    expect(mocks.saveFile).toHaveBeenCalledWith("Factura-E310000000006.pdf", data, "application/pdf");
    expect(mocks.openBrowserPrint).not.toHaveBeenCalled();
  });

  it("returns the main-process error and saves nothing when rendering fails", async () => {
    const htmlToPdf = vi.fn().mockResolvedValue({ ok: false, error: "Tiempo de generación del PDF agotado" });
    vi.stubGlobal("window", { electronAPI: { htmlToPdf } });

    const result = await exportReceiptHtmlToPdf(HTML, 58, "Factura-000001.pdf");

    expect(result).toEqual({ ok: false, error: "Tiempo de generación del PDF agotado" });
    expect(mocks.saveFile).not.toHaveBeenCalled();
  });

  it("falls back to the browser print dialog when there is no desktop PDF renderer", async () => {
    const result = await exportReceiptHtmlToPdf(HTML, 80, "Factura-000001.pdf");

    expect(result).toEqual({ ok: true, mode: "print-dialog" });
    expect(mocks.openBrowserPrint).toHaveBeenCalledWith(HTML);
    expect(mocks.saveFile).not.toHaveBeenCalled();
  });
});
