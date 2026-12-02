import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { OptionSnapshot } from "../../menu/lib/modifiers";
import { CartLineOptionsSummary } from "./CartLineOptionsSummary";

describe("CartLineOptionsSummary", () => {
  it("returns empty markup when there are no options and no note", () => {
    expect(renderToStaticMarkup(<CartLineOptionsSummary opciones={[]} />)).toBe("");
    expect(renderToStaticMarkup(<CartLineOptionsSummary opciones={null} nota="   " />)).toBe("");
  });

  it("highlights options with extra_price in primary color and shows (+price)", () => {
    const opciones: OptionSnapshot[] = [
      {
        group_id: "g1",
        group_name: "Carne",
        option_id: "o1",
        option_name: "Res guisada",
        extra_price: 0,
        quantity: 1,
      },
      {
        group_id: "g2",
        group_name: "Adicionales",
        option_id: "o2",
        option_name: "Tostones",
        extra_price: 60,
        quantity: 2,
      },
    ];

    const html = renderToStaticMarkup(
      <CartLineOptionsSummary opciones={opciones} nota="sin sal" />,
    );

    expect(html).toContain("Res guisada");
    expect(html).toContain("text-muted-foreground");
    expect(html).toContain("2x Tostones (+60)");
    expect(html).toContain("text-primary");
    expect(html).toContain("Nota: sin sal");
  });
});
