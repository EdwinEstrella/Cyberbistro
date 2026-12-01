import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Camarera } from "./Camarera";

vi.mock("../../../shared/hooks/useAuth", () => ({
  useAuth: () => ({
    tenantId: "tenant-1",
    user: { id: "user-1" },
    rol: "mesero",
    plan: "profesional",
    loading: false,
  }),
}));

vi.mock("../../../app/context/SucursalContext", () => ({
  useSucursal: () => ({ activeSucursalId: "suc-1", loading: false }),
}));

vi.mock("../../../shared/lib/tenantKitchenSettings", () => ({
  useKitchenEnabled: () => true,
}));

vi.mock("../../../shared/hooks/useTenantCurrency", () => ({
  useTenantCurrency: () => ({
    currencyCode: "DOP",
    currencySymbol: "RD$",
    formatMoney: (n: number) => `RD$ ${n.toFixed(2)}`,
  }),
}));

vi.mock("../../pos/hooks/useDishModifiers", () => ({
  useDishModifiers: () => ({
    enabled: true,
    loading: false,
    groupsForDish: () => [],
  }),
}));

describe("Camarera POS light render", () => {
  it("renders Camarera initial mount cleanly with modifier hook wired", () => {
    const html = renderToStaticMarkup(<Camarera />);
    expect(html).toContain("Cargando módulo de camarera...");
  });
});
