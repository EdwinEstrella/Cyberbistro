import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  getThermalPrintSettings: vi.fn(() => ({
    paperWidthMm: 80,
    printerName: "Main Thermal",
    kitchenPrinterName: "Kitchen Printer",
    salesPrinterName: "Sales Printer",
  })),
  observePrinterValidation: vi.fn(() => true),
  invalidatePrinterValidation: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
    info: mocks.toastInfo,
    dismiss: vi.fn(),
  },
}));

vi.mock("./thermalStorage", () => ({
  getThermalPrintSettings: mocks.getThermalPrintSettings,
}));

vi.mock("./printerValidationCache", () => ({
  observePrinterValidation: mocks.observePrinterValidation,
  invalidatePrinterValidation: mocks.invalidatePrinterValidation,
}));

import {
  enqueueThermalPrint,
  isPrintCancelledByUser,
  printThermalHtml,
  openCashDrawerForSale,
} from "./thermalPrint";

describe("thermalPrint", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("enqueueThermalPrint", () => {
    it("deduplicates queued print tasks with the same id", () => {
      let resolveFirst: (val: any) => void = () => {};
      const hangingPromise = new Promise((resolve) => {
        resolveFirst = resolve;
      });

      const firstQueued = enqueueThermalPrint({
        id: "print-dup-1",
        label: "Factura #1",
        print: () => hangingPromise as any,
      });

      const secondQueued = enqueueThermalPrint({
        id: "print-dup-1",
        label: "Factura #1",
        print: vi.fn(),
      });

      expect(firstQueued).toBe(true);
      expect(secondQueued).toBe(false);

      resolveFirst({ ok: true });
    });

    it("shows toast error when print result is not ok", async () => {
      enqueueThermalPrint({
        id: "print-fail-1",
        label: "Factura #2",
        print: async () => ({ ok: false, error: "Papel agotado" }),
      });

      // Wait for queue microtasks to finish
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mocks.toastError).toHaveBeenCalledWith(
        "Factura #2 fue guardado, pero no se pudo imprimir.",
        expect.objectContaining({
          description: expect.stringContaining("Papel agotado"),
        })
      );
    });

    it("shows a finite dismissible error toast for a real failure", async () => {
      enqueueThermalPrint({
        id: "print-fail-real",
        label: "Factura #3",
        print: async () => ({ ok: false, error: "Impresora desconectada" }),
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mocks.toastError).toHaveBeenCalledWith(
        "Factura #3 fue guardado, pero no se pudo imprimir.",
        expect.objectContaining({
          description: expect.stringContaining("Impresora desconectada"),
          duration: 15000,
          closeButton: true,
        })
      );
      expect(mocks.toastError.mock.calls[0]?.[1]?.duration).not.toBe(Infinity);
    });

    it("shows an info toast when the print result is a user cancellation", async () => {
      enqueueThermalPrint({
        id: "print-cancel-result",
        label: "Factura #4",
        print: async () => ({ ok: false, error: "Print job canceled" }),
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mocks.toastInfo).toHaveBeenCalledTimes(1);
      expect(mocks.toastInfo).toHaveBeenCalledWith(
        "Impresión cancelada.",
        expect.objectContaining({
          description: "Puedes reimprimir Factura #4 con el ID print-cancel-result.",
          duration: 6000,
        })
      );
      expect(Number.isFinite(mocks.toastInfo.mock.calls[0]?.[1]?.duration)).toBe(true);
      expect(mocks.toastError).not.toHaveBeenCalled();
    });

    it("shows an info toast when printing throws a user cancellation", async () => {
      enqueueThermalPrint({
        id: "print-cancel-throw",
        label: "Factura #5",
        print: async () => {
          throw new Error("Print job canceled");
        },
      });

      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(mocks.toastInfo).toHaveBeenCalledTimes(1);
      expect(mocks.toastInfo).toHaveBeenCalledWith(
        "Impresión cancelada.",
        expect.objectContaining({
          description: "Puedes reimprimir Factura #5 con el ID print-cancel-throw.",
          duration: 6000,
        })
      );
      expect(mocks.toastError).not.toHaveBeenCalled();
    });
  });

  describe("isPrintCancelledByUser", () => {
    it("detects both US and UK spellings of a cancelled print job", () => {
      expect(isPrintCancelledByUser("Print job canceled")).toBe(true);
      expect(isPrintCancelledByUser("Print job cancelled")).toBe(true);
    });

    it("returns false for real failures and empty messages", () => {
      expect(isPrintCancelledByUser("Impresora desconectada")).toBe(false);
      expect(isPrintCancelledByUser(null)).toBe(false);
      expect(isPrintCancelledByUser(undefined)).toBe(false);
      expect(isPrintCancelledByUser("")).toBe(false);
    });
  });

  describe("printThermalHtml", () => {
    it("dispatches print payload to electronAPI when present", async () => {
      const mockPrintThermal = vi.fn(async () => ({ ok: true }));
      vi.stubGlobal("window", {
        electronAPI: {
          printThermal: mockPrintThermal,
          listPrinters: vi.fn(async () => []),
        },
      });

      const result = await printThermalHtml("<html>receipt</html>", { printType: "sales" });

      expect(result.ok).toBe(true);
      expect(mockPrintThermal).toHaveBeenCalledWith({
        html: "<html>receipt</html>",
        deviceName: "Sales Printer",
        silent: true,
        paperWidthMm: 80,
      });
    });

    it("falls back gracefully when not in electron environment", async () => {
      vi.stubGlobal("window", {
        matchMedia: vi.fn(() => ({ matches: false })),
      });
      vi.stubGlobal("document", {
        createElement: vi.fn(() => ({
          setAttribute: vi.fn(),
          style: {},
          remove: vi.fn(),
        })),
        body: {
          appendChild: vi.fn(),
        },
      });

      const result = await printThermalHtml("<html>receipt</html>");
      expect(result.ok).toBe(true);
    });
  });

  describe("openCashDrawerForSale", () => {
    it("requires desktop environment", async () => {
      vi.stubGlobal("window", {});
      const result = await openCashDrawerForSale();
      expect(result.ok).toBe(false);
      expect(result.error).toContain("solo está disponible en la app de escritorio");
    });
  });
});
