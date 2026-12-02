import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-ignore react-dom types are not installed in devDependencies
import { flushSync } from "react-dom";
import { asLinkMenuPayload } from "./LinkDigitalMenu";
import { DishExtrasModal } from "./DishExtrasModal";
import type { LinkMenuExtra, LinkMenuItem } from "./lib/types";
import { setupFakeDom, type FakeDomEnvironment, findElement } from "../test-utils/fakeDom";

describe("DishExtrasModal", () => {
  let env: FakeDomEnvironment;
  let container: any;
  let root: any;

  beforeEach(() => {
    env = setupFakeDom();
    container = env.container;
    root = env.root;
  });

  afterEach(() => {
    env.cleanup();
  });

  const legacyExtras: LinkMenuExtra[] = [
    {
      id: "ex-1",
      plato_id: 901,
      name: "Papas fritas",
      description: null,
      image_url: null,
      price: 80,
      category: "Extras",
      sort_order: 1,
    },
  ];

  const dishWithModifiers: LinkMenuItem = {
    id: "m-1",
    plato_id: 10,
    name: "Arroz blanco",
    description: "Con tu carne favorita",
    image_url: null,
    price: 150,
    category: "Platos",
    sort_order: 1,
    modifier_groups: [
      {
        id: "g-carne",
        name: "Elige tu carne",
        required: true,
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 0,
        options: [
          {
            id: "o-pollo",
            groupId: "g-carne",
            name: "Pollo horneado",
            extraPrice: 75,
            maxQuantity: 1,
            available: true,
            sortOrder: 0,
          },
          {
            id: "o-chuleta",
            groupId: "g-carne",
            name: "Chuleta",
            extraPrice: 60,
            maxQuantity: 1,
            available: false,
            sortOrder: 1,
          },
        ],
      },
      {
        id: "g-extras",
        name: "Adicionales",
        required: false,
        minSelect: 0,
        maxSelect: 5,
        sortOrder: 1,
        options: [
          {
            id: "o-aguacate",
            groupId: "g-extras",
            name: "Aguacate",
            extraPrice: 40,
            maxQuantity: 1,
            available: true,
            sortOrder: 0,
          },
        ],
      },
    ],
  };

  it("renders shared modifier groups, disables confirm until required group satisfied, and submits opciones", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();

    flushSync(() => {
      root.render(
        <DishExtrasModal
          isOpen={true}
          onClose={onClose}
          dish={dishWithModifiers}
          availableExtras={legacyExtras}
          currencyCode="DOP"
          onConfirm={onConfirm}
        />
      );
    });

    expect(container.textContent).toContain("Elige tu carne");
    expect(container.textContent).toContain("Obligatorio");
    expect(container.textContent).toContain("Adicionales");
    expect(container.textContent).toContain("Agotado");
    expect(container.textContent).not.toContain("Agregar extras");

    const confirmBtn = findElement(
      container,
      (el) => el.attributes["data-testid"] === "link-dish-modal-confirm"
    );
    expect(confirmBtn?.attributes.disabled).toBeDefined();
    expect(confirmBtn?.textContent).toContain("Elige: Elige tu carne");

    const polloRadio = findElement(
      container,
      (el) => el.attributes.role === "radio" && el.textContent.includes("Pollo horneado")
    );
    flushSync(() => {
      polloRadio!.dispatchEvent({ type: "click", bubbles: true });
    });

    expect(confirmBtn?.attributes.disabled).toBeUndefined();
    expect(container.textContent).toContain("225");

    flushSync(() => {
      confirmBtn!.dispatchEvent({ type: "click", bubbles: true });
    });

    expect(onConfirm).toHaveBeenCalledWith({
      quantity: 1,
      notes: "",
      extras: [],
      opciones: [
        {
          group_id: "g-carne",
          group_name: "Elige tu carne",
          option_id: "o-pollo",
          option_name: "Pollo horneado",
          extra_price: 75,
          quantity: 1,
        },
      ],
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("keeps the legacy extras block for dishes without modifier_groups", () => {
    const plainDish: LinkMenuItem = {
      id: "m-2",
      plato_id: 20,
      name: "Pechuga a la plancha",
      description: null,
      image_url: null,
      price: 300,
      category: "Platos",
      sort_order: 2,
    };
    const onConfirm = vi.fn();

    flushSync(() => {
      root.render(
        <DishExtrasModal
          isOpen={true}
          onClose={vi.fn()}
          dish={plainDish}
          availableExtras={legacyExtras}
          currencyCode="DOP"
          onConfirm={onConfirm}
        />
      );
    });

    expect(container.textContent).toContain("Agregar extras");
    expect(container.textContent).toContain("Papas fritas");

    const addExtraBtn = findElement(
      container,
      (el) => el.tagName === "BUTTON" && el.attributes["aria-label"] === "Agregar Papas fritas"
    );
    flushSync(() => {
      addExtraBtn!.dispatchEvent({ type: "click", bubbles: true });
    });

    const confirmBtn = findElement(
      container,
      (el) => el.attributes["data-testid"] === "link-dish-modal-confirm"
    );
    flushSync(() => {
      confirmBtn!.dispatchEvent({ type: "click", bubbles: true });
    });

    expect(onConfirm).toHaveBeenCalledWith({
      quantity: 1,
      notes: "",
      extras: [
        {
          plato_id: 901,
          name: "Papas fritas",
          price: 80,
          quantity: 1,
        },
      ],
    });
  });

  it("omits modifier_groups in asLinkMenuPayload when server returns [] (gated plan / plain dish)", () => {
    const payload = asLinkMenuPayload({
      available: true,
      link_type: "public",
      allow_extras: false,
      items: [
        {
          id: "m-plain",
          plato_id: 30,
          name: "Sancocho",
          description: null,
          image_url: null,
          price: 280,
          category: "Sopas",
          sort_order: 1,
          modifier_groups: [],
        },
      ],
      extras: [],
    });

    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].modifier_groups).toBeUndefined();
    expect("modifier_groups" in payload.items[0]).toBe(false);
  });
});
