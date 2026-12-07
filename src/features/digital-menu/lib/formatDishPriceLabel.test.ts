import { describe, expect, it } from "vitest";
import type { ModifierGroup } from "../../menu/lib/modifiers";
import { formatDishPriceLabel } from "./formatDishPriceLabel";

const formatCurrency = (value: number, currency: string) =>
  `${currency} ${value.toFixed(2)}`;

function makeGroup(overrides: Partial<ModifierGroup> = {}): ModifierGroup {
  return {
    id: "g-1",
    name: "Size",
    required: true,
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 0,
    options: [
      {
        id: "o-1",
        groupId: "g-1",
        name: "Small",
        extraPrice: 150,
        maxQuantity: 1,
        available: true,
        sortOrder: 0,
      },
      {
        id: "o-2",
        groupId: "g-1",
        name: "Large",
        extraPrice: 250,
        maxQuantity: 1,
        available: true,
        sortOrder: 1,
      },
    ],
    ...overrides,
  };
}

describe("formatDishPriceLabel", () => {
  it("formats base price when dish has no modifier groups", () => {
    expect(
      formatDishPriceLabel({
        price: 450,
        groups: [],
        currency: "DOP",
        currencyFormatter: formatCurrency,
      }),
    ).toBe("DOP 450.00");

    expect(
      formatDishPriceLabel({
        price: 450,
        groups: null,
        currency: "DOP",
        currencyFormatter: formatCurrency,
      }),
    ).toBe("DOP 450.00");
  });

  it("shows 'Desde {min}' when modifiers create a price range (max > min)", () => {
    const group = makeGroup();
    expect(
      formatDishPriceLabel({
        price: 0,
        groups: [group],
        currency: "DOP",
        currencyFormatter: formatCurrency,
      }),
    ).toBe("Desde DOP 150.00");
  });

  it("shows resolved min price without 'Desde' when all options have the same price", () => {
    const group = makeGroup({
      options: [
        {
          id: "o-1",
          groupId: "g-1",
          name: "White",
          extraPrice: 120,
          maxQuantity: 1,
          available: true,
          sortOrder: 0,
        },
        {
          id: "o-2",
          groupId: "g-1",
          name: "Brown",
          extraPrice: 120,
          maxQuantity: 1,
          available: true,
          sortOrder: 1,
        },
      ],
    });

    expect(
      formatDishPriceLabel({
        price: 0,
        groups: [group],
        currency: "DOP",
        currencyFormatter: formatCurrency,
      }),
    ).toBe("DOP 120.00");
  });

  it("adds base price to modifier minimum when base price > 0", () => {
    const group = makeGroup();
    expect(
      formatDishPriceLabel({
        price: 100,
        groups: [group],
        currency: "DOP",
        currencyFormatter: formatCurrency,
      }),
    ).toBe("Desde DOP 250.00");
  });
});
