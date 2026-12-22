import { describe, expect, it } from "vitest";
import { normalizeDeliverySurcharge, parseSurchargeAmount } from "./deliveryPricing";

describe("parseSurchargeAmount", () => {
  it("parses valid numeric values", () => {
    expect(parseSurchargeAmount(25)).toBe(25);
    expect(parseSurchargeAmount("25")).toBe(25);
    expect(parseSurchargeAmount("0")).toBe(0);
    expect(parseSurchargeAmount(0)).toBe(0);
  });

  it("returns null for invalid or missing values", () => {
    expect(parseSurchargeAmount(-1)).toBeNull();
    expect(parseSurchargeAmount("abc")).toBeNull();
    expect(parseSurchargeAmount("")).toBeNull();
    expect(parseSurchargeAmount(null)).toBeNull();
    expect(parseSurchargeAmount(undefined)).toBeNull();
    expect(parseSurchargeAmount(NaN)).toBeNull();
    expect(parseSurchargeAmount(Infinity)).toBeNull();
  });
});

describe("normalizeDeliverySurcharge", () => {
  it("falls back to 0 for invalid values and preserves valid ones", () => {
    expect(normalizeDeliverySurcharge(null)).toBe(0);
    expect(normalizeDeliverySurcharge("30")).toBe(30);
  });
});
