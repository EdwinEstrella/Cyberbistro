import { describe, expect, it } from "vitest";
import type { ModifierGroup } from "../../menu/lib/modifiers";
import {
  createModifierPickerState,
  deriveModifierPickerState,
} from "../../pos/lib/modifierPickerState";
import {
  initialOpenGroupId,
  nextOpenGroupIdAfterPick,
  summarizeGroupSelection,
  toggleOpenGroupId,
} from "./modifierAccordion";

const formatCurrency = (value: number, currency: string) =>
  `${currency} ${value.toFixed(2)}`;

function makeGroup(
  overrides: Partial<ModifierGroup> & Pick<ModifierGroup, "id" | "name">,
): ModifierGroup {
  return {
    required: false,
    minSelect: 0,
    maxSelect: 1,
    sortOrder: 0,
    options: [],
    ...overrides,
  };
}

const sampleGroups: ModifierGroup[] = [
  makeGroup({
    id: "g-optional-first",
    name: "Salsa",
    required: false,
    minSelect: 0,
    maxSelect: 1,
    sortOrder: 0,
    options: [
      {
        id: "o-roja",
        groupId: "g-optional-first",
        name: "Salsa roja",
        extraPrice: 0,
        maxQuantity: 1,
        available: true,
        sortOrder: 0,
      },
    ],
  }),
  makeGroup({
    id: "g-carne",
    name: "Elige tu carne",
    required: true,
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 1,
    options: [
      {
        id: "o-pollo",
        groupId: "g-carne",
        name: "Pollo horneado",
        extraPrice: 0,
        maxQuantity: 1,
        available: true,
        sortOrder: 0,
      },
      {
        id: "o-res",
        groupId: "g-carne",
        name: "Res encebollada",
        extraPrice: 50,
        maxQuantity: 1,
        available: true,
        sortOrder: 1,
      },
    ],
  }),
  makeGroup({
    id: "g-acompanante",
    name: "Acompañante",
    required: true,
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 2,
    options: [
      {
        id: "o-arroz",
        groupId: "g-acompanante",
        name: "Arroz blanco",
        extraPrice: 0,
        maxQuantity: 1,
        available: true,
        sortOrder: 0,
      },
    ],
  }),
  makeGroup({
    id: "g-extras",
    name: "Extras",
    required: false,
    minSelect: 0,
    maxSelect: 5,
    sortOrder: 3,
    options: [
      {
        id: "o-aguacate",
        groupId: "g-extras",
        name: "Tajada de aguacate",
        extraPrice: 0,
        maxQuantity: 3,
        available: true,
        sortOrder: 0,
      },
      {
        id: "o-arepita",
        groupId: "g-extras",
        name: "Arepita de yuca",
        extraPrice: 0,
        maxQuantity: 3,
        available: true,
        sortOrder: 1,
      },
      {
        id: "o-queso",
        groupId: "g-extras",
        name: "Queso extra",
        extraPrice: 35,
        maxQuantity: 3,
        available: true,
        sortOrder: 2,
      },
    ],
  }),
];

