import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { Dashboard } from "./Dashboard";

vi.mock("../../../app/context/VentaCartSearchContext", () => ({
  useVentaCartSearch: () => ({ query: "", setQuery: vi.fn() }),
}));

vi.mock("../../../app/context/SucursalContext", () => ({
  useSucursal: () => ({ activeSucursalId: "suc-1", loading: false }),
}));

vi.mock("../../../shared/hooks/useAuth", () => ({
  useAuth: () => ({
    tenantId: "tenant-1",
    user: { id: "user-1" },
    rol: "admin",
    plan: "profesional",
    loading: false,
  }),
  ensureAuthSessionFresh: vi.fn(async () => {}),
}));

vi.mock("../../../shared/context/ThemeContext", () => ({
  useTheme: () => ({ theme: "dark", toggleTheme: vi.fn() }),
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

describe("Dashboard POS light render", () => {
  it("renders POS shell and Pedido Actual panel with modifier support wired", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );

    expect(html).toContain("Pedido Actual");
    expect(html).toContain("Seleccionar mesa");
    expect(html).toContain("Para llevar");
  });
});
