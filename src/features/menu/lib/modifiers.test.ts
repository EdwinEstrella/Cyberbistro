import { describe, expect, it } from "vitest";
import {
  buildOptionSnapshot,
  effectiveMinSelect,
  formatOptionsSummary,
  optionsFingerprint,
  parseOptionSnapshot,
  priceRangeForDish,
  truncateText,
  unitPriceWithOptions,
  validateSelection,
  type ModifierGroup,
  type ModifierOption,
  type OptionSnapshot,
} from "./modifiers";

function makeOption(overrides: Partial<ModifierOption> = {}): ModifierOption {
  return {
    id: "opt-1",
    groupId: "grp-1",
    name: "Pollo horneado",
    extraPrice: 0,
    maxQuantity: 1,
    available: true,
    sortOrder: 0,
    ...overrides,
  };
}

function makeGroup(overrides: Partial<ModifierGroup> = {}): ModifierGroup {
  return {
    id: "grp-1",
    name: "Elige tu carne",
    required: true,
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 0,
    options: [
      makeOption({ id: "opt-pollo", groupId: "grp-1", name: "Pollo horneado", sortOrder: 1 }),
      makeOption({ id: "opt-res", groupId: "grp-1", name: "Res guisada", extraPrice: 50, sortOrder: 2 }),
    ],
    ...overrides,
  };
}