describe("modifierAccordion", () => {
  describe("initialOpenGroupId", () => {
    it("opens the first required unmet group even if an optional group precedes it", () => {
      const state = createModifierPickerState({
        groups: sampleGroups,
        basePrice: 250,
      });
      const derived = deriveModifierPickerState(state);

      expect(initialOpenGroupId(state.groups, derived.groupStatuses)).toBe("g-carne");
    });

    it("falls back to the first group when no required unmet group exists", () => {
      const optionalOnly = [sampleGroups[0], sampleGroups[3]];
      const state = createModifierPickerState({
        groups: optionalOnly,
        basePrice: 250,
      });
      const derived = deriveModifierPickerState(state);

      expect(initialOpenGroupId(state.groups, derived.groupStatuses)).toBe(
        "g-optional-first",
      );
    });

    it("returns null when groups is empty", () => {
      expect(initialOpenGroupId([], [])).toBeNull();
    });
  });

  describe("nextOpenGroupIdAfterPick", () => {
    it("advances to the next unselected group after the picked group", () => {
      const state = createModifierPickerState({
        groups: sampleGroups,
        basePrice: 250,
        initialOptions: [
          {
            group_id: "g-carne",
            group_name: "Elige tu carne",
            option_id: "o-res",
            option_name: "Res encebollada",
            extra_price: 50,
            quantity: 1,
          },
        ],
      });
      const derived = deriveModifierPickerState(state);

      expect(
        nextOpenGroupIdAfterPick(
          state.groups,
          derived.groupStatuses,
          "g-carne",
        ),
      ).toBe("g-acompanante");
    });

    it("skips groups that already have selections", () => {
      const state = createModifierPickerState({
        groups: sampleGroups,
        basePrice: 250,
        initialOptions: [
          {
            group_id: "g-carne",
            group_name: "Elige tu carne",
            option_id: "o-pollo",
            option_name: "Pollo horneado",
            extra_price: 0,
            quantity: 1,
          },
          {
            group_id: "g-acompanante",
            group_name: "Acompañante",
            option_id: "o-arroz",
            option_name: "Arroz blanco",
            extra_price: 0,
            quantity: 1,
          },
        ],
      });
      const derived = deriveModifierPickerState(state);

      expect(
        nextOpenGroupIdAfterPick(
          state.groups,
          derived.groupStatuses,
          "g-carne",
        ),
      ).toBe("g-extras");
    });

    it("wraps around to an earlier required unmet group when no later group lacks a selection", () => {
      const state = createModifierPickerState({
        groups: sampleGroups,
        basePrice: 250,
        initialOptions: [
          {
            group_id: "g-acompanante",
            group_name: "Acompañante",
            option_id: "o-arroz",
            option_name: "Arroz blanco",
            extra_price: 0,
            quantity: 1,
          },
          {
            group_id: "g-extras",
            group_name: "Extras",
            option_id: "o-aguacate",
            option_name: "Tajada de aguacate",
            extra_price: 0,
            quantity: 1,
          },
        ],
      });
      const derived = deriveModifierPickerState(state);

      expect(
        nextOpenGroupIdAfterPick(
          state.groups,
          derived.groupStatuses,
          "g-acompanante",
        ),
      ).toBe("g-carne");
    });

    it("does not wrap around to an earlier optional group, returning null when all remaining are chosen", () => {
      const state = createModifierPickerState({
        groups: sampleGroups,
        basePrice: 250,
        initialOptions: [
          {
            group_id: "g-carne",
            group_name: "Elige tu carne",
            option_id: "o-pollo",
            option_name: "Pollo horneado",
            extra_price: 0,
            quantity: 1,
          },
          {
            group_id: "g-acompanante",
            group_name: "Acompañante",
            option_id: "o-arroz",
            option_name: "Arroz blanco",
            extra_price: 0,
            quantity: 1,
          },
          {
            group_id: "g-extras",
            group_name: "Extras",
            option_id: "o-aguacate",
            option_name: "Tajada de aguacate",
            extra_price: 0,
            quantity: 1,
          },
        ],
      });
      const derived = deriveModifierPickerState(state);

      expect(
        nextOpenGroupIdAfterPick(
          state.groups,
          derived.groupStatuses,
          "g-acompanante",
        ),
      ).toBeNull();
    });
  });

  describe("toggleOpenGroupId", () => {
    it("opens a collapsed group and collapses an already-open group", () => {
      expect(toggleOpenGroupId(null, "g-carne")).toBe("g-carne");
      expect(toggleOpenGroupId("g-carne", "g-extras")).toBe("g-extras");
      expect(toggleOpenGroupId("g-carne", "g-carne")).toBeNull();
    });
  });

  describe("summarizeGroupSelection", () => {
    it("returns null when nothing is selected in the group", () => {
      expect(
        summarizeGroupSelection(sampleGroups[1], {}, "DOP", formatCurrency),
      ).toBeNull();
    });

    it("includes extra price when > 0 and omits price when 0", () => {
      expect(
        summarizeGroupSelection(
          sampleGroups[1],
          { "o-res": 1 },
          "DOP",
          formatCurrency,
        ),
      ).toBe("Res encebollada · + DOP 50.00");

      expect(
        summarizeGroupSelection(
          sampleGroups[1],
          { "o-pollo": 1 },
          "DOP",
          formatCurrency,
        ),
      ).toBe("Pollo horneado");
    });

    it("formats quantities > 1 with ×N and joins multiple options with commas", () => {
      expect(
        summarizeGroupSelection(
          sampleGroups[3],
          { "o-aguacate": 2, "o-arepita": 1 },
          "DOP",
          formatCurrency,
        ),
      ).toBe("Tajada de aguacate ×2, Arepita de yuca");
    });

    it("multiplies extra price by quantity when a paid multi-select option has qty > 1", () => {
      expect(
        summarizeGroupSelection(
          sampleGroups[3],
          { "o-queso": 2 },
          "DOP",
          formatCurrency,
        ),
      ).toBe("Queso extra ×2 · + DOP 70.00");
    });
  });
});
