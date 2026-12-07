import { describe, expect, it } from "vitest";
import { getUpdateModalContent } from "./updateModalContent";

const base = { remoteVersion: "12.1.60", downloadPercent: null, errorDetail: "" };

describe("getUpdateModalContent", () => {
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
