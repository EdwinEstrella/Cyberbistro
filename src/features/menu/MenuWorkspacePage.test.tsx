import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { DigitalMenuPage } from "./DigitalMenuPage";
import { resolveDigitalMenuTab } from "./lib/digitalMenuTabs";
import { MenuWorkspacePage, resolveMenuWorkspaceTab } from "./MenuWorkspacePage";
import type { Plan } from "../../shared/lib/planFeatures";

const mockAuth = vi.hoisted(() => ({
  tenantId: "tenant-1" as string | null,
  plan: "basico" as Plan,
}));

const mockCatalogState = vi.hoisted(() => ({
  platos: [
    {
      id: 1,
      nombre: "Mofongo Clásico",
      precio: 350,
      categoria: "Mofongos",
      disponible: true,
      va_a_cocina: true,
      is_extra: false,
    },
    {
      id: 2,
      nombre: "Jugo Natural",
      precio: 100,
      categoria: "Bebidas",
      disponible: false,
      va_a_cocina: false,
      is_extra: false,
    },
  ],
  menuCategories: [
    { id: "c1", tenant_id: "tenant-1", nombre: "Mofongos", color: "#eab308", sort_order: 0 },
    { id: "c2", tenant_id: "tenant-1", nombre: "Bebidas", color: "#32d74b", sort_order: 1 },
  ],
}));

