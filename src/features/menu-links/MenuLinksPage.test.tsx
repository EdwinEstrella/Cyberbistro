import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { DigitalMenuPage } from "../menu/DigitalMenuPage";
import { canUseFeature, type Plan } from "../../shared/lib/planFeatures";
import { getMenuLinkLimit } from "./lib/menuLinkLimits";

const mockAuth = vi.hoisted(() => ({
  tenantId: "test-tenant-id" as string | null,
  plan: "profesional" as Plan,
}));

vi.mock("../../shared/hooks/useAuth", () => ({
  useAuth: () => ({
    tenantId: mockAuth.tenantId,
    plan: mockAuth.plan,
    loading: false,
    isAuthenticated: true,
  }),
}));

vi.mock("../../app/context/SucursalContext", () => ({
  useSucursal: () => ({
    activeSucursalId: "test-sucursal-id",
    sucursales: [],
    loading: false,
  }),
}));

vi.mock("../../shared/hooks/useTenantCurrency", () => ({
  useTenantCurrency: () => ({
    formatMoney: (n: number) => `RD$ ${n.toFixed(2)}`,
    currencySymbol: "RD$",
  }),
}));

vi.mock("../menu/hooks/useDishCatalog", () => ({
  useDishCatalog: () => ({
    platos: [],
    menuCategories: [],
    loading: false,
    saving: false,
    error: "",
    setError: vi.fn(),
    categoryError: "",
    setCategoryError: vi.fn(),
    selectedId: null,
    selected: null,
    mode: null,
    form: { nombre: "", precio: "", categoria: "General", disponible: true, va_a_cocina: true, is_extra: false },
    setForm: vi.fn(),
    activeFilter: "Todos",
    setActiveFilter: vi.fn(),
    searchQuery: "",
    setSearchQuery: vi.fn(),
    categories: ["Todos"],
    categoryOptions: ["General"],
    categorySuggestions: [],
    filteredPlatos: [],
    getCatColor: () => "#a1a1aa",
    categoryDraft: "",
    setCategoryDraft: vi.fn(),
    categoryColorDraft: "#ff906d",
    setCategoryColorDraft: vi.fn(),
    editingCategoryId: null,
    openAdd: vi.fn(),
    openEdit: vi.fn(),
    closeEditor: vi.fn(),
    handleSave: vi.fn(),
    handleDelete: vi.fn(),
    startEditCategory: vi.fn(),
    resetCategoryForm: vi.fn(),
    handleSaveCategory: vi.fn(),
    handleDeleteCategory: vi.fn(),
    handleUseCategorySuggestion: vi.fn(),
    reload: vi.fn(),
  }),
}));

vi.mock("../digital-menu/hooks/usePublicMenuAdminData", () => ({
  usePublicMenuAdminData: () => ({
    loading: false,
    loadData: vi.fn(),
    data: {
      settings: {
        id: "settings-1",
        tenant_id: "test-tenant-id",
        sucursal_id: null,
        enabled: true,
        public_slug: "cyber-bistro",
        title: "Cyber Bistro",
        description: "",
        logo_url: null,
        banner_url: null,
        theme: { accentColor: "#f97316" },
        menu_id: null,
      },
      menus: [],
      platos: [],
      menuItems: [],
      tableCount: 4,
    },
  }),
}));

vi.mock("./components/MenuLinksList", () => ({
  MenuLinksList: () => (
    <div data-testid="menu-links-list">
      <span>Links de empresa activos</span>
    </div>
  ),
}));

function renderEnlaceTab() {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={["/menu-links?tab=enlace"]}>
      <DigitalMenuPage />
    </MemoryRouter>
  );
}

describe("Menú Workspace Enlace y QR - Plan Gating & Section Visibility", () => {
  beforeEach(() => {
    mockAuth.tenantId = "test-tenant-id";
    mockAuth.plan = "profesional";
  });

  describe("Plan feature gating contracts", () => {
    it("digital_menu is available on profesional, empresarial and corporativo, but not basico", () => {
      expect(canUseFeature("basico", "digital_menu")).toBe(false);
      expect(canUseFeature("profesional", "digital_menu")).toBe(true);
      expect(canUseFeature("empresarial", "digital_menu")).toBe(true);
      expect(canUseFeature("corporativo", "digital_menu")).toBe(true);
    });

    it("menu_links (company links) is available on empresarial and corporativo only", () => {
      expect(canUseFeature("basico", "menu_links")).toBe(false);
      expect(canUseFeature("profesional", "menu_links")).toBe(false);
      expect(canUseFeature("empresarial", "menu_links")).toBe(true);
      expect(canUseFeature("corporativo", "menu_links")).toBe(true);
    });

    it("company link limits match plan levels", () => {
      expect(getMenuLinkLimit("basico")).toBe(0);
      expect(getMenuLinkLimit("profesional")).toBe(0);
      expect(getMenuLinkLimit("empresarial")).toBe(2);
      expect(getMenuLinkLimit("corporativo")).toBe(6);
    });
  });

  describe("Enlace tab rendering and company links gating", () => {
    it("renders login prompt when tenantId is null", () => {
      mockAuth.tenantId = null;
      const html = renderEnlaceTab();
      expect(html).toContain("Inicia sesión para administrar el menú digital.");
    });

    it("on Profesional plan: renders QR/share section, and Links de empresa section is locked with upsell to Empresarial", () => {
      mockAuth.plan = "profesional";
      const html = renderEnlaceTab();

      expect(html).toContain("Código QR y Enlace Público");
      expect(html).toContain("Links de empresa");
      expect(html).toContain("Plan Empresarial Requerido");
      expect(html).toContain("Función Exclusiva");
      expect(html).toContain("Subir a Plan Empresarial por WhatsApp");
      expect(html).not.toContain('data-testid="menu-links-list"');
    });

    it("on Empresarial plan: renders QR/share section AND unlocked Links de empresa list", () => {
      mockAuth.plan = "empresarial";
      const html = renderEnlaceTab();

      expect(html).toContain("Código QR y Enlace Público");
      expect(html).toContain("Links de empresa");
      expect(html).toContain('data-testid="menu-links-list"');
      expect(html).not.toContain("Plan Empresarial Requerido");
      expect(html).not.toContain("Subir a Plan Empresarial por WhatsApp");
    });

    it("on Corporativo plan: renders QR/share section AND unlocked Links de empresa list", () => {
      mockAuth.plan = "corporativo";
      const html = renderEnlaceTab();

      expect(html).toContain("Código QR y Enlace Público");
      expect(html).toContain("Links de empresa");
      expect(html).toContain('data-testid="menu-links-list"');
      expect(html).not.toContain("Plan Empresarial Requerido");
    });
  });
});
