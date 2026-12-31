import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MenuCover } from "./MenuCover";

describe("MenuCover", () => {
  it("shows the cover photo and the business description", () => {
    const html = renderToStaticMarkup(
      <MenuCover bannerUrl=" https://example.com/portada.jpg " description="Parrilla y buen ambiente" />
    );
    expect(html).toContain('src="https://example.com/portada.jpg"');
    expect(html).toContain("Parrilla y buen ambiente");
  });

  it("shows only what is configured", () => {
    expect(renderToStaticMarkup(<MenuCover description="Solo texto" />)).not.toContain("<img");
    expect(renderToStaticMarkup(<MenuCover bannerUrl="  " description={null} />)).toBe("");
  });
});
