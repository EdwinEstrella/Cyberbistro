import { describe, expect, it } from "vitest";
import { getMandatoryNoticeText, getUpdateModalContent } from "./updateModalContent";

const base = { remoteVersion: "12.1.60", downloadPercent: null, errorDetail: "" };

describe("getUpdateModalContent", () => {
  it("mandatory ready: install is the only way forward", () => {
    const c = getUpdateModalContent({ ...base, phase: "ready", updateKind: "desktop", mandatory: true });
    expect(c).toMatchObject({
      title: "Actualización obligatoria",
      version: "v12.1.60",
      primaryLabel: "Actualizar ahora",
      primaryAction: "install",
      secondaryLabel: null,
    });
    expect(c?.message.length).toBeLessThanOrEqual(80);
  });

  it("desktop ready: one big install action, short copy", () => {
    const c = getUpdateModalContent({ ...base, phase: "ready", updateKind: "desktop" });
    expect(c).toMatchObject({
      title: "¡Nueva versión lista!",
      version: "v12.1.60",
      primaryLabel: "Actualizar ahora",
      primaryAction: "install",
      secondaryLabel: "Más tarde",
      progress: null,
    });
    expect(c?.message.length).toBeLessThanOrEqual(60);
  });

  it("web ready: reload wording", () => {
    const c = getUpdateModalContent({ ...base, phase: "ready", updateKind: "web" });
    expect(c).toMatchObject({ primaryLabel: "Actualizar ahora", primaryAction: "install" });
    expect(c?.message).toMatch(/recarga/i);
  });

  it("available: download action", () => {
    const c = getUpdateModalContent({ ...base, phase: "available", updateKind: "desktop" });
    expect(c).toMatchObject({ primaryLabel: "Descargar", primaryAction: "download" });
  });

  it("downloading: disabled primary with clamped, rounded progress", () => {
    const c = getUpdateModalContent({ ...base, phase: "downloading", updateKind: "desktop", downloadPercent: 45.6 });
    expect(c).toMatchObject({ primaryAction: null, progress: 46, primaryLabel: "Descargando… 46%" });
    expect(getUpdateModalContent({ ...base, phase: "downloading", updateKind: "desktop", downloadPercent: 140 })?.progress).toBe(100);
  });

  it("error: retry with a short detail", () => {
    const c = getUpdateModalContent({ ...base, phase: "error", updateKind: "desktop", errorDetail: "x".repeat(500) });
    expect(c).toMatchObject({ primaryLabel: "Reintentar", primaryAction: "retry" });
    expect(c!.message.length).toBeLessThanOrEqual(120);
  });

  it("falls back to generic wording without a version", () => {
    const c = getUpdateModalContent({ ...base, remoteVersion: null, phase: "ready", updateKind: "desktop" });
    expect(c?.version).toBe("");
  });

  it.each(["idle", "unsupported", "checking"] as const)("renders nothing on %s", (phase) => {
    expect(getUpdateModalContent({ ...base, phase, updateKind: "desktop" })).toBeNull();
  });
});

describe("getMandatoryNoticeText", () => {
  it("shows the download progress while the required update downloads", () => {
    expect(getMandatoryNoticeText({ phase: "downloading", downloadPercent: 44.6 })).toBe(
      "Actualización obligatoria: descargando… 45%. Puedes seguir trabajando."
    );
  });

  it("says it will download as soon as there is internet otherwise", () => {
    for (const phase of ["idle", "checking", "available", "error"] as const) {
      expect(getMandatoryNoticeText({ phase, downloadPercent: null })).toBe(
        "Actualización obligatoria pendiente. Se descarga sola cuando haya internet."
      );
    }
  });
});
