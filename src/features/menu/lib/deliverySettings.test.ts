import { describe, expect, it, vi } from "vitest";
import { readZoneDrafts } from "./deliverySettings";

vi.mock("../../../shared/lib/supabase", () => ({ supabase: {} }));

const row = (name: string, fee: string, id = name) => ({ id, name, fee });

describe("zones form", () => {
  it("reads names and fees, ignoring empty rows", () => {
    expect(readZoneDrafts([row(" Centro ", "1,050"), row("", "", "x"), row("Cerca", "0")])).toEqual({
      ok: true,
      zones: [
        { id: " Centro ", name: "Centro", fee: 1050 },
        { id: "Cerca", name: "Cerca", fee: 0 },
      ],
    });
  });

  it.each([
    [[], "Agrega al menos una zona."],
    [[row("", "50", "x")], "Escribe el nombre de cada zona."],
    [[row("Centro", "")], "Escribe cuánto cobras en Centro. Si es gratis, pon 0."],
    [[row("Centro", "50"), row("centro", "60")], "La zona centro está repetida."],
  ])("explains what is missing (%#)", (drafts, message) => {
    expect(readZoneDrafts(drafts)).toEqual({ ok: false, message });
  });
});
