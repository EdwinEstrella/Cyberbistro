import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
// @ts-ignore react-dom types are not installed in devDependencies
import { flushSync } from "react-dom";
import { DishDetailScreen } from "./DishDetailScreen";
import type { PublicMenuItem } from "../PublicMenuOrderScreen";
import { setupFakeDom, type FakeDomEnvironment, findElement } from "../../test-utils/fakeDom";

describe("DishDetailScreen", () => {
  const sampleItem: PublicMenuItem = {
    id: "item-101",
    plato_id: 101,
    name: "Mofongo de Chicharrón",
    description: "Plátano verde majado con ajo y chicharrón crujiente",
    image_url: "https://example.com/mofongo.jpg",
    price: 450,
    category: "Platos Fuertes",
    sort_order: 1,
  };

  const formatCurrency = (val: number, cur: string) => `${cur} $${val}`;
  const formatDecimalCurrency = (val: number, cur: string) => `${cur} ${val.toFixed(2)}`;

  describe("Static markup & layout", () => {
    it("renders nothing when isOpen is false", () => {
      const html = renderToStaticMarkup(
        <DishDetailScreen
          isOpen={false}
          item={sampleItem}
          onClose={vi.fn()}
          onAddWithDetails={vi.fn()}
          currency="DOP"
          currencyFormatter={formatCurrency}
        />
      );

      expect(html).toBe("");
    });

    it("renders nothing when item is null", () => {
      const html = renderToStaticMarkup(
        <DishDetailScreen
          isOpen={true}
          item={null}
          onClose={vi.fn()}
          onAddWithDetails={vi.fn()}
          currency="DOP"
          currencyFormatter={formatCurrency}
        />
      );

      expect(html).toBe("");
    });

    it("renders full-screen layout with no backdrop, 220px hero, Volver button, and #ff7346 footer CTA", () => {
      const html = renderToStaticMarkup(
        <DishDetailScreen
          isOpen={true}
          item={sampleItem}
          onClose={vi.fn()}
          onAddWithDetails={vi.fn()}
          currency="DOP"
          currencyFormatter={formatCurrency}
        />
      );

      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('aria-labelledby="dish-detail-title"');
      expect(html).toContain("fixed inset-0 z-50");
      expect(html).toContain("bg-[#141414]");
      expect(html).toContain("max-w-[480px]");

      // No backdrop, no rounded bottom-sheet panel, no grab handle
      expect(html).not.toContain('data-testid="dish-detail-backdrop"');
      expect(html).not.toContain('data-testid="dish-detail-panel"');
      expect(html).not.toContain("rounded-t-[28px]");
      expect(html).not.toContain("h-[5px]");

      // Edge-to-edge 220px hero and top-left Volver button
      expect(html).toContain("h-[220px]");
      expect(html).toContain('alt="Mofongo de Chicharrón"');
      expect(html).toContain('aria-label="Volver"');
      expect(html).toContain("bg-black/55");

      // Dish name, description (#a3a3a3), and price
      expect(html).toContain("Mofongo de Chicharrón");
      expect(html).toContain("text-[24px]");
      expect(html).toContain("text-[#a3a3a3]");
      expect(html).toContain("Plátano verde majado con ajo y chicharrón crujiente");
      expect(html).toContain("DOP $450");

      // Kitchen notes
      expect(html).toContain("Nota para cocina");
      expect(html).toContain('placeholder="Ej.: sin cebolla, poca sal"');
      expect(html.toLowerCase()).toContain('maxlength="300"');

      // Footer stepper and primary button
      expect(html).toContain('aria-label="Quitar uno"');
      expect(html).toContain('aria-label="Agregar uno"');
      expect(html).toContain(">1</span>");
      expect(html).toContain("Agregar · DOP $450");
      expect(html).toContain("bg-[#ff7346]");
      expect(html).toContain("text-[#121212]");
      expect(html).toContain("h-[50px]");
    });

    it("shows 'Desde' in header and never '0.00' when price is 0 and required group has priced options", () => {
      const zeroBaseDish: PublicMenuItem = {
        ...sampleItem,
        name: "Moro",
        description: null,
        price: 0,
        modifier_groups: [
          {
            id: "g-tamano",
            name: "Tamaño",
            required: true,
            minSelect: 1,
            maxSelect: 1,
            sortOrder: 0,
            options: [
              {
                id: "o-peq",
                groupId: "g-tamano",
                name: "Pequeño",
                extraPrice: 120,
                maxQuantity: 1,
                available: true,
                sortOrder: 0,
              },
              {
                id: "o-gde",
                groupId: "g-tamano",
                name: "Grande",
                extraPrice: 200,
                maxQuantity: 1,
                available: true,
                sortOrder: 1,
              },
            ],
          },
        ],
      };

      const html = renderToStaticMarkup(
        <DishDetailScreen
          isOpen={true}
          item={zeroBaseDish}
          onClose={vi.fn()}
          onAddWithDetails={vi.fn()}
          currency="DOP"
          currencyFormatter={formatDecimalCurrency}
        />
      );

      expect(html).toContain("Desde DOP 120.00");
      expect(html).not.toContain("DOP 0.00");
    });

    it("renders category icon fallback when item has no image_url", () => {
      const itemNoImage: PublicMenuItem = {
        ...sampleItem,
        image_url: null,
      };

      const html = renderToStaticMarkup(
        <DishDetailScreen
          isOpen={true}
          item={itemNoImage}
          onClose={vi.fn()}
          onAddWithDetails={vi.fn()}
          currency="DOP"
          currencyFormatter={formatCurrency}
        />
      );

      expect(html).toContain('role="img"');
      expect(html).toContain('aria-label="Sin imagen para Mofongo de Chicharrón"');
      expect(html).not.toContain("<img");
    });

    it("omits description section when description is null or empty (no invented copy)", () => {
      const itemNoDesc: PublicMenuItem = {
        ...sampleItem,
        description: null,
      };

      const html = renderToStaticMarkup(
        <DishDetailScreen
          isOpen={true}
          item={itemNoDesc}
          onClose={vi.fn()}
          onAddWithDetails={vi.fn()}
          currency="DOP"
          currencyFormatter={formatCurrency}
        />
      );

      expect(html).toContain("Mofongo de Chicharrón");
      expect(html).not.toContain("Plátano verde majado");
    });

    it("prefills kitchen note if initialNotes prop is provided", () => {
      const html = renderToStaticMarkup(
        <DishDetailScreen
          isOpen={true}
          item={sampleItem}
          initialNotes="sin cebolla"
          onClose={vi.fn()}
          onAddWithDetails={vi.fn()}
          currency="DOP"
          currencyFormatter={formatCurrency}
        />
      );

      expect(html).toContain("sin cebolla");
    });
  });

  describe("Interactive behavior & accessibility", () => {
    let env: FakeDomEnvironment;
    let doc: any;
    let container: any;
    let root: any;

    beforeEach(() => {
      env = setupFakeDom();
      doc = env.doc;
      container = env.container;
      root = env.root;
    });

    afterEach(() => {
      env.cleanup();
    });

    it("locks body scroll and moves focus into Volver button on open", () => {
      const onClose = vi.fn();
      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={sampleItem}
            onClose={onClose}
            onAddWithDetails={vi.fn()}
            currency="DOP"
            currencyFormatter={formatCurrency}
          />
        );
      });

      expect(doc.body.style.overflow).toBe("hidden");
      const backBtn = findElement(
        container,
        (el) => el.tagName === "BUTTON" && el.attributes["aria-label"] === "Volver"
      );
      expect(backBtn).not.toBeNull();
      expect(doc.activeElement === backBtn).toBe(true);
    });

    it("closes when Volver button is clicked", () => {
      const onClose = vi.fn();
      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={sampleItem}
            onClose={onClose}
            onAddWithDetails={vi.fn()}
            currency="DOP"
            currencyFormatter={formatCurrency}
          />
        );
      });

      const backBtn = findElement(
        container,
        (el) => el.tagName === "BUTTON" && el.attributes["aria-label"] === "Volver"
      );
      expect(backBtn).not.toBeNull();
      backBtn!.dispatchEvent({ type: "click", bubbles: true });
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("does not render any backdrop element", () => {
      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={sampleItem}
            onClose={vi.fn()}
            onAddWithDetails={vi.fn()}
            currency="DOP"
            currencyFormatter={formatCurrency}
          />
        );
      });

      const backdrop = findElement(
        container,
        (el) => el.attributes["data-testid"] === "dish-detail-backdrop"
      );
      expect(backdrop).toBeNull();
    });

    it("closes when Escape key is pressed", () => {
      const onClose = vi.fn();
      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={sampleItem}
            onClose={onClose}
            onAddWithDetails={vi.fn()}
            currency="DOP"
            currencyFormatter={formatCurrency}
          />
        );
      });

      doc.dispatchEvent({
        type: "keydown",
        key: "Escape",
        stopPropagation: vi.fn(),
      });

      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("updates quantity with stepper, enforcing min 1 and max 99", () => {
      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={sampleItem}
            onClose={vi.fn()}
            onAddWithDetails={vi.fn()}
            currency="DOP"
            currencyFormatter={formatCurrency}
          />
        );
      });

      const decrementBtn = findElement(
        container,
        (el) => el.tagName === "BUTTON" && el.attributes["aria-label"] === "Quitar uno"
      );
      const incrementBtn = findElement(
        container,
        (el) => el.tagName === "BUTTON" && el.attributes["aria-label"] === "Agregar uno"
      );
      const qtySpan = findElement(
        container,
        (el) => el.attributes["data-testid"] === "dish-detail-qty"
      );

      expect(decrementBtn?.attributes.disabled).toBeDefined();
      expect(qtySpan?.textContent).toBe("1");

      flushSync(() => {
        incrementBtn!.dispatchEvent({ type: "click", bubbles: true });
      });
      expect(qtySpan?.textContent).toBe("2");
      expect(decrementBtn?.attributes.disabled).toBeUndefined();

      flushSync(() => {
        decrementBtn!.dispatchEvent({ type: "click", bubbles: true });
      });
      expect(qtySpan?.textContent).toBe("1");
      expect(decrementBtn?.attributes.disabled).toBeDefined();

      flushSync(() => {
        decrementBtn!.dispatchEvent({ type: "click", bubbles: true });
      });
      expect(qtySpan?.textContent).toBe("1");
    });

    it("calls onAddWithDetails with (item, qty, trimmed note) and closes on 'Agregar'", () => {
      const onAddWithDetails = vi.fn();
      const onClose = vi.fn();

      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={sampleItem}
            initialNotes="  poca grasa  "
            onClose={onClose}
            onAddWithDetails={onAddWithDetails}
            currency="DOP"
            currencyFormatter={formatCurrency}
          />
        );
      });

      const incrementBtn = findElement(
        container,
        (el) => el.tagName === "BUTTON" && el.attributes["aria-label"] === "Agregar uno"
      );
      flushSync(() => {
        incrementBtn!.dispatchEvent({ type: "click", bubbles: true });
      });

      const agregarBtn = findElement(
        container,
        (el) => el.attributes["data-testid"] === "dish-detail-add-btn"
      );
      expect(agregarBtn).not.toBeNull();
      expect(agregarBtn?.textContent).toContain("Agregar");
      expect(agregarBtn?.textContent).toContain("DOP $900");

      flushSync(() => {
        agregarBtn!.dispatchEvent({ type: "click", bubbles: true });
      });

      expect(onAddWithDetails).toHaveBeenCalledWith(sampleItem, 2, "poca grasa");
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("calls onAddWithDetails with undefined note when textarea is empty", () => {
      const onAddWithDetails = vi.fn();
      const onClose = vi.fn();

      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={sampleItem}
            initialNotes=""
            onClose={onClose}
            onAddWithDetails={onAddWithDetails}
            currency="DOP"
            currencyFormatter={formatCurrency}
          />
        );
      });

      const agregarBtn = findElement(
        container,
        (el) => el.attributes["data-testid"] === "dish-detail-add-btn"
      );
      expect(agregarBtn).not.toBeNull();
      agregarBtn!.dispatchEvent({ type: "click", bubbles: true });

      expect(onAddWithDetails).toHaveBeenCalledWith(sampleItem, 1, undefined);
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("renders modifier groups, disables Agregar until required groups are satisfied, updates price, and submits snapshot", () => {
      const onAddWithDetails = vi.fn();
      const onClose = vi.fn();
      const dishWithModifiers: PublicMenuItem = {
        ...sampleItem,
        price: 150,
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
                id: "o-res",
                groupId: "g-carne",
                name: "Res guisada",
                extraPrice: 0,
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

      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={dishWithModifiers}
            onClose={onClose}
            onAddWithDetails={onAddWithDetails}
            currency="DOP"
            currencyFormatter={formatCurrency}
          />
        );
      });

      expect(container.textContent).toContain("Elige tu carne");
      expect(container.textContent).toContain("Elige 1");
      expect(container.textContent).toContain("Obligatorio");
      expect(container.textContent).toContain("Adicionales");
      expect(container.textContent).toContain("Hasta 5");
      expect(container.textContent).toContain("Opcional");
      expect(container.textContent).toContain("Agotado");

      const agregarBtn = findElement(
        container,
        (el) => el.attributes["data-testid"] === "dish-detail-add-btn"
      );
      expect(agregarBtn?.attributes.class).toContain("min-w-0");
      const labelSpan = agregarBtn
        ? findElement(agregarBtn, (el) => el.tagName === "SPAN")
        : null;
      expect(labelSpan?.attributes.class).toContain("truncate");
      expect(agregarBtn?.attributes.disabled).toBeDefined();
      expect(agregarBtn?.textContent).toContain("Elige: Elige tu carne");

      const polloRadio = findElement(
        container,
        (el) => el.attributes.role === "radio" && el.textContent.includes("Pollo horneado")
      );
      expect(polloRadio).not.toBeNull();

      flushSync(() => {
        polloRadio!.dispatchEvent({ type: "click", bubbles: true });
      });

      expect(agregarBtn?.attributes.disabled).toBeUndefined();
      expect(agregarBtn?.textContent).toContain("Agregar");
      expect(agregarBtn?.textContent).toContain("DOP $225");

      const aguacateCheckbox = findElement(
        container,
        (el) => el.attributes.role === "checkbox" && el.textContent.includes("Aguacate")
      );
      expect(aguacateCheckbox).not.toBeNull();

      flushSync(() => {
        aguacateCheckbox!.dispatchEvent({ type: "click", bubbles: true });
      });

      expect(agregarBtn?.textContent).toContain("DOP $265");

      const incrementBtn = findElement(
        container,
        (el) => el.tagName === "BUTTON" && el.attributes["aria-label"] === "Agregar uno"
      );
      flushSync(() => {
        incrementBtn!.dispatchEvent({ type: "click", bubbles: true });
      });
      expect(agregarBtn?.textContent).toContain("DOP $530");

      flushSync(() => {
        agregarBtn!.dispatchEvent({ type: "click", bubbles: true });
      });

      expect(onAddWithDetails).toHaveBeenCalledWith(
        dishWithModifiers,
        2,
        undefined,
        [
          {
            group_id: "g-carne",
            group_name: "Elige tu carne",
            option_id: "o-pollo",
            option_name: "Pollo horneado",
            extra_price: 75,
            quantity: 1,
          },
          {
            group_id: "g-extras",
            group_name: "Adicionales",
            option_id: "o-aguacate",
            option_name: "Aguacate",
            extra_price: 40,
            quantity: 1,
          },
        ]
      );
      expect(onClose).toHaveBeenCalledTimes(1);
    });

    it("accordion: opens first required unmet group, auto-advances on single-select, summarizes collapsed header, collapses all when done, and allows manual toggle", () => {
      const multiGroupDish: PublicMenuItem = {
        ...sampleItem,
        price: 250,
        modifier_groups: [
          {
            id: "g-salsa",
            name: "Salsa",
            required: false,
            minSelect: 0,
            maxSelect: 1,
            sortOrder: 0,
            options: [
              {
                id: "o-roja",
                groupId: "g-salsa",
                name: "Salsa roja",
                extraPrice: 0,
                maxQuantity: 1,
                available: true,
                sortOrder: 0,
              },
            ],
          },
          {
            id: "g-carne",
            name: "Elige tu carne",
            required: true,
            minSelect: 1,
            maxSelect: 1,
            sortOrder: 1,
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
            ],
          },
          {
            id: "g-extras",
            name: "Extras",
            required: false,
            minSelect: 0,
            maxSelect: 5,
            sortOrder: 2,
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
        ],
      };

      flushSync(() => {
        root.render(
          <DishDetailScreen
            isOpen={true}
            item={multiGroupDish}
            onClose={vi.fn()}
            onAddWithDetails={vi.fn()}
            currency="DOP"
            currencyFormatter={formatDecimalCurrency}
          />,
        );
      });

      const getRegions = () => {
        const regions: any[] = [];
        const walk = (n: any) => {
          if (!n) return;
          if (n.nodeType === 1 && n.attributes?.role === "region") regions.push(n);
          for (const c of n.childNodes ?? []) walk(c);
        };
        walk(container);
        return regions;
      };

      const getHeaderButtons = () => {
        const btns: any[] = [];
        const walk = (n: any) => {
          if (!n) return;
          if (
            n.nodeType === 1 &&
            n.tagName === "BUTTON" &&
            n.attributes?.["aria-expanded"] !== undefined
          ) {
            btns.push(n);
          }
          for (const c of n.childNodes ?? []) walk(c);
        };
        walk(container);
        return btns;
      };

      // On open: only 1 region rendered, and it is g-carne (first required unmet group)
      expect(getRegions()).toHaveLength(1);
      expect(container.textContent).toContain("Res encebollada");
      expect(container.textContent).not.toContain("Salsa roja");
      expect(container.textContent).not.toContain("Tajada de aguacate");

      // Spy scrollIntoView on the Extras header button
      const extrasHeaderBefore = getHeaderButtons()[2];
      const scrollSpy = vi.fn();
      extrasHeaderBefore.scrollIntoView = scrollSpy;

      // Pick single-select option in g-carne -> collapses g-carne, auto-opens g-extras
      const resRadio = findElement(
        container,
        (el) => el.attributes.role === "radio" && el.textContent.includes("Res encebollada"),
      );
      flushSync(() => {
        resRadio!.dispatchEvent({ type: "click", bubbles: true });
      });

      expect(getRegions()).toHaveLength(1);
      expect(container.textContent).toContain("Tajada de aguacate");
      expect(scrollSpy).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });

      // Collapsed g-carne header shows summary and ✓ Listo
      const carneHeaderAfter = getHeaderButtons()[1];
      expect(carneHeaderAfter.attributes["aria-expanded"]).toBe("false");
      expect(carneHeaderAfter.textContent).toContain("Res encebollada · + DOP 50.00");
      expect(carneHeaderAfter.textContent).toContain("✓ Listo");

      // Multi-select increment does NOT auto-advance/collapse g-extras
      const plusBtn = findElement(
        container,
        (el) =>
          el.tagName === "BUTTON" &&
          el.attributes["aria-label"]?.includes("Tajada de aguacate") &&
          el.attributes["aria-label"]?.includes("Agregar"),
      );
      if (plusBtn) {
        flushSync(() => {
          plusBtn.dispatchEvent({ type: "click", bubbles: true });
        });
        expect(getRegions()).toHaveLength(1);
        expect(getHeaderButtons()[2].attributes["aria-expanded"]).toBe("true");
      }

      // Tap collapsed Salsa header -> opens Salsa, collapses Extras
      const salsaHeader = getHeaderButtons()[0];
      flushSync(() => {
        salsaHeader.dispatchEvent({ type: "click", bubbles: true });
      });
      expect(getRegions()).toHaveLength(1);
      expect(container.textContent).toContain("Salsa roja");

      // Pick Salsa roja -> no later unselected groups and no required unmet groups -> all collapse
      const salsaRadio = findElement(
        container,
        (el) => el.attributes.role === "radio" && el.textContent.includes("Salsa roja"),
      );
      flushSync(() => {
        salsaRadio!.dispatchEvent({ type: "click", bubbles: true });
      });
      expect(getRegions()).toHaveLength(0);
    });
  });
});
