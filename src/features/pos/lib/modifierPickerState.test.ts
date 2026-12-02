import { describe, expect, it } from "vitest";
import type { ModifierGroup, OptionSnapshot } from "../../menu/lib/modifiers";
import {
  createModifierPickerState,
  decrementModifierOption,
  deriveModifierPickerState,
  incrementModifierOption,
  selectSingleOption,
  setPickerLineQuantity,
  setPickerNote,
} from "./modifierPickerState";

const carneGroup: ModifierGroup = {
  id: "grp-carne",
  name: "Elige tu carne",
  required: true,
  minSelect: 1,
  maxSelect: 1,
  sortOrder: 0,
  options: [
    { id: "opt-pollo-g", groupId: "grp-carne", name: "Pollo guisado", extraPrice: 0, maxQuantity: 1, available: true, sortOrder: 0 },
    { id: "opt-pollo-h", groupId: "grp-carne", name: "Pollo horneado", extraPrice: 75, maxQuantity: 1, available: true, sortOrder: 1 },
    { id: "opt-agotado", groupId: "grp-carne", name: "Churrasco", extraPrice: 120, maxQuantity: 1, available: false, sortOrder: 2 },
  ],
};

const adicionalesGroup: ModifierGroup = {
  id: "grp-adic",
  name: "Adicionales",
  required: false,
  minSelect: 0,
  maxSelect: 3,
  sortOrder: 1,
  options: [
    { id: "opt-aguacate", groupId: "grp-adic", name: "Aguacate", extraPrice: 40, maxQuantity: 2, available: true, sortOrder: 0 },
    { id: "opt-tostones", groupId: "grp-adic", name: "Tostones", extraPrice: 60, maxQuantity: 2, available: true, sortOrder: 1 },
    { id: "opt-maduros", groupId: "grp-adic", name: "Maduros", extraPrice: 50, maxQuantity: 2, available: false, sortOrder: 2 },
  ],
};

const optionalSingleGroup: ModifierGroup = {
  id: "grp-salsa",
  name: "Salsa",
  required: false,
  minSelect: 0,
  maxSelect: 1,
  sortOrder: 2,
  options: [
    { id: "opt-ajo", groupId: "grp-salsa", name: "Ajo", extraPrice: 0, maxQuantity: 1, available: true, sortOrder: 0 },
    { id: "opt-bbq", groupId: "grp-salsa", name: "BBQ", extraPrice: 15, maxQuantity: 1, available: true, sortOrder: 1 },
  ],
};

