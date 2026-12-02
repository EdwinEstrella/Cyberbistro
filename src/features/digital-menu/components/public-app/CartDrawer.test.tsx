import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
// @ts-ignore react-dom types are not installed in devDependencies
import { flushSync } from "react-dom";
import { CartDrawer, type CartDrawerProps } from "./CartDrawer";
import type { CartLine } from "../PublicMenuOrderScreen";
import { setupFakeDom } from "../../test-utils/fakeDom";

describe("CartDrawer", () => {
  const sampleCart: CartLine[] = [
    {
      id: "line-1",
      lineId: "201::::",
      plato_id: 201,
      name: "Ceviche Mixto",
      description: "Pescado fresco, camarón y leche de tigre",
      image_url: null,
      price: 520,
      category: "Entradas",
      sort_order: 1,
      quantity: 2,
    },
  ];

  const formatCurrency = (val: number, cur: string) => `${cur} $${val}`;

  it("does not render when isOpen is false", () => {
    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={false}
        onClose={vi.fn()}
        cart={sampleCart}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={true} partySize={2} onPartySizeChange={vi.fn()}
        mesaNumero={5}
        itemCount={2}
        total={1040}
        mesaCodigo=""
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName=""
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );

    expect(html).toBe("");
  });

  it("renders cart dialog with header, items, steppers, and 'Vaciar' button when open", () => {
    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={sampleCart}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={true} partySize={2} onPartySizeChange={vi.fn()}
        mesaNumero={5}
        itemCount={2}
        total={1040}
        mesaCodigo=""
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName="Carlos"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Pedido");
    expect(html).toContain("2 items");
    expect(html).toContain("Vaciar");
    expect(html).toContain("Ceviche Mixto");
    expect(html).toContain("DOP $1040");
    expect(html).toContain(">2</span>");
    expect(html).toContain('data-testid="cart-drawer-backdrop"');
    expect(html).toContain('data-testid="cart-drawer-panel"');
  });

  it("renders 4-digit table code input with length restriction in table mode", () => {
    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={sampleCart}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={true} partySize={2} onPartySizeChange={vi.fn()}
        mesaNumero={4}
        itemCount={2}
        total={1040}
        mesaCodigo="1234"
        onMesaCodigoChange={vi.fn()}
        mesaCodeError="Código incorrecto"
        customerName="Ana"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );

    expect(html).toContain("Mesa 4");
    expect(html).toContain('placeholder="0000"');
    expect(html).toContain('maxLength="4"');
    expect(html).toContain('value="1234"');
    expect(html).toContain("Código incorrecto");
  });

  it("does not render table code input in takeout mode", () => {
    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={sampleCart}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={false} partySize={null} onPartySizeChange={vi.fn()}
        itemCount={2}
        total={1040}
        mesaCodigo=""
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName="Pedro"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );

    expect(html).not.toContain("Código de 4 dígitos");
    expect(html).not.toContain('placeholder="0000"');
  });

  it("renders PartySizePicker in table mode and handles validation", () => {
    // 1. partySize null -> button disabled + helper
    const htmlNull = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={sampleCart}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={true} partySize={null} onPartySizeChange={vi.fn()}
        mesaNumero={1}
        itemCount={2}
        total={1040}
        mesaCodigo="1234"
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName="Laura"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );
    expect(htmlNull).toContain("¿Cuántos son?");
    expect(htmlNull).toContain("Elegí la cantidad de personas para continuar");
    expect(htmlNull).toContain('disabled=""');

    // 2. partySize 4 -> button enabled + helper gone
    const htmlSet = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={sampleCart}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={true} partySize={4} onPartySizeChange={vi.fn()}
        mesaNumero={1}
        itemCount={2}
        total={1040}
        mesaCodigo="1234"
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName="Laura"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );
    expect(htmlSet).not.toContain("Elegí la cantidad de personas para continuar");
    expect(htmlSet).not.toContain('disabled=""');
  });

  it("does not render PartySizePicker in takeout mode", () => {
    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={sampleCart}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={false} partySize={null} onPartySizeChange={vi.fn()}
        itemCount={2}
        total={1040}
        mesaCodigo=""
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName="Pedro"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );
    expect(html).not.toContain("¿Cuántos son?");
  });

  it("displays 'Enviando...' while placing order", () => {
    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={sampleCart}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={true} partySize={2} onPartySizeChange={vi.fn()}
        mesaNumero={1}
        itemCount={2}
        total={1040}
        mesaCodigo=""
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName="Laura"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={true}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );

    expect(html).toContain("Enviando...");
    expect(html).toContain('disabled=""');
  });

  it("renders success state with order number and 'Seguir viendo el menú' CTA", () => {
    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={[]}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={true} partySize={2} onPartySizeChange={vi.fn()}
        mesaNumero={1}
        itemCount={0}
        total={0}
        mesaCodigo=""
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName=""
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={{ message: "Pedido enviado. Total: DOP $1040.00", numeroPedido: 42 }}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );

    expect(html).toContain("¡Pedido enviado!");
    expect(html).toContain("Pedido #42");
    expect(html).toContain("Seguir viendo el menú");
  });

  it("renders line kitchen notes under the dish name when present", () => {
    const cartWithNote: CartLine[] = [
      {
        ...sampleCart[0],
        notes: "sin picante, bien cocido",
      },
    ];

    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={cartWithNote}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={true} partySize={2} onPartySizeChange={vi.fn()}
        mesaNumero={1}
        itemCount={2}
        total={1040}
        mesaCodigo=""
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName="Carlos"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );

    expect(html).toContain('data-testid="cart-line-note-201"');
    expect(html).toContain("sin picante, bien cocido");
    expect(html).toContain("truncate");
    expect(html).toContain("text-[#adaaaa]");
  });

  it("renders options summary and unit price for customized cart lines", () => {
    const cartWithOptions: CartLine[] = [
      {
        ...sampleCart[0],
        lineId: "201::o1:1::",
        price: 150,
        quantity: 2,
        opciones: [
          {
            group_id: "g1",
            group_name: "Carne",
            option_id: "o1",
            option_name: "Pollo horneado",
            extra_price: 75,
            quantity: 1,
          },
        ],
      },
    ];

    const html = renderToStaticMarkup(
      <CartDrawer
        isOpen={true}
        onClose={vi.fn()}
        cart={cartWithOptions}
        onUpdateQuantity={vi.fn()}
        onClearCart={vi.fn()}
        currency="DOP"
        isTableMode={false}
        partySize={null}
        onPartySizeChange={vi.fn()}
        itemCount={2}
        total={450}
        mesaCodigo=""
        onMesaCodigoChange={vi.fn()}
        mesaCodeError={null}
        customerName="Carlos"
        onCustomerNameChange={vi.fn()}
        customerPhone=""
        onCustomerPhoneChange={vi.fn()}
        notes=""
        onNotesChange={vi.fn()}
        error={null}
        success={null}
        placing={false}
        onPlaceOrder={vi.fn()}
        currencyFormatter={formatCurrency}
      />
    );

    expect(html).toContain('data-testid="cart-line-options-201"');
    expect(html).toContain("Pollo horneado");
    expect(html).toContain("DOP $450");
    expect(html).toContain("DOP $225 c/u");
  });

  it("retains focus on active text input when parent re-renders with a new onClose identity", () => {
    const { doc, root, findElement, cleanup } = setupFakeDom();

    try {
      const baseProps: CartDrawerProps = {
        isOpen: true,
        onClose: vi.fn(),
        cart: sampleCart,
        onUpdateQuantity: vi.fn(),
        onClearCart: vi.fn(),
        currency: "DOP",
        isTableMode: true,
        mesaNumero: 5,
        itemCount: 2,
        total: 1040,
        mesaCodigo: "",
        onMesaCodigoChange: vi.fn(),
        mesaCodeError: null,
        customerName: "",
        onCustomerNameChange: vi.fn(),
        customerPhone: "",
        onCustomerPhoneChange: vi.fn(),
        notes: "",
        onNotesChange: vi.fn(),
        error: null,
        success: null,
        placing: false,
        onPlaceOrder: vi.fn(),
        currencyFormatter: formatCurrency,
        partySize: 2,
        onPartySizeChange: () => {},
      };

      const initialOnClose = vi.fn();
      flushSync(() => {
        root.render(<CartDrawer {...baseProps} onClose={initialOnClose} partySize={2} onPartySizeChange={vi.fn()} />);
      });

      const closeButton = findElement(
        (el) => el.tagName === "BUTTON" && el.attributes["aria-label"] === "Cerrar pedido"
      );
      expect(closeButton).not.toBeNull();
      expect(doc.activeElement === closeButton).toBe(true);

      const nameInput = findElement(
        (el) => el.tagName === "INPUT" && el.attributes.placeholder === "Tu nombre *"
      );
      expect(nameInput).not.toBeNull();

      // User focuses the input to type
      nameInput!.focus();
      expect(doc.activeElement === nameInput).toBe(true);

      // Parent re-renders (e.g. typing notes or customer info) with a new onClose identity
      const nextOnClose = vi.fn();
      flushSync(() => {
        root.render(<CartDrawer {...baseProps} onClose={nextOnClose} partySize={2} onPartySizeChange={vi.fn()} />);
      });

      // Assert input is still document.activeElement and not the close button
      expect(doc.activeElement === closeButton).toBe(false);
      expect(doc.activeElement === nameInput).toBe(true);
      expect((doc.activeElement as any)?.attributes?.placeholder).toBe("Tu nombre *");
    } finally {
      cleanup();
    }
  });
});
