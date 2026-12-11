import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { AppUpdateOverlay } from "./AppUpdateOverlay";

const state = vi.hoisted(() => ({ current: {} as Record<string, unknown> }));

vi.mock("../AppUpdateContext", () => ({
  useAppUpdate: () => state.current,
}));

function setState(overrides: Record<string, unknown>) {
  state.current = {
    phase: "ready",
    updateKind: "desktop",
    remoteVersion: "12.1.60",
    downloadPercent: null,
    errorDetail: "",
    isUpdateCardVisible: true,
    mandatoryUpdate: "none",
    checkForUpdates: vi.fn(),
    downloadUpdate: vi.fn(),
    installUpdate: vi.fn(),
    closeUpdateCard: vi.fn(),
    ...overrides,
  };
}

describe("AppUpdateOverlay", () => {
  beforeEach(() => setState({}));

  it("renders a centered modal dialog with the version and one big action", () => {
    const html = renderToStaticMarkup(<AppUpdateOverlay />);

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("fixed inset-0");
    expect(html).toContain("¡Nueva versión lista!");
    expect(html).toContain("v12.1.60");
    expect(html).toContain("Actualizar ahora");
    expect(html).toContain("Más tarde");
  });

  it("renders nothing when hidden", () => {
    setState({ isUpdateCardVisible: false });
    expect(renderToStaticMarkup(<AppUpdateOverlay />)).toBe("");
  });

  it("renders nothing on phases without a message", () => {
    setState({ phase: "checking" });
    expect(renderToStaticMarkup(<AppUpdateOverlay />)).toBe("");
  });

  it("shows a progress bar and a disabled button while downloading", () => {
    setState({ phase: "downloading", downloadPercent: 30 });
    const html = renderToStaticMarkup(<AppUpdateOverlay />);

    expect(html).toContain("width:30%");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Descargando… 30%<\/button>/);
  });

  it("mandatory: forces the dialog open with no way to dismiss it", () => {
    setState({ mandatoryUpdate: "blocking", isUpdateCardVisible: false });
    const html = renderToStaticMarkup(<AppUpdateOverlay />);

    expect(html).toContain('role="dialog"');
    expect(html).toContain("Actualización obligatoria");
    expect(html).toContain("Actualizar ahora");
    expect(html).not.toContain("Más tarde");
  });

  it("pending mandatory: shows a non-dismissable notice and keeps the app usable", () => {
    setState({ mandatoryUpdate: "pending", phase: "downloading", downloadPercent: 20, isUpdateCardVisible: false });
    const html = renderToStaticMarkup(<AppUpdateOverlay />);

    expect(html).toContain('role="status"');
    expect(html).toContain("Actualización obligatoria: descargando… 20%");
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("<button");
  });
});