describe("modifierPickerState", () => {
  it("initializes empty selections in add mode and marks required groups unsatisfied", () => {
    const state = createModifierPickerState({
      groups: [adicionalesGroup, carneGroup],
      basePrice: 150,
    });

    expect(state.groups.map((g) => g.id)).toEqual(["grp-carne", "grp-adic"]);
    expect(state.lineQuantity).toBe(1);
    expect(state.note).toBe("");

    const derived = deriveModifierPickerState(state);
    expect(derived.isValid).toBe(false);
    expect(derived.missingGroupNames).toEqual(["Elige tu carne"]);
    expect(derived.unitPrice).toBe(150);
    expect(derived.totalPrice).toBe(150);
    expect(derived.groupStatuses[0]).toMatchObject({
      groupId: "grp-carne",
      satisfied: false,
      badgeTone: "required",
    });
    expect(derived.groupStatuses[1]).toMatchObject({
      groupId: "grp-adic",
      satisfied: true,
      badgeText: "Opcional · hasta 3",
      badgeTone: "optional",
    });
  });

  it("single-select groups replace previous selection and ignore unavailable options", () => {
    let state = createModifierPickerState({
      groups: [carneGroup],
      basePrice: 150,
    });

    state = selectSingleOption(state, "grp-carne", "opt-pollo-g");
    expect(state.selections).toEqual({ "opt-pollo-g": 1 });

    state = selectSingleOption(state, "grp-carne", "opt-pollo-h");
    expect(state.selections).toEqual({ "opt-pollo-h": 1 });

    // Unavailable option is ignored
    state = selectSingleOption(state, "grp-carne", "opt-agotado");
    expect(state.selections).toEqual({ "opt-pollo-h": 1 });

    const derived = deriveModifierPickerState(state);
    expect(derived.isValid).toBe(true);
    expect(derived.unitPrice).toBe(225);
    expect(derived.groupStatuses[0]).toMatchObject({
      satisfied: true,
      badgeText: "✓ Listo",
      badgeTone: "ready",
    });
  });

  it("allows deselecting an optional single-select group on second tap", () => {
    let state = createModifierPickerState({
      groups: [optionalSingleGroup],
      basePrice: 100,
    });

    state = selectSingleOption(state, "grp-salsa", "opt-bbq");
    expect(state.selections).toEqual({ "opt-bbq": 1 });

    state = selectSingleOption(state, "grp-salsa", "opt-bbq");
    expect(state.selections).toEqual({});
  });

  it("multi-select groups increment up to option max and group max, and decrement cleanly", () => {
    let state = createModifierPickerState({
      groups: [carneGroup, adicionalesGroup],
      basePrice: 150,
    });
    state = selectSingleOption(state, "grp-carne", "opt-pollo-h");

    // Increment aguacate up to option.maxQuantity (2)
    state = incrementModifierOption(state, "grp-adic", "opt-aguacate");
    state = incrementModifierOption(state, "grp-adic", "opt-aguacate");
    state = incrementModifierOption(state, "grp-adic", "opt-aguacate");
    expect(state.selections["opt-aguacate"]).toBe(2);

    // Group max is 3, so tostones can only be incremented once
    state = incrementModifierOption(state, "grp-adic", "opt-tostones");
    state = incrementModifierOption(state, "grp-adic", "opt-tostones");
    expect(state.selections["opt-tostones"]).toBe(1);

    // Unavailable option cannot be incremented
    state = incrementModifierOption(state, "grp-adic", "opt-maduros");
    expect(state.selections["opt-maduros"]).toBeUndefined();

    // Unit price = 150 + 75 + 2*40 + 60 = 365
    let derived = deriveModifierPickerState(state);
    expect(derived.isValid).toBe(true);
    expect(derived.unitPrice).toBe(365);
    expect(derived.snapshot).toEqual([
      {
        group_id: "grp-carne",
        group_name: "Elige tu carne",
        option_id: "opt-pollo-h",
        option_name: "Pollo horneado",
        extra_price: 75,
        quantity: 1,
      },
      {
        group_id: "grp-adic",
        group_name: "Adicionales",
        option_id: "opt-aguacate",
        option_name: "Aguacate",
        extra_price: 40,
        quantity: 2,
      },
      {
        group_id: "grp-adic",
        group_name: "Adicionales",
        option_id: "opt-tostones",
        option_name: "Tostones",
        extra_price: 60,
        quantity: 1,
      },
    ]);

    // Decrement back down to 0 removes key
    state = decrementModifierOption(state, "grp-adic", "opt-tostones");
    expect(state.selections["opt-tostones"]).toBeUndefined();

    state = setPickerLineQuantity(state, 2);
    state = setPickerNote(state, "sin cebolla");
    derived = deriveModifierPickerState(state);
    expect(derived.unitPrice).toBe(305);
    expect(derived.totalPrice).toBe(610);
    expect(state.note).toBe("sin cebolla");
  });

  it("initializes edit mode from existing OptionSnapshot[], quantity, and note", () => {
    const existing: OptionSnapshot[] = [
      {
        group_id: "grp-carne",
        group_name: "Elige tu carne",
        option_id: "opt-pollo-h",
        option_name: "Pollo horneado",
        extra_price: 75,
        quantity: 1,
      },
      {
        group_id: "grp-adic",
        group_name: "Adicionales",
        option_id: "opt-aguacate",
        option_name: "Aguacate",
        extra_price: 40,
        quantity: 2,
      },
      {
        group_id: "grp-adic",
        group_name: "Adicionales",
        option_id: "opt-maduros",
        option_name: "Maduros",
        extra_price: 50,
        quantity: 1,
      },
    ];

    const state = createModifierPickerState({
      groups: [carneGroup, adicionalesGroup],
      basePrice: 150,
      initialOptions: existing,
      initialQuantity: 3,
      initialNote: "bien cocido",
    });

    // Unavailable opt-maduros is dropped so the user doesn't get stuck on stale snapshot
    expect(state.selections).toEqual({
      "opt-pollo-h": 1,
      "opt-aguacate": 2,
    });
    expect(state.lineQuantity).toBe(3);
    expect(state.note).toBe("bien cocido");

    const derived = deriveModifierPickerState(state);
    expect(derived.isValid).toBe(true);
    expect(derived.unitPrice).toBe(305);
    expect(derived.totalPrice).toBe(915);
  });
});
