import { describe, expect, it } from "vitest";
import { getRoleGuardDecision } from "./roleGuardDecision";

describe("getRoleGuardDecision", () => {
  it("bloquea mientras carga", () => {
    expect(
      getRoleGuardDecision({
        loading: true,
        isAuthenticated: false,
        userExists: false,
        tenantId: null,
        rol: null,
        pathname: "/dashboard",
      })
    ).toEqual({ type: "loading" });
  });

  it("redirige a login cuando no hay sesión", () => {
    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: false,
        userExists: false,
        tenantId: null,
        rol: null,
        pathname: "/dashboard",
      })
    ).toEqual({ type: "redirect_login" });
  });

  it("ventas no puede abrir entregas", () => {
    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: "tenant-1",
        rol: "ventas",
        pathname: "/entregas",
      })
    ).toEqual({ type: "redirect_role", to: "/dashboard" });
  });

  it("muestra bloqueo de vínculo tenant cuando hay usuario sin tenant", () => {
    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: null,
        rol: "cajera",
        pathname: "/dashboard",
      })
    ).toEqual({ type: "tenant_access_denied", reason: "unlinked" });
  });

  it("redirige por rol cuando la ruta no está permitida", () => {
    const decision = getRoleGuardDecision({
      loading: false,
      isAuthenticated: true,
      userExists: true,
      tenantId: "tenant-1",
      rol: "cajera",
      pathname: "/soporte",
    });
    expect(decision.type).toBe("redirect_role");
  });

  it("camarera no puede abrir cierre y vuelve a camarera", () => {
    const decision = getRoleGuardDecision({
      loading: false,
      isAuthenticated: true,
      userExists: true,
      tenantId: "tenant-1",
      rol: "mesero",
      pathname: "/cierre",
    });
    expect(decision).toEqual({ type: "redirect_role", to: "/camarera" });
  });

  it("mesero solo puede abrir el módulo de camarera", () => {
    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: "tenant-1",
        rol: "mesero",
        pathname: "/camarera",
      })
    ).toEqual({ type: "allow" });

    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: "tenant-1",
        rol: "mesero",
        pathname: "/dashboard",
      })
    ).toEqual({ type: "redirect_role", to: "/camarera" });

    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: "tenant-1",
        rol: "mesero",
        pathname: "/entregas",
      })
    ).toEqual({ type: "allow" });
  });

  it("ventas y cajera pueden abrir cierre", () => {
    for (const rol of ["ventas", "cajera"] as const) {
      expect(
        getRoleGuardDecision({
          loading: false,
          isAuthenticated: true,
          userExists: true,
          tenantId: "tenant-1",
          rol,
          pathname: "/cierre",
        })
      ).toEqual({ type: "allow" });
    }
  });

  it("ventas y cajera pueden abrir analíticas", () => {
    for (const rol of ["ventas", "cajera"] as const) {
      expect(
        getRoleGuardDecision({
          loading: false,
          isAuthenticated: true,
          userExists: true,
          tenantId: "tenant-1",
          rol,
          pathname: "/billing",
        })
      ).toEqual({ type: "allow" });
    }
  });

  it("contabilidad with sales access can open the register; without it, is redirected to billing", () => {
    const base = {
      loading: false,
      isAuthenticated: true,
      userExists: true,
      tenantId: "tenant-1",
      rol: "contabilidad",
      pathname: "/dashboard",
    };
    expect(getRoleGuardDecision({ ...base, salesAccessGranted: true })).toEqual({ type: "allow" });
    expect(getRoleGuardDecision(base)).toEqual({ type: "redirect_role", to: "/billing" });
  });

  it("cajera puede abrir nómina", () => {
    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: "tenant-1",
        rol: "cajera",
        pathname: "/nomina",
      })
    ).toEqual({ type: "allow" });
  });

  it("ventas no puede abrir entregas", () => {
    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: "tenant-1",
        rol: "ventas",
        pathname: "/entregas",
      })
    ).toEqual({ type: "redirect_role", to: "/dashboard" });
  });

  it("muestra bloqueo específico cuando el tenant está bloqueado", () => {
    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: null,
        rol: null,
        pathname: "/dashboard",
        tenantAccessDeniedReason: "blocked",
      })
    ).toEqual({ type: "tenant_access_denied", reason: "blocked" });
  });

  it("contabilidad puede abrir los módulos financieros y de inventario", () => {
    expect(
      getRoleGuardDecision({ loading: false, isAuthenticated: true, userExists: true, tenantId: "tenant-1", rol: "contabilidad", pathname: "/compras" })
    ).toEqual({ type: "allow" });
    expect(
      getRoleGuardDecision({ loading: false, isAuthenticated: true, userExists: true, tenantId: "tenant-1", rol: "contabilidad", pathname: "/inventario" })
    ).toEqual({ type: "allow" });
    expect(
      getRoleGuardDecision({ loading: false, isAuthenticated: true, userExists: true, tenantId: "tenant-1", rol: "contabilidad", pathname: "/nomina" })
    ).toEqual({ type: "allow" });
    expect(
      getRoleGuardDecision({ loading: false, isAuthenticated: true, userExists: true, tenantId: "tenant-1", rol: "contabilidad", pathname: "/dashboard" })
    ).toEqual({ type: "redirect_role", to: "/billing" });
  });

  it("mantiene la pantalla de carga mientras el acceso tenant se valida", () => {
    expect(
      getRoleGuardDecision({
        loading: false,
        isAuthenticated: true,
        userExists: true,
        tenantId: "cached-tenant",
        rol: "admin",
        pathname: "/dashboard",
        tenantAccessValidated: false,
      })
    ).toEqual({ type: "loading" });
  });

});
