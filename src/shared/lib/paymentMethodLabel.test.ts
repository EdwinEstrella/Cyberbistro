import { describe, expect, it } from "vitest";
import { formatPaymentMethodLabel } from "./paymentMethodLabel";

describe("formatPaymentMethodLabel", () => {
  it("maps known payment methods to user-facing Spanish labels", () => {
    expect(formatPaymentMethodLabel("efectivo")).toBe("Efectivo");
    expect(formatPaymentMethodLabel("tarjeta")).toBe("Tarjeta");
    expect(formatPaymentMethodLabel("transferencia")).toBe("Transferencia");
    expect(formatPaymentMethodLabel("digital")).toBe("Digital");
    expect(formatPaymentMethodLabel("fiado")).toBe("A crédito");
    expect(formatPaymentMethodLabel("credito")).toBe("A crédito");
    expect(formatPaymentMethodLabel("crédito")).toBe("A crédito");
  });

  it("is case-insensitive and trims surrounding whitespace", () => {
    expect(formatPaymentMethodLabel("  FIADO  ")).toBe("A crédito");
    expect(formatPaymentMethodLabel("\tEfectivo\n")).toBe("Efectivo");
    expect(formatPaymentMethodLabel("  CrÉdItO ")).toBe("A crédito");
    expect(formatPaymentMethodLabel("TARJETA")).toBe("Tarjeta");
  });

  it("capitalizes unknown non-empty values", () => {
    expect(formatPaymentMethodLabel("cheque")).toBe("Cheque");
    expect(formatPaymentMethodLabel("  vale  ")).toBe("Vale");
  });

  it("returns an empty string for null, undefined, or blank input", () => {
    expect(formatPaymentMethodLabel(null)).toBe("");
    expect(formatPaymentMethodLabel(undefined)).toBe("");
    expect(formatPaymentMethodLabel("")).toBe("");
    expect(formatPaymentMethodLabel("   ")).toBe("");
  });
});
