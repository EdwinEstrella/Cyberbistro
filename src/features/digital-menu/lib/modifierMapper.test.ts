import { describe, expect, it } from "vitest";
import type { ModifierGroup } from "../../menu/lib/modifiers";
import {
  parseRpcModifierGroups,
  toOrderItemOptions,
  withParsedModifierGroups,
} from "./modifierMapper";

describe("parseRpcModifierGroups", () => {
  it("parses snake_case RPC modifier groups and sorts groups and options", () => {
    const parsed = parseRpcModifierGroups([
      {
        id: "g2",
        nombre: "Adicionales",
        obligatorio: false,
        min_select: 0,
        max_select: 3,
        sort_order: 2,
        options: [
          {
            id: "o2",
            nombre: "Tostones",
            precio_extra: 50,
            max_cantidad: 2,
            disponible: true,
            sort_order: 2,
          },
          {
            id: "o1",
            nombre: "Aguacate",
            precio_extra: 40,
            max_cantidad: 1,
            disponible: false,
            sort_order: 1,
          },
        ],
      },
      {
        id: "g1",
        nombre: "Elige tu carne",
        obligatorio: true,
        min_select: 1,
        max_select: 1,
        sort_order: 1,
        options: [
          {
            id: "o3",
            nombre: "Pollo horneado",
            precio_extra: 75,
            max_cantidad: 1,
            disponible: true,
            sort_order: 0,
          },
        ],
      },
    ]);

    expect(parsed).toEqual([
      {
        id: "g1",
        name: "Elige tu carne",
        required: true,
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 1,
        options: [
          {
            id: "o3",
            groupId: "g1",
            name: "Pollo horneado",
            extraPrice: 75,
            maxQuantity: 1,
            available: true,
            sortOrder: 0,
          },
        ],
      },
      {
        id: "g2",
        name: "Adicionales",
        required: false,
        minSelect: 0,
        maxSelect: 3,
        sortOrder: 2,
        options: [
          {
            id: "o1",
            groupId: "g2",
            name: "Aguacate",
            extraPrice: 40,
            maxQuantity: 1,
            available: false,
            sortOrder: 1,
          },
          {
            id: "o2",
            groupId: "g2",
            name: "Tostones",
            extraPrice: 50,
            maxQuantity: 2,
            available: true,
            sortOrder: 2,
          },
        ],
      },
    ]);
  });

  it("rejects camelCase / name / groupId fallbacks and accepts only RPC snake_case fields", () => {
    // Groups or options using `name` instead of `nombre` are dropped
    const camelOnly = parseRpcModifierGroups([
      {
        id: "g-camel",
        name: "Should be ignored",
        required: true,
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 0,
        options: [],
      },
    ]);
    expect(camelOnly).toEqual([]);

    // Options using camelCase numeric/boolean fields ignore camelCase keys and use defaults,
    // and ignore any `groupId` property in favor of parent group id
    const mixed = parseRpcModifierGroups([
      {
        id: "g1",
        nombre: "Grupo",
        required: true,
        minSelect: 2,
        maxSelect: 5,
        sortOrder: 3,
        options: [
          {
            id: "o-camel-name",
            name: "Dropped option",
            precio_extra: 50,
          },
          {
            id: "o1",
            groupId: "wrong-group",
            nombre: "Valida",
            extraPrice: 99,
            maxQuantity: 4,
            available: false,
            sortOrder: 7,
          },
        ],
      },
    ]);

    expect(mixed).toEqual([
      {
        id: "g1",
        name: "Grupo",
        required: false,
        minSelect: 0,
        maxSelect: 1,
        sortOrder: 0,
        options: [
          {
            id: "o1",
            groupId: "g1",
            name: "Valida",
            extraPrice: 0,
            maxQuantity: 1,
            available: true,
            sortOrder: 0,
          },
        ],
      },
    ]);
  });
});

describe("withParsedModifierGroups", () => {
  it("normalizes modifier_groups on items and omits empty or invalid modifier_groups", () => {
    const items = withParsedModifierGroups<{ id: string; modifier_groups?: ModifierGroup[] }>([
      {
        id: "1",
        modifier_groups: [
          {
            id: "g1",
            nombre: "Salsa",
            obligatorio: false,
            min_select: 0,
            max_select: 1,
            sort_order: 0,
            options: [{ id: "o1", nombre: "Picante", precio_extra: 10 }],
          },
        ],
      },
      { id: "2", modifier_groups: [] },
      { id: "3", modifier_groups: [{ id: "bad", name: "camelCase" }] },
    ]);

    expect(items[0].modifier_groups).toHaveLength(1);
    expect("modifier_groups" in items[1]).toBe(false);
    expect("modifier_groups" in items[2]).toBe(false);
  });
});

describe("toOrderItemOptions", () => {
  it("maps positive-quantity OptionSnapshot entries to { option_id, quantity }", () => {
    expect(
      toOrderItemOptions([
        {
          group_id: "g1",
          group_name: "Carne",
          option_id: "o1",
          option_name: "Pollo",
          extra_price: 75,
          quantity: 2,
        },
        {
          group_id: "g1",
          group_name: "Carne",
          option_id: "o2",
          option_name: "Res",
          extra_price: 50,
          quantity: 0,
        },
      ]),
    ).toEqual([{ option_id: "o1", quantity: 2 }]);
  });
});
