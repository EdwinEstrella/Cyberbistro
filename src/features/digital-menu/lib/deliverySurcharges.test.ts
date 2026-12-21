import { describe, expect, it } from "vitest";
import {
  buildDeliverySurchargesPayload,
  collectDeliverySurchargeCategories,
  deliverySurchargeFormValuesFromSettings,
  mergeDeliverySurchargeCategories,
  parseDeliverySurchargeInput,
} from "./deliverySurcharges";

describe("deliverySurcharges helpers", () => {
  it("collects distinct categories case-insensitively with General fallback", () => {
    expect(
      collectDeliverySurchargeCategories([
        { categoria: "Platos Fuertes" },
        { categoria: "  Bebidas " },
        { categoria: "" },
        { categoria: "bebidas" },
        { categoria: "platos fuertes" },
        {},
      ])
    ).toEqual(["Bebidas", "General", "Platos Fuertes"]);
  });

  it("merges catalog categories with existing form keys", () => {
    expect(
      mergeDeliverySurchargeCategories(["Bebidas", "Platos Fuertes"], {
        "Platos Fuertes": "25",
        "Categoría Antigua": "10",
      })
    ).toEqual(["Bebidas", "Platos Fuertes", "Categoría Antigua"]);
  });

  it("parses saved settings values into form strings and sanitizes them", () => {
    expect(
      deliverySurchargeFormValuesFromSettings({
        "Platos Fuertes": 25,
        Bebidas: 5.5,
        Negativo: -1,
        Texto: "abc",
      })
    ).toEqual({ "Platos Fuertes": "25", Bebidas: "5.5" });
    expect(deliverySurchargeFormValuesFromSettings(null)).toEqual({});
    expect(deliverySurchargeFormValuesFromSettings([1, 2])).toEqual({});
  });

  it("parses individual inputs according to SQL numeric rules", () => {
    expect(parseDeliverySurchargeInput("")).toEqual({ valid: true, value: 0 });
    expect(parseDeliverySurchargeInput(" 25 ")).toEqual({ valid: true, value: 25 });
    expect(parseDeliverySurchargeInput("5.25")).toEqual({ valid: true, value: 5.25 });
    expect(parseDeliverySurchargeInput("-1").valid).toBe(false);
    expect(parseDeliverySurchargeInput("abc").valid).toBe(false);
    expect(parseDeliverySurchargeInput("1e3").valid).toBe(false);
  });

  it("builds payload omitting empty and zero values and reports errors", () => {
    expect(
      buildDeliverySurchargesPayload({
        "Platos Fuertes": "25",
        Bebidas: "",
        Postres: "0",
        "  ": "10",
      })
    ).toEqual({
      valid: true,
      surcharges: { "Platos Fuertes": 25 },
      errors: {},
      firstError: undefined,
    });

    const invalid = buildDeliverySurchargesPayload({ Bebidas: "-2" });
    expect(invalid.valid).toBe(false);
    expect(invalid.surcharges).toEqual({});
    expect(invalid.errors).toEqual({
      Bebidas: "Ingresa un monto válido mayor o igual a 0.",
    });
    expect(invalid.firstError).toBe("Ingresa un monto válido mayor o igual a 0.");
  });
});
