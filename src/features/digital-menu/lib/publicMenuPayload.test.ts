import { describe, expect, it } from "vitest";
import { asMenuPayload, buildCreateOrderRpcArgs } from "./publicMenuPayload";
import type { DeliveryDraft } from "./deliveryOrder";
import type { PublicMenuMode } from "./publicMenuMode";
import type { CartLine } from "./types";

const cart: CartLine[] = [
  {
    id: "it-1",
    lineId: "101::::",
    plato_id: 101,
    name: "Tacos",
    description: null,
    image_url: null,
    price: 350,
    category: "Entradas",
    sort_order: 1,
    quantity: 2,
  },
];

const delivery: DeliveryDraft = { mode: "delivery", lat: 18.4861, lng: -69.9312, reference: "Casa azul" };

function build(mode: PublicMenuMode, deliveryDraft?: DeliveryDraft | null, customCart: CartLine[] = cart) {
  return buildCreateOrderRpcArgs({
    slug: "bistro",
    customerName: "Ana",
    customerPhone: "8095551234",
    cart: customCart,
    mode,
    partySize: 3,
    mesaCodigo: "1234",
    clientSessionId: "sess-1",
    delivery: deliveryDraft,
  });
}

describe("asMenuPayload delivery_surcharge", () => {
  it("maps delivery_surcharge to deliverySurcharge and normalizes invalid values to 0", () => {
    const parsed = asMenuPayload({
      settings: null,
      items: [
        {
          id: "m1",
          plato_id: 10,
          name: "Pollo guisado",
          description: null,
          image_url: null,
          price: 300,
          category: "Platos Fuertes",
          sort_order: 1,
          delivery_surcharge: 25,
        },
        {
          id: "m2",
          plato_id: 11,
          name: "Agua",
          description: null,
          image_url: null,
          price: 50,
          category: "Bebidas",
          sort_order: 2,
          delivery_surcharge: -5,
        },
        {
          id: "m3",
          plato_id: 12,
          name: "Sopa",
          description: null,
          image_url: null,
          price: 40,
          category: "Sopas",
          sort_order: 3,
        },
      ],
      cantidad_mesas: 0,
      contact: {},
    });

    expect(parsed.items[0].deliverySurcharge).toBe(25);
    expect(parsed.items[1].deliverySurcharge).toBe(0);
    expect(parsed.items[2].deliverySurcharge).toBe(0);
    expect(
      "delivery_surcharge" in (parsed.items[0] as unknown as Record<string, unknown>)
    ).toBe(false);
  });
});

describe("asMenuPayload modifier_groups", () => {
  it("normalizes snake_case RPC modifier_groups into ModifierGroup[]", () => {
    const parsed = asMenuPayload({
      settings: null,
      items: [
        {
          id: "m1",
          plato_id: 10,
          name: "Arroz blanco",
          description: null,
          image_url: null,
          price: 150,
          category: "Platos",
          sort_order: 1,
          modifier_groups: [
            {
              id: "g1",
              nombre: "Elige tu carne",
              obligatorio: true,
              min_select: 1,
              max_select: 1,
              sort_order: 0,
              options: [
                {
                  id: "o1",
                  nombre: "Pollo horneado",
                  precio_extra: 75,
                  max_cantidad: 1,
                  disponible: true,
                  sort_order: 0,
                },
                {
                  id: "o2",
                  nombre: "Chuleta",
                  precio_extra: 60,
                  max_cantidad: 1,
                  disponible: false,
                  sort_order: 1,
                },
              ],
            },
          ],
        },
      ],
      cantidad_mesas: 5,
      contact: {},
    });

    expect(parsed.items[0].modifier_groups).toEqual([
      {
        id: "g1",
        name: "Elige tu carne",
        required: true,
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 0,
        options: [
          {
            id: "o1",
            groupId: "g1",
            name: "Pollo horneado",
            extraPrice: 75,
            maxQuantity: 1,
            available: true,
            sortOrder: 0,
          },
          {
            id: "o2",
            groupId: "g1",
            name: "Chuleta",
            extraPrice: 60,
            maxQuantity: 1,
            available: false,
            sortOrder: 1,
          },
        ],
      },
    ]);
  });

  it("omits modifier_groups on basico / legacy items when absent or empty", () => {
    const parsed = asMenuPayload({
      settings: null,
      items: [
        {
          id: "m1",
          plato_id: 10,
          name: "Sancocho",
          description: null,
          image_url: null,
          price: 280,
          category: "Sopas",
          sort_order: 1,
        },
        {
          id: "m2",
          plato_id: 11,
          name: "Jugo",
          description: null,
          image_url: null,
          price: 90,
          category: "Bebidas",
          sort_order: 2,
          modifier_groups: [],
        },
      ],
      cantidad_mesas: 5,
      contact: {},
    });

    expect("modifier_groups" in parsed.items[0]).toBe(false);
    expect("modifier_groups" in parsed.items[1]).toBe(false);
  });
});

describe("buildCreateOrderRpcArgs delivery and options", () => {
  it("adds the delivery arguments to a takeout order", () => {
    expect(build({ kind: "takeout", invalidMesa: false }, delivery)).toMatchObject({
      p_order_type: "takeout",
      p_delivery_mode: "delivery",
      p_delivery_lat: 18.4861,
      p_delivery_lng: -69.9312,
      p_delivery_reference: "Casa azul",
    });
  });

  it("includes minimal { option_id, quantity } options per item without prices", () => {
    const cartWithOptions: CartLine[] = [
      {
        ...cart[0],
        lineId: "101::opt-aguacate:2|opt-pollo:1::",
        opciones: [
          {
            group_id: "g1",
            group_name: "Carne",
            option_id: "opt-pollo",
            option_name: "Pollo horneado",
            extra_price: 75,
            quantity: 1,
          },
          {
            group_id: "g2",
            group_name: "Extras",
            option_id: "opt-aguacate",
            option_name: "Aguacate",
            extra_price: 40,
            quantity: 2,
          },
        ],
      },
    ];

    const args = build({ kind: "takeout", invalidMesa: false }, delivery, cartWithOptions);
    expect(args.p_items).toEqual([
      {
        plato_id: 101,
        quantity: 2,
        notes: null,
        options: [
          { option_id: "opt-pollo", quantity: 1 },
          { option_id: "opt-aguacate", quantity: 2 },
        ],
      },
    ]);
    expect(JSON.stringify(args.p_items)).not.toContain("extra_price");
    expect(JSON.stringify(args.p_items)).not.toContain("465");
  });

  it("omits every delivery argument for pickup or when no draft is given", () => {
    const pickup = build({ kind: "takeout", invalidMesa: false }, { mode: "pickup", lat: null, lng: null, reference: "" });
    const none = build({ kind: "takeout", invalidMesa: false });
    for (const args of [pickup, none]) {
      expect(Object.keys(args).filter((key) => key.startsWith("p_delivery"))).toEqual([]);
    }
  });

  it("never sends a location for a table order, even if a delivery draft is passed", () => {
    const args = build({ kind: "table", mesa: 4 }, delivery);
    expect(args.p_order_type).toBe("in_store");
    expect(Object.keys(args).filter((key) => key.startsWith("p_delivery"))).toEqual([]);
  });

  it("omits options key from p_items when cart items have no modifier selections", () => {
    const args = build({ kind: "takeout", invalidMesa: false }, null, cart);
    expect(args.p_items).toEqual([
      {
        plato_id: 101,
        quantity: 2,
        notes: null,
      },
    ]);
    expect("options" in (args.p_items as Array<Record<string, unknown>>)[0]).toBe(false);
  });
});