const mockAdminData = vi.hoisted(() => ({
  loading: false,
  loadData: vi.fn(),
  data: {
    settings: {
      id: "settings-1",
      tenant_id: "tenant-1",
      sucursal_id: null,
      enabled: true,
      public_slug: "cyber-bistro",
      title: "Cyber Bistro",
      description: "Comida criolla",
      logo_url: null,
      banner_url: null,
      theme: { accentColor: "#f97316" },
      menu_id: null,
    },
    menus: [
      {
        id: "menu-1",
        tenant_id: "tenant-1",
        sucursal_id: "suc-1",
        name: "Menú Ejecutivo",
        schedule_mode: "weekly",
        active: true,
      },
    ],
    platos: [
      { id: 1, nombre: "Mofongo Clásico", precio: 350, categoria: "Mofongos", disponible: true, va_a_cocina: true },
      { id: 2, nombre: "Jugo Natural", precio: 100, categoria: "Bebidas", disponible: false, va_a_cocina: false },
    ],
    menuItems: [
      { id: "mi-1", tenant_id: "tenant-1", plato_id: 1, visible: true, display_name: "Mofongo de la casa", image_url: "https://cdn.example.com/m.jpg" },
    ],
    tableCount: 6,
  },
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
    activeSucursalId: "suc-1",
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

vi.mock("./hooks/useDishCatalog", () => ({
  useDishCatalog: () => ({
    platos: mockCatalogState.platos,
    menuCategories: mockCatalogState.menuCategories,
    allCategories: mockCatalogState.menuCategories,
    loading: false,
    saving: false,
    error: "",
    setError: vi.fn(),
    categoryError: "",
    setCategoryError: vi.fn(),
    selectedId: 1,
    selected: mockCatalogState.platos[0],
    mode: "edit",
    form: {
      nombre: "Mofongo Clásico",
      precio: "350",
      categoria: "Mofongos",
      disponible: true,
      va_a_cocina: true,
      is_extra: false,
    },
    setForm: vi.fn(),
    activeFilter: "Todos",
    setActiveFilter: vi.fn(),
    searchQuery: "",
    setSearchQuery: vi.fn(),
    categories: ["Todos", "Mofongos", "Bebidas"],
    categoryOptions: ["Mofongos", "Bebidas"],
    categorySuggestions: [],
    filteredPlatos: mockCatalogState.platos,
    getCatColor: () => "#eab308",
    categoryDraft: "",
    setCategoryDraft: vi.fn(),
    categoryColorDraft: "#ff906d",
    setCategoryColorDraft: vi.fn(),
    editingCategoryId: null,
    openAdd: vi.fn(),
    openEdit: vi.fn(),
    closeEditor: vi.fn(),
    handleSave: vi.fn(),
    updateDish: vi.fn(),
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
  usePublicMenuAdminData: () => mockAdminData,
}));

vi.mock("../menu-links/components/MenuLinksList", () => ({
  MenuLinksList: () => <div data-testid="menu-links-list" />,
}));

function renderAt(url: string) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/carta" element={<MenuWorkspacePage />} />
        <Route path="/menu-links" element={<DigitalMenuPage />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("Menú (local) and Menú digital", () => {
  beforeEach(() => {
    mockAuth.tenantId = "tenant-1";
    mockAuth.plan = "basico";
    mockAdminData.loading = false;
    mockAdminData.data.tableCount = 6;
  });

  it("resolves tabs of each screen and falls back to its first one", () => {
    expect(resolveMenuWorkspaceTab(null)).toBe("menu");
    expect(resolveMenuWorkspaceTab("horarios")).toBe("menu");
    expect(resolveMenuWorkspaceTab("opciones")).toBe("opciones");
    expect(resolveDigitalMenuTab(null)).toBe("resumen");
    expect(resolveDigitalMenuTab("unknown")).toBe("resumen");
    for (const tab of ["platos", "horarios", "apariencia", "enlace", "pedidos"]) {
      expect(resolveDigitalMenuTab(tab)).toBe(tab);
    }
  });

  it("local menu shows dishes and options only, on every plan", () => {
    for (const plan of ["basico", "profesional"] as Plan[]) {
      mockAuth.plan = plan;
      const html = renderAt("/carta");

      expect(html).toContain("Platos y categorías");
      expect(html).toContain('placeholder="Buscar plato u opción…"');
      expect(html).toContain("+ Plato");
      expect(html).toContain("+ Categoría");
      expect(html).toContain("Mofongo Clásico");
      expect(html).toContain("El cliente paga");
      for (const digital of ["Vista previa", "Enlace y QR", "Apariencia", "Horarios", "Foto del Plato"]) {
        expect(html).not.toContain(digital);
      }
    }
  });

  it("locks Opciones on basico and opens it on profesional", () => {
    const locked = renderAt("/carta?tab=opciones");
    expect(locked).toContain("Plan Superior Requerido");
    expect(locked).toContain("Bloqueado");

    mockAuth.plan = "profesional";
    const open = renderAt("/carta?tab=opciones");
    expect(open).toContain("+ Grupo");
    expect(open).not.toContain("Plan Superior Requerido");
  });

  it("digital menu requires its plan", () => {
    const html = renderAt("/menu-links");
    expect(html).toContain("Plan Superior Requerido");
    expect(html).not.toContain("Enlace y QR");
  });

  it("digital summary counts what customers see", () => {
    mockAuth.plan = "profesional";
    const html = renderAt("/menu-links");

    expect(html).toContain("Lo que ven tus clientes");
    expect(html).toContain("Visibles");
    expect(html).toContain("Sin foto");
    expect(html).toContain("Agotados hoy");
    expect(html).toContain("Menú público activo:");
    expect(html).toContain("Accesos rápidos");
  });

  it("digital dishes tab shows public name, photo and visibility", () => {
    mockAuth.plan = "profesional";
    const html = renderAt("/menu-links?tab=platos");

    expect(html).toContain("Mofongo de la casa");
    expect(html).toContain("https://cdn.example.com/m.jpg");
    expect(html).toContain("usa los platos y precios de tu Menú");
  });

  it("asks how delivery is charged", () => {
    mockAuth.plan = "profesional";
    expect(renderAt("/menu-links?tab=envio")).toContain("¿Cómo cobras el envío?");
  });

  it("renders loading spinner on digital tabs while data loads", () => {
    mockAuth.plan = "profesional";
    mockAdminData.loading = true;
    const html = renderAt("/menu-links?tab=apariencia");
    expect(html).toContain("Cargando configuración del menú digital...");
    expect(html).not.toContain("Datos del Menú Público");
  });

  it("composes horarios, apariencia, enlace and pedidos", () => {
    mockAuth.plan = "profesional";

    const horarios = renderAt("/menu-links?tab=horarios");
    expect(horarios).toContain("Calendario del Menú Público");
    expect(horarios).toContain("Menú Ejecutivo");

    const apariencia = renderAt("/menu-links?tab=apariencia");
    expect(apariencia).toContain("Datos del Menú Público");
    expect(apariencia).toContain("Información para tus clientes");

    const enlace = renderAt("/menu-links?tab=enlace");
    expect(enlace).toContain("Código QR y Enlace Público");
    expect(enlace).toContain("6 mesas");
    expect(enlace).toContain("Links de empresa");

    const pedidos = renderAt("/menu-links?tab=pedidos");
    expect(pedidos).toContain("Pedidos online y entrega a domicilio");
    expect(pedidos).toContain("Ir a Pedidos entrantes");
  });
});
