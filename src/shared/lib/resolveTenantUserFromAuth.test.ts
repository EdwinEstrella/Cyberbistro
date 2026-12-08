import { describe, expect, it, vi, beforeEach } from "vitest";
import { resolveTenantAccessForSession, resolveTenantUserForSession } from "./resolveTenantUserFromAuth";
import { SUPER_ADMIN_ROLE, SUPER_ADMIN_TENANT_ID } from "./superAdmin";

const mocks = vi.hoisted(() => {
  const maybeSingle = vi.fn();
  const chain: any = {};
  const eq = vi.fn(() => chain);
  const ilike = vi.fn(() => chain);
  const is = vi.fn(() => chain);
  Object.assign(chain, { eq, ilike, is, maybeSingle });
  const select = vi.fn(() => chain);
  const from = vi.fn(() => ({ select }));
  const rpc = vi.fn();
  const state = { tenantCache: null as any, isSuperAdmin: false as boolean };
  return { maybeSingle, eq, ilike, is, select, from, rpc, state };
});

vi.mock("./superAdmin", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./superAdmin")>();
  return {
    ...actual,
    fetchIsSuperAdmin: vi.fn(async () => mocks.state.isSuperAdmin ?? false),
  };
});

vi.mock("./supabase", () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
  },
}));

vi.mock("./tenantSessionCache", () => ({
  readTenantSessionCache: () => mocks.state.tenantCache,
}));

