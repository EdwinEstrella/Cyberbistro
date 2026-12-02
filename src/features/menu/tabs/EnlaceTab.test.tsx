import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { EnlaceTab } from "./EnlaceTab";

vi.mock("../../menu-links/components/MenuLinksList", () => ({
  MenuLinksList: () => <div data-testid="menu-links-list" />,
}));

function renderEnlaceTab(overrides: Partial<Parameters<typeof EnlaceTab>[0]> = {}) {
  return renderToStaticMarkup(
    <EnlaceTab
      tenantId="tenant-1"
      sucursalId="suc-1"
      enabled={true}
      canUseCompanyLinks={false}
      qrCodeDataUrl="data:image/png;base64,mockqr"
      qrUrl="https://cloudix-app.azokia.com/#/menu/cyber-bistro"
      copiedLink={false}
      onCopyLink={vi.fn()}
      onDownloadQR={vi.fn()}
      tableCount={10}
      tableQrItems={[]}
      tableQrOpen={false}
      onToggleTableQrOpen={vi.fn()}
      tableQrGenerating={false}
      onDownloadTableQr={vi.fn()}
      onPrintAllTableQrs={vi.fn()}
      {...overrides}
    />
  );
}

describe("EnlaceTab", () => {
  it("renders share section, table QR count, and locked company links panel when company links are unavailable", () => {
    const html = renderEnlaceTab({ tableCount: 10, canUseCompanyLinks: false });

    expect(html).toContain("Código QR y Enlace Público");
    expect(html).toContain("Códigos QR por mesa");
    expect(html).toContain("10 mesas");
    expect(html).toContain("Links de empresa");
    expect(html).toContain("Función Exclusiva");
    expect(html).toContain("Plan Empresarial Requerido");
    expect(html).toContain("Subir a Plan Empresarial por WhatsApp");
  });

  it("renders empty-count helper text when tableCount is 0", () => {
    const html = renderEnlaceTab({ tableCount: 0 });

    expect(html).toContain("Códigos QR por mesa");
    expect(html).toContain("Configurá la cantidad de mesas en Ajustes para generar los QR.");
  });

  it("renders MenuLinksList when canUseCompanyLinks is true", () => {
    const html = renderEnlaceTab({ canUseCompanyLinks: true });

    expect(html).toContain('data-testid="menu-links-list"');
    expect(html).not.toContain("Plan Empresarial Requerido");
  });
});
