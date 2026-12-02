import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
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
    platos: [],
    menuItems: [],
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
      <MenuWorkspacePage />
    </MemoryRouter>
  );
}

describe("MenuWorkspacePage", () => {
  beforeEach(() => {
    mockAuth.tenantId = "tenant-1";
    mockAuth.plan = "basico";
    mockAdminData.loading = false;
    mockAdminData.data.tableCount = 6;
  });

  it("resolves default tab to 'menu' when query param is missing or unknown", () => {
    expect(resolveMenuWorkspaceTab(null)).toBe("menu");
    expect(resolveMenuWorkspaceTab("unknown")).toBe("menu");
    expect(resolveMenuWorkspaceTab("resumen")).toBe("resumen");
    expect(resolveMenuWorkspaceTab("opciones")).toBe("opciones");
    expect(resolveMenuWorkspaceTab("horarios")).toBe("horarios");
    expect(resolveMenuWorkspaceTab("apariencia")).toBe("apariencia");
    expect(resolveMenuWorkspaceTab("enlace")).toBe("enlace");
    expect(resolveMenuWorkspaceTab("pedidos")).toBe("pedidos");
  });

  it("renders default 'menu' tab on basico plan with workspace header, dish catalog, and editor tabs, hiding DishDigitalFields, plus lock badges on gated tabs", () => {
    mockAuth.plan = "basico";
    const html = renderAt("/menu-links");

    expect(html).toContain("Platos, opciones y menú digital");
    expect(html).toContain('role="tablist"');
    expect(html).toContain('placeholder="Buscar plato u opción…"');
    expect(html).toContain("Vista previa");
    expect(html).toContain("disabled");
    expect(html).toContain("+ Plato");
    expect(html).toContain("+ Categoría");
    expect(html).toContain("bg-card border border-border font-semibold");
    expect(html).not.toContain("Arrastrá para ordenar");
    expect(html).toContain("Con opciones");
    expect(html).toContain("Agotados");
    expect(html).toContain("Mofongo Clásico");
    expect(html).toContain("Sin opciones");
    expect(html).toContain("● Activo");
    expect(html).toContain("○ No disponible");
    expect(html).toContain("El cliente paga");
    expect(html).toContain("Detalles");
    expect(html).toContain("Opciones");
    expect(html).toContain("Receta");
    expect(html).toContain("Disponibilidad");
    expect(html).toContain("Bloqueado");
    expect(html).not.toContain("Plan Superior Requerido");
    expect(html).not.toContain("Personalización en menú digital");
    expect(html).not.toContain("Foto del Plato");
  });

  it("renders enabled Vista previa button and DishDigitalFields on Detalles tab when plan has digital_menu and public menu is enabled", () => {
    mockAuth.plan = "profesional";
    const html = renderAt("/menu-links?tab=menu");

    expect(html).toContain("Vista previa");
    expect(html).not.toContain("Disponible desde el plan Profesional");
    expect(html).toContain("Personalización en menú digital");
    expect(html).toContain("Nombre Público");
    expect(html).toContain("Descripción del Plato");
    expect(html).toContain("Foto del Plato");
  });

  it("renders resumen tab with counts and quick links", () => {
    mockAuth.plan = "profesional";
    const html = renderAt("/menu-links?tab=resumen");

    expect(html).toContain("Platos activos");
    expect(html).toContain("Agotados");
    expect(html).toContain("Categorías");
    expect(html).toContain("Grupos de opciones");
    expect(html).toContain("Menú público activo:");
    expect(html).toContain("Accesos rápidos");
  });

  it("shows upgrade UI when opening gated tabs on basico plan", () => {
    mockAuth.plan = "basico";

    const opcionesHtml = renderAt("/menu-links?tab=opciones");
    expect(opcionesHtml).toContain("Función Exclusiva");
    expect(opcionesHtml).toContain("Plan Superior Requerido");
    expect(opcionesHtml).toContain("Subir de Plan por WhatsApp");
    expect(opcionesHtml).not.toContain("Biblioteca de grupos de opciones");

    const horariosHtml = renderAt("/menu-links?tab=horarios");
    expect(horariosHtml).toContain("Plan Superior Requerido");
    expect(horariosHtml).not.toContain("Calendario del Menú Público");
  });

  it("renders loading spinner on digital tabs while usePublicMenuAdminData is loading", () => {
    mockAuth.plan = "profesional";
    mockAdminData.loading = true;

    const aparienciaHtml = renderAt("/menu-links?tab=apariencia");
    expect(aparienciaHtml).toContain("Cargando configuración del menú digital...");
    expect(aparienciaHtml).not.toContain("Datos del Menú Público");

    const enlaceHtml = renderAt("/menu-links?tab=enlace");
    expect(enlaceHtml).toContain("Cargando configuración del menú digital...");
    expect(enlaceHtml).not.toContain("Código QR y Enlace Público");
  });

  it("shows gated tab composition on profesional plan (opciones, horarios, apariencia, enlace, pedidos)", () => {
    mockAuth.plan = "profesional";

    const opcionesHtml = renderAt("/menu-links?tab=opciones");
    expect(opcionesHtml).toContain("Grupos reutilizables: carnes, adicionales, bebidas de combo");
    expect(opcionesHtml).toContain("+ Grupo");
    expect(opcionesHtml).toContain("Sin grupos de opciones");
    expect(opcionesHtml).not.toContain("Plan Superior Requerido");

    const horariosHtml = renderAt("/menu-links?tab=horarios");
    expect(horariosHtml).toContain("Calendario del Menú Público");
    expect(horariosHtml).toContain("Menús guardados");
    expect(horariosHtml).toContain("Menú Ejecutivo");
    expect(horariosHtml).not.toContain("Plan Superior Requerido");

    const aparienciaHtml = renderAt("/menu-links?tab=apariencia");
    expect(aparienciaHtml).toContain("Datos del Menú Público");
    expect(aparienciaHtml).toContain("Información para tus clientes");

    const enlaceHtml = renderAt("/menu-links?tab=enlace");
    expect(enlaceHtml).toContain("Código QR y Enlace Público");
    expect(enlaceHtml).toContain("Códigos QR por mesa");
    expect(enlaceHtml).toContain("6 mesas");
    expect(enlaceHtml).toContain("Links de empresa");

    const pedidosHtml = renderAt("/menu-links?tab=pedidos");
    expect(pedidosHtml).toContain("Pedidos online y entrega a domicilio");
    expect(pedidosHtml).toContain("Ir a Pedidos entrantes");
  });
});