describe("resolveTenantUserForSession", () => {
  beforeEach(() => {
    mocks.maybeSingle.mockReset();
    mocks.eq.mockClear();
    mocks.ilike.mockClear();
    mocks.is.mockClear();
    mocks.from.mockClear();
    mocks.select.mockClear();
    mocks.rpc.mockReset();
    mocks.state.tenantCache = null;
    mocks.state.isSuperAdmin = false;
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.rpc.mockResolvedValue({ data: null, error: null });
  });

  it("resuelve por auth_user_id primero", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({
      data: { tenant_id: "t1", email: "u@x.com", rol: "admin", nombre: "U" },
      error: null,
    });
    mocks.maybeSingle.mockResolvedValueOnce({ data: { activa: true }, error: null });
    const row = await resolveTenantUserForSession({ id: "auth-1", email: "u@x.com" } as any);
    expect(row?.tenant_id).toBe("t1");
    expect(mocks.from).toHaveBeenCalledWith("tenant_users");
  });

  it("cae a búsqueda por email si auth_user_id no encuentra", async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({
        data: { tenant_id: "t2", email: "u2@x.com", rol: "mesero", nombre: "U2" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { activa: true }, error: null });
    const row = await resolveTenantUserForSession({ id: "auth-2", email: "u2@x.com" } as any);
    expect(row?.tenant_id).toBe("t2");
    expect(mocks.ilike).toHaveBeenCalled();
    expect(mocks.is).toHaveBeenCalledWith("auth_user_id", null);
  });

  it("retorna null si no hay auth ni email", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const row = await resolveTenantUserForSession({ id: "auth-3", email: null } as any);
    expect(row).toBeNull();
  });

  it("filtra usuarios inactivos en las consultas directas", async () => {
    mocks.maybeSingle.mockResolvedValueOnce({ data: null, error: null });

    await resolveTenantUserForSession({ id: "auth-inactive", email: null } as any);

    expect(mocks.eq).toHaveBeenCalledWith("auth_user_id", "auth-inactive");
    expect(mocks.eq).toHaveBeenCalledWith("activo", true);
  });

  it("cae a rpc si RLS no permite resolver por consultas directas", async () => {
    mocks.maybeSingle
      .mockResolvedValueOnce({ data: null, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    mocks.rpc.mockResolvedValueOnce({
      data: [{ tenant_id: "t3", email: "u3@x.com", rol: "cajera", nombre: "U3" }],
      error: null,
    });
    mocks.maybeSingle.mockResolvedValueOnce({ data: { activa: true }, error: null });

    const row = await resolveTenantUserForSession({ id: "auth-4", email: "u3@x.com" } as any);
    expect(row?.tenant_id).toBe("t3");
    expect(mocks.rpc).toHaveBeenCalledWith("cloudix_resolve_tenant_memberships");
  });

  it("rejects an active membership when its restaurant is blocked", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
    mocks.maybeSingle
      .mockResolvedValueOnce({
        data: { tenant_id: "blocked-tenant", email: "u@x.com", rol: "admin", nombre: "U" },
        error: null,
      })
      .mockResolvedValueOnce({ data: { activa: false }, error: null });

    await expect(resolveTenantAccessForSession({ id: "auth-blocked", email: "u@x.com" } as any))
      .resolves.toEqual({ status: "blocked", tenantId: "blocked-tenant" });
  });

  it("conserva la autorización local validada si falla el DNS al consultar el estado del negocio", async () => {
    mocks.state.tenantCache = {
      authUserId: "auth-offline",
      tenant_id: "tenant-offline",
      email: "offline@x.com",
      rol: "admin",
      nombre: "Offline",
      plan: "profesional",
    };
    mocks.maybeSingle
      .mockResolvedValueOnce({
        data: {
          tenant_id: "tenant-offline",
          email: "offline@x.com",
          rol: "admin",
          nombre: "Offline",
          tenants: { plan: "profesional" },
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: null, error: new TypeError("Failed to fetch") });
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });

    await expect(
      resolveTenantAccessForSession({ id: "auth-offline", email: "offline@x.com" } as any),
    ).resolves.toEqual({
      status: "active",
      row: {
        tenant_id: "tenant-offline",
        email: "offline@x.com",
        rol: "admin",
        nombre: "Offline",
        plan: "profesional",
        sales_access_granted: false,
      },
    });
  });

  it("no convierte una caída total de la nube en una cuenta sin negocio", async () => {
    mocks.state.tenantCache = {
      authUserId: "auth-dns",
      tenant_id: "tenant-dns",
      email: "dns@x.com",
      rol: "cajera",
      nombre: "Caja",
      plan: "basico",
    };
    const dnsError = new TypeError("Failed to fetch");
    mocks.maybeSingle.mockResolvedValue({ data: null, error: dnsError });
    mocks.rpc.mockResolvedValue({ data: null, error: dnsError });

    await expect(
      resolveTenantAccessForSession({ id: "auth-dns", email: "dns@x.com" } as any),
    ).resolves.toEqual({
      status: "active",
      row: {
        tenant_id: "tenant-dns",
        email: "dns@x.com",
        rol: "cajera",
        nombre: "Caja",
        plan: "basico",
        sales_access_granted: false,
      },
    });
  });

  it("carries the sales grant from the membership RPC", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ tenant_id: "t5", email: "k@x.com", rol: "contabilidad", nombre: "K", plan: "basico", sales_access_granted: true }],
      error: null,
    });

    const result = await resolveTenantAccessForSession({ id: "auth-k", email: "k@x.com" } as any);

    expect(result).toMatchObject({ status: "active", row: { rol: "contabilidad", sales_access_granted: true } });
  });

  it("defaults the sales grant to false when the membership RPC does not return it", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: [{ tenant_id: "t6", email: "k2@x.com", rol: "contabilidad", nombre: "K2", plan: "basico" }],
      error: null,
    });

    const result = await resolveTenantAccessForSession({ id: "auth-k2", email: "k2@x.com" } as any);

    expect(result).toMatchObject({ status: "active", row: { sales_access_granted: false } });
  });

  it("keeps a cached sales grant through a cloud outage", async () => {
    mocks.state.tenantCache = {
      authUserId: "auth-k3",
      tenant_id: "tenant-k3",
      email: "k3@x.com",
      rol: "contabilidad",
      nombre: "K3",
      plan: "basico",
      sales_access_granted: true,
    };
    const dnsError = new TypeError("Failed to fetch");
    mocks.maybeSingle.mockResolvedValue({ data: null, error: dnsError });
    mocks.rpc.mockResolvedValue({ data: null, error: dnsError });

    const result = await resolveTenantAccessForSession({ id: "auth-k3", email: "k3@x.com" } as any);

    expect(result).toMatchObject({ status: "active", row: { sales_access_granted: true } });
  });

  it("retries the direct select without the grant column only when the column is missing", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
    mocks.maybeSingle
      .mockResolvedValueOnce({
        data: null,
        error: { code: "42703", message: "column tenant_users.sales_access_granted does not exist" },
      })
      .mockResolvedValueOnce({
        data: { tenant_id: "t7", email: "u7@x.com", rol: "admin", nombre: "U7", tenants: { plan: "basico" } },
        error: null,
      })
      .mockResolvedValueOnce({ data: { activa: true }, error: null });

    const result = await resolveTenantAccessForSession({ id: "auth-7", email: "u7@x.com" } as any);

    expect(result).toMatchObject({ status: "active", row: { tenant_id: "t7", sales_access_granted: false } });
    expect(mocks.select).toHaveBeenCalledWith("tenant_id, email, rol, nombre, tenants(plan), sales_access_granted");
    expect(mocks.select).toHaveBeenCalledWith("tenant_id, email, rol, nombre, tenants(plan)");
  });

  it("does not retry the select on errors unrelated to the grant column", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [], error: null });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: { code: "42501", message: "permission denied" } });

    await resolveTenantAccessForSession({ id: "auth-8", email: null } as any);

    expect(mocks.select).not.toHaveBeenCalledWith("tenant_id, email, rol, nombre, tenants(plan)");
  });

  it("otorga acceso super admin si fetchIsSuperAdmin retorna true, sin importar el email", async () => {
    mocks.state.isSuperAdmin = true;

    const result = await resolveTenantAccessForSession({
      id: "auth-sa-1",
      email: "security-auditor@empresa.com",
      user_metadata: { name: "Audit Lead" },
    } as any);

    expect(result).toEqual({
      status: "active",
      row: {
        tenant_id: SUPER_ADMIN_TENANT_ID,
        email: "security-auditor@empresa.com",
        rol: SUPER_ADMIN_ROLE,
        nombre: "Audit Lead",
        plan: "profesional",
      },
    });
  });

  it("no otorga super admin por email si fetchIsSuperAdmin retorna false", async () => {
    mocks.state.isSuperAdmin = false;
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await resolveTenantAccessForSession({
      id: "auth-impostor",
      email: "admin@gmail.com",
    } as any);

    expect(result.status).not.toBe("active");
    expect((result as any).row?.tenant_id).not.toBe(SUPER_ADMIN_TENANT_ID);
  });
});
