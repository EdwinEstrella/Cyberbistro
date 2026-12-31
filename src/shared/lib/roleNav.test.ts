import { describe, expect, it } from "vitest";
import {
  canDeleteInvoices,
  canEditInvoiceHeader,
  canSell,
  canViewBillingSummaries,
  hasSalesAccess,
  isAppRouteAllowed,
} from "./roleNav";

describe("sales access granted to an accounting user", () => {
  it("hasSalesAccess is true for sales roles and for a granted contador only", () => {
    for (const rol of ["cajera", "ventas", "vendedor", "vender", "cajero"]) {
      expect(hasSalesAccess(rol)).toBe(true);
    }
    expect(hasSalesAccess("contabilidad", true)).toBe(true);
    expect(hasSalesAccess("contabilidad", false)).toBe(false);
    expect(hasSalesAccess("contabilidad")).toBe(false);
  });

  it("the grant does nothing for roles other than contabilidad", () => {
    for (const rol of ["mesero", "cocina", "unknown", null]) {
      expect(hasSalesAccess(rol, true)).toBe(false);
      for (const path of ["/dashboard", "/tables", "/cierre", "/billing"]) {
        expect(isAppRouteAllowed(rol, path, true)).toBe(isAppRouteAllowed(rol, path));
      }
      expect(canEditInvoiceHeader(rol, true)).toBe(false);
    }
  });

  it("a granted contador gets the sales screens and keeps the accounting ones", () => {
    for (const path of ["/dashboard", "/tables", "/cierre"]) {
      expect(isAppRouteAllowed("contabilidad", path, true)).toBe(true);
    }
    for (const path of ["/billing", "/inventario", "/compras", "/cuentas-pagar", "/cuentas-cobrar", "/historial"]) {
      expect(isAppRouteAllowed("contabilidad", path, true)).toBe(true);
    }
    expect(isAppRouteAllowed("contabilidad", "/ajustes", true)).toBe(false);
    expect(isAppRouteAllowed("contabilidad", "/soporte", true)).toBe(false);
    expect(isAppRouteAllowed("contabilidad", "/cocina", true)).toBe(false);
  });

  it("a contador without the grant cannot open the sales screens", () => {
    for (const path of ["/dashboard", "/tables", "/cierre"]) {
      expect(isAppRouteAllowed("contabilidad", path)).toBe(false);
      expect(isAppRouteAllowed("contabilidad", path, false)).toBe(false);
    }
  });

  it("a granted contador can edit invoice headers but still cannot delete invoices", () => {
    expect(canEditInvoiceHeader("contabilidad", true)).toBe(true);
    expect(canEditInvoiceHeader("contabilidad", false)).toBe(false);
    expect(canDeleteInvoices("contabilidad")).toBe(false);
    expect(canViewBillingSummaries("contabilidad")).toBe(true);
  });
});

describe("invoice permissions by role", () => {
  it("the owner and sales work the register, nobody else", () => {
    for (const rol of ["admin", "cajera", "ventas"]) expect(canSell(rol)).toBe(true);
    expect(canSell("contabilidad", true)).toBe(true);
    for (const rol of ["contabilidad", "mesero", "cocina", null]) expect(canSell(rol)).toBe(false);
  });

  it("only admin can delete invoices", () => {
    expect(canDeleteInvoices("admin")).toBe(true);
    for (const rol of ["cajera", "ventas", "vendedor", "cajero", "contabilidad", "mesero", "cocina", null]) {
      expect(canDeleteInvoices(rol)).toBe(false);
    }
  });

  it("admin and sales roles can edit the invoice header", () => {
    for (const rol of ["admin", "cajera", "ventas", "vendedor", "vender", "cajero"]) {
      expect(canEditInvoiceHeader(rol)).toBe(true);
    }
  });

  it("sales roles see only invoices, not cycles/finance summaries", () => {
    for (const rol of ["cajera", "ventas", "vendedor", "cajero"]) {
      expect(canViewBillingSummaries(rol)).toBe(false);
    }
    for (const rol of ["admin", "contabilidad"]) {
      expect(canViewBillingSummaries(rol)).toBe(true);
    }
  });

  it("gates Formato 607 export visibility: false for cajera, true for admin and contabilidad", () => {
    expect(canViewBillingSummaries("cajera")).toBe(false);
    expect(canViewBillingSummaries("admin")).toBe(true);
    expect(canViewBillingSummaries("contabilidad")).toBe(true);
  });

  it("other roles cannot edit the invoice header", () => {
    for (const rol of ["contabilidad", "mesero", "cocina", "unknown", null]) {
      expect(canEditInvoiceHeader(rol)).toBe(false);
    }
  });
});

describe("app route permissions by role", () => {
  it("lets sales open every screen their menu shows", () => {
    for (const path of ["/pedidos", "/clientes", "/cuentas-cobrar", "/cuentas-pagar"]) {
      expect(isAppRouteAllowed("cajera", path)).toBe(true);
      expect(isAppRouteAllowed("mesero", path)).toBe(false);
      expect(isAppRouteAllowed("cocina", path)).toBe(false);
    }
  });

  it("allows contabilidad and cajera to access /historial and legacy /fiscal", () => {
    expect(isAppRouteAllowed("cajera", "/historial")).toBe(true);
    expect(isAppRouteAllowed("cajera", "/fiscal")).toBe(true);
    expect(isAppRouteAllowed("contabilidad", "/historial")).toBe(true);
    expect(isAppRouteAllowed("contabilidad", "/fiscal")).toBe(true);
  });

  it("strictly forbids non-admins from accessing /ajustes", () => {
    for (const rol of ["cajera", "contabilidad", "mesero", "cocina", null]) {
      expect(isAppRouteAllowed(rol, "/ajustes")).toBe(false);
    }
    expect(isAppRouteAllowed("admin", "/ajustes")).toBe(true);
  });

  it("restricts mesero and cocina from accessing /historial", () => {
    expect(isAppRouteAllowed("mesero", "/historial")).toBe(false);
    expect(isAppRouteAllowed("cocina", "/historial")).toBe(false);
  });
});
