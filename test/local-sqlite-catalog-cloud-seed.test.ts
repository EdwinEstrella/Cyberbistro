import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CatalogRepository } from "../electron/persistence/catalogRepository";
import {
  CATALOG_SYNC_CLOUD_PLATOS_CHANNEL,
  registerCatalogRepositoryIpc,
  type CatalogRepositoryIpcMain,
} from "../electron/persistence/ipc";
import { TenantStore } from "../electron/persistence/tenantStore";

/**
 * On a fresh device the Menú screen can show dishes read from the cloud before the first pull
 * has filled SQLite. Local writes that reference those dishes (linking a modifier group) then
 * failed with "FOREIGN KEY constraint failed". The cloud rows the renderer already read are now
 * seeded into SQLite, the same way customers are.
 */
describe("seeding cloud dishes into the local catalog", () => {
  const tempDirs: string[] = [];
  const stores: TenantStore[] = [];
  const tenantId = "tenant-cloud-seed";

  afterEach(() => {
    while (stores.length > 0) stores.pop()?.close();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
      } catch {
        // Windows can retain SQLite handles briefly.
      }
    }
  });

  function openStore(): { store: TenantStore; catalog: CatalogRepository } {
    const dir = mkdtempSync(join(tmpdir(), "cb-cloud-seed-"));
    tempDirs.push(dir);
    const store = TenantStore.open({ dataRoot: dir, tenantId });
    stores.push(store);
    return { store, catalog: new CatalogRepository({ store, branchId: "branch-1" }) };
  }

  const cloudDish = {
    id: 77,
    tenant_id: tenantId,
    sucursal_id: "branch-1",
    nombre: "Burger Cyberbistro",
    precio: 550,
    categoria: "Platos Fuertes",
    disponible: true,
    va_a_cocina: true,
    is_extra: false,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-01T10:00:00.000Z",
  };

  function createGroupAndLink(catalog: CatalogRepository) {
    catalog.execute({
      type: "catalog.modifier-group.upsert",
      id: "grp-1",
      nombre: "Elige tu carne",
      obligatorio: true,
      min_select: 1,
      max_select: 1,
      sort_order: 0,
      activo: true,
    });
    return () =>
      catalog.execute({
        type: "catalog.plato-modifier-group.upsert",
        id: "link-1",
        plato_id: 77,
        group_id: "grp-1",
        sort_order: 0,
      });
  }

  it("reproduces the failure: linking a group to a dish that only exists in the cloud", () => {
    const { catalog } = openStore();
    const link = createGroupAndLink(catalog);
    expect(link).toThrow(/FOREIGN KEY constraint failed/);
  });

  it("links the group once the cloud dish was seeded into SQLite", () => {
    const { store, catalog } = openStore();
    const link = createGroupAndLink(catalog);

    store.syncCloudPlatos([cloudDish]);
    link();

    const listed = store.listCatalog();
    expect(listed.platos.map((p) => String(p.id))).toContain("77");
    expect(listed.platoModifierGroups).toEqual([
      expect.objectContaining({ id: "link-1", plato_id: "77", group_id: "grp-1" }),
    ]);
  });

  it("never overwrites a dish edited locally and not yet pushed", () => {
    const { store, catalog } = openStore();
    catalog.execute({ type: "catalog.branch.upsert", id: "branch-1", name: "Principal" });
    catalog.execute({
      type: "catalog.product.upsert",
      id: "77",
      sucursalId: "branch-1",
      nombre: "Burger editada localmente",
      precio: 600,
      categoria: "Platos Fuertes",
      disponible: true,
      va_a_cocina: true,
    });

    store.syncCloudPlatos([cloudDish]);

    const dish = store.listCatalog().platos.find((p) => String(p.id) === "77");
    expect(dish).toMatchObject({ nombre: "Burger editada localmente", precio: 600 });
  });

  it("exposes the seeding over IPC to trusted senders only", async () => {
    const handlers = new Map<string, (event: { senderId: number }, payload?: unknown) => unknown>();
    const ipcMain: CatalogRepositoryIpcMain = {
      handle: (channel, handler) => handlers.set(channel, handler),
      removeHandler: (channel) => handlers.delete(channel),
    };
    const seeded: unknown[][] = [];
    registerCatalogRepositoryIpc({
      ipcMain,
      isTrustedSender: (e) => e.senderId === 1,
      getRepository: () => ({ execute: () => ({ commitId: "c", localStatus: "committed", syncStatus: "pending" }) }),
      syncCloudPlatos: (platos) => seeded.push(platos),
    });

    const handler = handlers.get(CATALOG_SYNC_CLOUD_PLATOS_CHANNEL)!;
    await expect(handler({ senderId: 1 }, [cloudDish])).resolves.toEqual({ ok: true });
    await expect(handler({ senderId: 1 }, "not-an-array")).resolves.toEqual({ ok: true });
    await expect(handler({ senderId: 2 }, [cloudDish])).rejects.toThrow("Untrusted IPC sender");

    expect(seeded).toEqual([[cloudDish]]);
  });
});
