import { describe, expect, it } from "vitest";
import {
  computeInventoryDeductions,
  extractOptionIdsFromInvoiceItems,
} from "./inventoryDeductions";

describe("inventoryDeductions", () => {
  it("extracts unique option_ids from items with positive quantity", () => {
    const ids = extractOptionIdsFromInvoiceItems([
      {
        plato_id: 1,
        cantidad: 2,
        opciones: [
          { option_id: "opt-a", quantity: 1 },
          { option_id: "opt-b", quantity: 2 },
        ],
      },
      {
        plato_id: 2,
        cantidad: 1,
        opciones: JSON.stringify([{ option_id: "opt-b", quantity: 1 }, { option_id: "opt-c", quantity: 1 }]),
      },
      {
        plato_id: 3,
        cantidad: 0,
        opciones: [{ option_id: "opt-ignored", quantity: 1 }],
      },
    ]);

    expect(ids).toEqual(["opt-a", "opt-b", "opt-c"]);
  });

  it("deducts both dish recipe and option recipe", () => {
    const result = computeInventoryDeductions({
      items: [
        {
          plato_id: 10,
          cantidad: 1,
          opciones: [{ option_id: "opt-bacon", quantity: 1 }],
        },
      ],
      dishRecipes: [{ plato_id: 10, insumo_id: "ins-beef", cantidad: 0.5 }],
      optionRecipes: [{ option_id: "opt-bacon", insumo_id: "ins-bacon", cantidad: 2 }],
    });

    expect(Object.fromEntries(result)).toEqual({
      "ins-beef": 0.5,
      "ins-bacon": 2,
    });
  });

  it("doubles option deduction when option quantity is 2", () => {
    const result = computeInventoryDeductions({
      items: [
        {
          plato_id: 10,
          cantidad: 1,
          opciones: [{ option_id: "opt-cheese", quantity: 2 }],
        },
      ],
      dishRecipes: [],
      optionRecipes: [{ option_id: "opt-cheese", insumo_id: "ins-cheese", cantidad: 1.5 }],
    });

    expect(Object.fromEntries(result)).toEqual({
      "ins-cheese": 3,
    });
  });

  it("multiplies both dish and option recipes by item cantidad", () => {
    const result = computeInventoryDeductions({
      items: [
        {
          plato_id: 10,
          cantidad: 3,
          opciones: [{ option_id: "opt-bacon", quantity: 2 }],
        },
      ],
      dishRecipes: [{ plato_id: 10, insumo_id: "ins-bun", cantidad: 1 }],
      optionRecipes: [{ option_id: "opt-bacon", insumo_id: "ins-bacon", cantidad: 2 }],
    });

    expect(Object.fromEntries(result)).toEqual({
      "ins-bun": 3,
      "ins-bacon": 12,
    });
  });

  it("sums deductions into one entry when dish and option share the same insumo", () => {
    const result = computeInventoryDeductions({
      items: [
        {
          plato_id: 10,
          cantidad: 2,
          opciones: [{ option_id: "opt-extra-cheese", quantity: 1 }],
        },
      ],
      dishRecipes: [{ plato_id: 10, insumo_id: "ins-cheese", cantidad: 1 }],
      optionRecipes: [{ option_id: "opt-extra-cheese", insumo_id: "ins-cheese", cantidad: 0.5 }],
    });

    expect(Object.fromEntries(result)).toEqual({
      "ins-cheese": 3,
    });
  });

  it("keeps legacy items without opciones unchanged and tolerates JSON-stringified opciones", () => {
    const result = computeInventoryDeductions({
      items: [
        { plato_id: 10, cantidad: 2 },
        {
          plato_id: 11,
          cantidad: 1,
          opciones: JSON.stringify([{ option_id: "opt-sauce", quantity: 1 }]),
        },
      ],
      dishRecipes: [
        { plato_id: 10, insumo_id: "ins-rice", cantidad: 2 },
        { plato_id: 11, insumo_id: "ins-chicken", cantidad: 1 },
      ],
      optionRecipes: [{ option_id: "opt-sauce", insumo_id: "ins-sauce", cantidad: 30 }],
    });

    expect(Object.fromEntries(result)).toEqual({
      "ins-rice": 4,
      "ins-chicken": 1,
      "ins-sauce": 30,
    });
  });
});
