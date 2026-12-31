/**
 * Permisos de navegación por rol en tenant_users.
 * Registro público (con PIN SaaS) → siempre admin.
 * Login: cada rol ve solo lo necesario.
 */

import { SUPER_ADMIN_ROLE, SUPER_ADMIN_ROUTE } from "./superAdmin";

export type TenantRol = "admin" | "cocina" | "cajera" | "mesero" | "contabilidad" | typeof SUPER_ADMIN_ROLE;

const VENTA_PATHS = ["/dashboard", "/tables"] as const;

/** Cierre de día / caja — admin ve todo; cajera y ventas también. */
export const CIERRE_PATH = "/cierre";
export const GASTOS_PATH = "/gastos";
export const NOMINA_PATH = "/nomina";
/** Analíticas / facturas emitidas. */
export const BILLING_PATH = "/billing";
export const HISTORIAL_PATH = "/historial";

/**
 * Canonicaliza roles legacy para evitar duplicados operativos:
 * - "vender", "vendedor", "ventas" => "cajera"  (acceso a ventas + cierre)
 * - "cajero"                       => "cajera"
 * - "mesero", "mesera"             => "mesero"  (camarera + sus entregas)
 * - "cocinero"                     => "cocina"
 */
export function normalizeTenantRol(rol: string | null): TenantRol | null {
  if (!rol) return null;
  if (
    rol === "admin" ||
    rol === "cocina" ||
    rol === "cajera" ||
    rol === "mesero" ||
    rol === "contabilidad" ||
    rol === SUPER_ADMIN_ROLE
  ) return rol;
  if (rol === "vender" || rol === "vendedor" || rol === "ventas" || rol === "cajero") {
    return "cajera";
  }
  if (rol === "mesera") return "mesero";
  if (rol === "cocinero") return "cocina";
  return null;
}

/** Primera pantalla tras iniciar sesión. */
export function defaultRouteForRol(rol: string | null): string {
  const normalized = normalizeTenantRol(rol);
  if (normalized === SUPER_ADMIN_ROLE) return SUPER_ADMIN_ROUTE;
  if (normalized === "cocina") return "/cocina";
  if (normalized === "mesero") return "/camarera";
  if (normalized === "contabilidad") return "/billing";
  return "/dashboard";
}

/** ¿Puede abrir la vista Cocina (ruta o badge)? */
export function canAccessCocinaRoute(rol: string | null): boolean {
  const normalized = normalizeTenantRol(rol);
  return normalized === "admin" || normalized === "cocina";
}

const SALES_PATHS: readonly string[] = [
  ...VENTA_PATHS,
  CIERRE_PATH,
  GASTOS_PATH,
  NOMINA_PATH,
  BILLING_PATH,
  "/pedidos",
  "/clientes",
  "/cuentas-cobrar",
  "/cuentas-pagar",
  HISTORIAL_PATH,
  "/fiscal",
];

const ACCOUNTING_PATHS: readonly string[] = [
  BILLING_PATH,
  "/inventario",
  GASTOS_PATH,
  NOMINA_PATH,
  "/compras",
  "/cuentas-pagar",
  "/cuentas-cobrar",
  "/fiscal",
  HISTORIAL_PATH,
];

/**
 * Sales permissions: the sales role itself, or an accounting user the platform
 * super admin granted sales access to (tenant_users.sales_access_granted).
 * The grant only applies to contabilidad; the server enforces the same rule.
 */
export function hasSalesAccess(rol: string | null, salesAccessGranted = false): boolean {
  const normalized = normalizeTenantRol(rol);
  if (normalized === "cajera") return true;
  return normalized === "contabilidad" && salesAccessGranted;
}

/** Rutas bajo AppLayout permitidas para el rol (pathname exacto, hash router). */
export function isAppRouteAllowed(rol: string | null, pathname: string, salesAccessGranted = false): boolean {
  const normalized = normalizeTenantRol(rol);
  if (normalized === SUPER_ADMIN_ROLE) return pathname === SUPER_ADMIN_ROUTE;
  if (normalized === "admin") return true;
  if (pathname === "/ajustes" || pathname === "/soporte") return false;
  if (normalized === "cocina") return pathname === "/cocina";
  if (normalized === "cajera") return SALES_PATHS.includes(pathname);
  if (normalized === "mesero") {
    return pathname === "/camarera" || pathname === "/entregas";
  }
  if (normalized === "contabilidad") {
    if (ACCOUNTING_PATHS.includes(pathname)) return true;
    return hasSalesAccess(normalized, salesAccessGranted) && SALES_PATHS.includes(pathname);
  }
  return pathname === "/dashboard";
}

/** Only the owner (admin) may delete issued invoices. */
export function canDeleteInvoices(rol: string | null): boolean {
  return normalizeTenantRol(rol) === "admin";
}

/** Who works the register: sales, and the owner, who often sells with their own user. */
export function canSell(rol: string | null, salesAccessGranted = false): boolean {
  return normalizeTenantRol(rol) === "admin" || hasSalesAccess(rol, salesAccessGranted);
}

/** Admin and sales may correct an invoice header (NCF, client, notes). */
export function canEditInvoiceHeader(rol: string | null, salesAccessGranted = false): boolean {
  return canSell(rol, salesAccessGranted);
}

/**
 * Sales (cajera) sees only the invoice list in Analíticas: no cycles, finance
 * tab, KPI cards or revenue summaries.
 */
export function canViewBillingSummaries(rol: string | null): boolean {
  return normalizeTenantRol(rol) !== "cajera";
}

export function showAjustesInSidebar(rol: string | null): boolean {
  return normalizeTenantRol(rol) === "admin";
}

export function showSoporteInSidebar(rol: string | null): boolean {
  return normalizeTenantRol(rol) === "admin";
}
