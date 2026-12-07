import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// @ts-ignore react-dom types are not installed in devDependencies
import { flushSync } from "react-dom";
import type { ModifierGroup } from "../../menu/lib/modifiers";
import {
  createModifierPickerState,
  deriveModifierPickerState,
} from "../../pos/lib/modifierPickerState";
import {
  setupFakeDom,
  type FakeDomEnvironment,
} from "../test-utils/fakeDom";
import { ModifierGroupSections } from "./ModifierGroupSections";

const formatCurrency = (val: number, cur: string) => `${cur} ${val.toFixed(2)}`;

const sampleGroups: ModifierGroup[] = [
  {
    id: "g-carne",
    name: "Elige tu carne",
    required: true,
    minSelect: 1,
    maxSelect: 1,
    sortOrder: 0,
    options: [
      {
        id: "o-res",
        groupId: "g-carne",
        name: "Res encebollada",
        extraPrice: 50,
        maxQuantity: 1,
        available: true,
        sortOrder: 0,
      },
      {
        id: "o-pollo",
        groupId: "g-carne",
        name: "Pollo horneado",
        extraPrice: 0,
        maxQuantity: 1,
        available: true,
        sortOrder: 1,
      },
    ],
  },
  {
    id: "g-extras",
    name: "Extras",
    required: false,
    minSelect: 0,
    maxSelect: 5,
    sortOrder: 1,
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
    ],
  },
];

function findAllElements(
  root: any,
  predicate: (el: any) => boolean,
): any[] {
  const results: any[] = [];
  const walk = (node: any) => {
    if (!node) return;
    if (node.nodeType === 1 && predicate(node)) {
      results.push(node);
    }
    for (const child of node.childNodes ?? []) {
      walk(child);
    }
  };
  walk(root);
  return results;
}

describe("ModifierGroupSections", () => {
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

  it("renders all groups expanded without accordion controls when collapsible is omitted (default)", () => {
    const state = createModifierPickerState({ groups: sampleGroups, basePrice: 250 });
    const derived = deriveModifierPickerState(state);

    flushSync(() => {
      root.render(
        <ModifierGroupSections
          variant="link"
          groups={state.groups}
          selections={state.selections}
          groupStatuses={derived.groupStatuses}
          currency="DOP"
          currencyFormatter={formatCurrency}
          onSelectSingle={vi.fn()}
          onIncrementOption={vi.fn()}
          onDecrementOption={vi.fn()}
        />,
      );
    });

    const regions = findAllElements(
      container,
      (el) => el.attributes.role === "region",
    );
    expect(regions).toHaveLength(0);

    expect(container.textContent).toContain("Res encebollada");
    expect(container.textContent).toContain("Tajada de aguacate");
  });

  it("renders accessible accordion headers and only the open group's region when collapsible is true", () => {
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
    const onToggleGroup = vi.fn();

    flushSync(() => {
      root.render(
        <ModifierGroupSections
          variant="public"
          collapsible
          openGroupId="g-extras"
          onToggleGroup={onToggleGroup}
          groups={state.groups}
          selections={state.selections}
          groupStatuses={derived.groupStatuses}
          currency="DOP"
          currencyFormatter={formatCurrency}
          onSelectSingle={vi.fn()}
          onIncrementOption={vi.fn()}
          onDecrementOption={vi.fn()}
        />,
      );
    });

    const buttons = findAllElements(
      container,
      (el) =>
        el.tagName === "BUTTON" &&
        el.attributes["aria-expanded"] !== undefined,
    );
    expect(buttons).toHaveLength(2);

    const carneBtn = buttons[0];
    const extrasBtn = buttons[1];

    for (const btn of buttons) {
      expect(btn.parentNode?.tagName).toBe("H3");
      const disallowedDescendants = findAllElements(
        btn,
        (el) =>
          el !== btn &&
          (el.tagName === "H3" || el.tagName === "P" || el.tagName === "DIV"),
      );
      expect(disallowedDescendants).toHaveLength(0);
    }

    expect(carneBtn.attributes["aria-expanded"]).toBe("false");
    expect(carneBtn.attributes.class).toContain("min-h-[44px]");
    expect(carneBtn.textContent).toContain("Res encebollada · + DOP 50.00");
    expect(carneBtn.textContent).toContain("✓ Listo");

    expect(extrasBtn.attributes["aria-expanded"]).toBe("true");
    expect(extrasBtn.attributes["aria-controls"]).toBeTruthy();

    const regions = findAllElements(
      container,
      (el) => el.attributes.role === "region",
    );
    expect(regions).toHaveLength(1);
    expect(regions[0].attributes.id).toBe(extrasBtn.attributes["aria-controls"]);
    expect(regions[0].attributes["aria-labelledby"]).toBe(extrasBtn.attributes.id);

    expect(container.textContent).toContain("Tajada de aguacate");
    expect(container.textContent).not.toContain("Pollo horneado");

    flushSync(() => {
      carneBtn.dispatchEvent({ type: "click", bubbles: true });
    });
    expect(onToggleGroup).toHaveBeenCalledWith("g-carne");
  });
});