describe("modifiers domain lib", () => {
  describe("effectiveMinSelect", () => {
    it("enforces at least 1 for required groups even when minSelect is 0", () => {
      const group = makeGroup({ required: true, minSelect: 0, maxSelect: 2 });
      expect(effectiveMinSelect(group)).toBe(1);
    });

    it("preserves minSelect > 1 on required groups and 0 on optional groups", () => {
      expect(effectiveMinSelect(makeGroup({ required: true, minSelect: 2, maxSelect: 3 }))).toBe(2);
      expect(effectiveMinSelect(makeGroup({ required: false, minSelect: 0, maxSelect: 3 }))).toBe(0);
      expect(effectiveMinSelect(makeGroup({ required: false, minSelect: 2, maxSelect: 3 }))).toBe(2);
    });
  });

  describe("validateSelection", () => {
    it("accepts a valid selection across required and optional groups", () => {
      const meat = makeGroup({ id: "grp-meat", required: true, minSelect: 0, maxSelect: 1 });
      const sides = makeGroup({
        id: "grp-sides",
        name: "Adicionales",
        required: false,
        minSelect: 0,
        maxSelect: 3,
        sortOrder: 2,
        options: [
          makeOption({ id: "opt-tostones", groupId: "grp-sides", name: "Tostones", extraPrice: 40, maxQuantity: 2 }),
        ],
      });

      const issues = validateSelection(
        [meat, sides],
        [
          { optionId: "opt-pollo", quantity: 1 },
          { optionId: "opt-tostones", quantity: 2 },
        ],
      );
      expect(issues).toEqual([]);
    });

    it("reports below_min when a required group has no selections (including minSelect = 0)", () => {
      const meat = makeGroup({ id: "grp-meat", required: true, minSelect: 0, maxSelect: 1 });
      expect(validateSelection([meat], [])).toEqual([
        { groupId: "grp-meat", code: "below_min" },
      ]);
    });

    it("reports above_max when sum of quantities exceeds group maxSelect", () => {
      const sides = makeGroup({
        id: "grp-sides",
        required: false,
        minSelect: 0,
        maxSelect: 2,
        options: [
          makeOption({ id: "opt-a", groupId: "grp-sides", name: "A", maxQuantity: 3 }),
          makeOption({ id: "opt-b", groupId: "grp-sides", name: "B", maxQuantity: 3 }),
        ],
      });

      expect(
        validateSelection(
          [sides],
          [
            { optionId: "opt-a", quantity: 2 },
            { optionId: "opt-b", quantity: 1 },
          ],
        ),
      ).toEqual([{ groupId: "grp-sides", code: "above_max" }]);
    });

    it("reports unknown_option and unavailable_option", () => {
      const group = makeGroup({
        id: "grp-1",
        required: false,
        minSelect: 0,
        maxSelect: 2,
        options: [
          makeOption({ id: "opt-off", groupId: "grp-1", available: false }),
        ],
      });

      const issues = validateSelection(
        [group],
        [
          { optionId: "opt-missing", quantity: 1 },
          { optionId: "opt-off", quantity: 1 },
        ],
      );

      expect(issues).toEqual([
        { groupId: null, optionId: "opt-missing", code: "unknown_option" },
        { groupId: "grp-1", optionId: "opt-off", code: "unavailable_option" },
      ]);
    });

    it("reports option_quantity_exceeded including when duplicate entries sum past maxQuantity", () => {
      const group = makeGroup({
        id: "grp-1",
        required: false,
        minSelect: 0,
        maxSelect: 5,
        options: [
          makeOption({ id: "opt-1", groupId: "grp-1", maxQuantity: 2 }),
        ],
      });

      expect(
        validateSelection(
          [group],
          [
            { optionId: "opt-1", quantity: 2 },
            { optionId: "opt-1", quantity: 1 },
          ],
        ),
      ).toEqual([
        { groupId: "grp-1", optionId: "opt-1", code: "option_quantity_exceeded" },
      ]);
    });

    it("reports invalid_quantity for 0, negative, and fractional quantities", () => {
      const group = makeGroup({
        id: "grp-1",
        required: false,
        minSelect: 0,
        maxSelect: 3,
        options: [
          makeOption({ id: "opt-a", groupId: "grp-1" }),
          makeOption({ id: "opt-b", groupId: "grp-1" }),
          makeOption({ id: "opt-c", groupId: "grp-1" }),
        ],
      });

      expect(
        validateSelection(
          [group],
          [
            { optionId: "opt-a", quantity: 0 },
            { optionId: "opt-b", quantity: -2 },
            { optionId: "opt-c", quantity: 1.5 },
          ],
        ),
      ).toEqual([
        { groupId: "grp-1", optionId: "opt-a", code: "invalid_quantity" },
        { groupId: "grp-1", optionId: "opt-b", code: "invalid_quantity" },
        { groupId: "grp-1", optionId: "opt-c", code: "invalid_quantity" },
      ]);
    });
  });

  describe("buildOptionSnapshot", () => {
    it("orders snapshots by group sortOrder then option sortOrder and merges duplicate optionIds", () => {
      const groupB = makeGroup({
        id: "grp-b",
        name: "Proteína",
        required: true,
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [
          makeOption({ id: "opt-pollo", groupId: "grp-b", name: "Pollo horneado", sortOrder: 2 }),
        ],
      });
      const groupA = makeGroup({
        id: "grp-a",
        name: "Guarniciones",
        required: false,
        minSelect: 0,
        maxSelect: 4,
        sortOrder: 2,
        options: [
          makeOption({ id: "opt-tostones", groupId: "grp-a", name: "Tostones", extraPrice: 35, maxQuantity: 3, sortOrder: 2 }),
          makeOption({ id: "opt-arroz", groupId: "grp-a", name: "Arroz blanco", extraPrice: 0, maxQuantity: 2, sortOrder: 1 }),
        ],
      });

      const snapshot = buildOptionSnapshot(
        [groupA, groupB],
        [
          { optionId: "opt-tostones", quantity: 1 },
          { optionId: "opt-pollo", quantity: 1 },
          { optionId: "opt-tostones", quantity: 1 },
          { optionId: "opt-arroz", quantity: 1 },
        ],
      );

      expect(snapshot).toEqual([
        {
          group_id: "grp-b",
          group_name: "Proteína",
          option_id: "opt-pollo",
          option_name: "Pollo horneado",
          extra_price: 0,
          quantity: 1,
        },
        {
          group_id: "grp-a",
          group_name: "Guarniciones",
          option_id: "opt-arroz",
          option_name: "Arroz blanco",
          extra_price: 0,
          quantity: 1,
        },
        {
          group_id: "grp-a",
          group_name: "Guarniciones",
          option_id: "opt-tostones",
          option_name: "Tostones",
          extra_price: 35,
          quantity: 2,
        },
      ]);
    });

    it("throws an Error when selection fails validation", () => {
      const requiredGroup = makeGroup({ id: "grp-req", required: true, minSelect: 1, maxSelect: 1 });
      expect(() => buildOptionSnapshot([requiredGroup], [])).toThrow(/Invalid modifier selection/);
    });
  });

  describe("unitPriceWithOptions", () => {
    it("computes price in integer cents without float drift", () => {
      const snapshot: OptionSnapshot[] = [
        {
          group_id: "grp-1",
          group_name: "Extras",
          option_id: "opt-1",
          option_name: "Queso",
          extra_price: 33.33,
          quantity: 3,
        },
      ];
      expect(unitPriceWithOptions(150, snapshot)).toBe(249.99);
      expect(unitPriceWithOptions(0.1, [{ ...snapshot[0], extra_price: 0.2, quantity: 1 }])).toBe(0.3);
    });
  });

  describe("optionsFingerprint", () => {
    it("returns empty string for empty/null/undefined and is stable regardless of input order", () => {
      expect(optionsFingerprint(null)).toBe("");
      expect(optionsFingerprint(undefined)).toBe("");
      expect(optionsFingerprint([])).toBe("");

      const a: OptionSnapshot = {
        group_id: "g1",
        group_name: "G1",
        option_id: "opt-z",
        option_name: "Z",
        extra_price: 0,
        quantity: 1,
      };
      const b: OptionSnapshot = {
        group_id: "g2",
        group_name: "G2",
        option_id: "opt-a",
        option_name: "A",
        extra_price: 25,
        quantity: 2,
      };

      expect(optionsFingerprint([a, b])).toBe("opt-a:2|opt-z:1");
      expect(optionsFingerprint([b, a])).toBe("opt-a:2|opt-z:1");
    });
  });

  describe("formatOptionsSummary", () => {
    it("formats single and multi-quantity selections and returns empty string for none", () => {
      expect(formatOptionsSummary(null)).toBe("");
      expect(formatOptionsSummary([])).toBe("");
      expect(
        formatOptionsSummary([
          {
            group_id: "g1",
            group_name: "Carne",
            option_id: "o1",
            option_name: "Pollo horneado",
            extra_price: 0,
            quantity: 1,
          },
          {
            group_id: "g2",
            group_name: "Adicionales",
            option_id: "o2",
            option_name: "Tostones",
            extra_price: 40,
            quantity: 2,
          },
        ]),
      ).toBe("Pollo horneado, 2x Tostones");
    });
  });

  describe("truncateText", () => {
    it("trims and handles exact length, overflow, and very small maxLength", () => {
      expect(truncateText("  Pollo horneado  ", 14)).toBe("Pollo horneado");
      expect(truncateText("Pollo horneado", 14)).toBe("Pollo horneado");
      expect(truncateText("Pollo horneado con tostones", 10)).toBe("Pollo hor…");
      expect(truncateText("Pollo", 1)).toBe("…");
      expect(truncateText("Pollo", 0)).toBe("");
      expect(truncateText("Pollo", -3)).toBe("");
    });
  });

  describe("parseOptionSnapshot", () => {
    it("parses arrays and JSON strings while dropping malformed entries", () => {
      const validEntry: OptionSnapshot = {
        group_id: "g1",
        group_name: "Carne",
        option_id: "o1",
        option_name: "Pollo horneado",
        extra_price: 25.5,
        quantity: 2,
      };

      const rawList = [
        validEntry,
        null,
        "bad",
        { ...validEntry, group_id: "" },
        { ...validEntry, option_name: "   " },
        { ...validEntry, extra_price: -5 },
        { ...validEntry, extra_price: "25" },
        { ...validEntry, quantity: 0 },
        { ...validEntry, quantity: 1.5 },
      ];

      expect(parseOptionSnapshot(rawList)).toEqual([validEntry]);
      expect(parseOptionSnapshot(JSON.stringify(rawList))).toEqual([validEntry]);
    });

    it("returns empty array for null, undefined, non-array JSON, or invalid JSON", () => {
      expect(parseOptionSnapshot(null)).toEqual([]);
      expect(parseOptionSnapshot(undefined)).toEqual([]);
      expect(parseOptionSnapshot("")).toEqual([]);
      expect(parseOptionSnapshot("not-json")).toEqual([]);
      expect(parseOptionSnapshot('{"a":1}')).toEqual([]);
      expect(parseOptionSnapshot(123)).toEqual([]);
    });
  });

  describe("priceRangeForDish", () => {
    it("returns base price for both min and max when there are no groups", () => {
      expect(priceRangeForDish(150, [])).toEqual({ min: 150, max: 150 });
    });

    it("computes min from cheapest required options and max respecting option and group limits while skipping unavailable options", () => {
      const meat = makeGroup({
        id: "grp-meat",
        name: "Elige tu carne",
        required: true,
        minSelect: 0,
        maxSelect: 1,
        options: [
          makeOption({ id: "o1", groupId: "grp-meat", name: "Pollo guisado", extraPrice: 0 }),
          makeOption({ id: "o2", groupId: "grp-meat", name: "Pollo horneado", extraPrice: 75 }),
          makeOption({ id: "o3", groupId: "grp-meat", name: "Filete", extraPrice: 120, available: false }),
        ],
      });
      const sides = makeGroup({
        id: "grp-sides",
        name: "Adicionales",
        required: false,
        minSelect: 0,
        maxSelect: 3,
        options: [
          makeOption({ id: "o4", groupId: "grp-sides", name: "Aguacate", extraPrice: 40, maxQuantity: 1 }),
          makeOption({ id: "o5", groupId: "grp-sides", name: "Tostones", extraPrice: 60, maxQuantity: 2 }),
          makeOption({ id: "o6", groupId: "grp-sides", name: "Maduros", extraPrice: 100, maxQuantity: 2, available: false }),
        ],
      });

      // min = 150 + 0 (meat) + 0 (optional sides) = 150
      // max = 150 + 75 (Pollo horneado) + 60*2 (2x Tostones) + 40 (Aguacate) = 385
      expect(priceRangeForDish(150, [meat, sides])).toEqual({ min: 150, max: 385 });
    });

    it("adds cheapest paid required options to min and preserves integer-cent accuracy", () => {
      const baseRequired = makeGroup({
        id: "grp-req",
        required: true,
        minSelect: 2,
        maxSelect: 2,
        options: [
          makeOption({ id: "o1", groupId: "grp-req", extraPrice: 0.1, maxQuantity: 1 }),
          makeOption({ id: "o2", groupId: "grp-req", extraPrice: 0.2, maxQuantity: 2 }),
          makeOption({ id: "o3", groupId: "grp-req", extraPrice: 0.5, maxQuantity: 1 }),
        ],
      });

      // min = 10 + 0.1 + 0.2 = 10.3; max = 10 + 0.5 + 0.2 = 10.7
      expect(priceRangeForDish(10, [baseRequired])).toEqual({ min: 10.3, max: 10.7 });
    });
  });
});
