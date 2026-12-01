import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CatalogRepository } from "../electron/persistence/catalogRepository";
import {
  applyCloudConsumoRows,
  applyCloudDeletes,
  applyCloudInventoryProductRows,
  applyCloudModifierGroupRows,
  applyCloudModifierOptionRecipeRows,
  applyCloudModifierOptionRows,
  applyCloudPlatoModifierGroupRows,
  applyCloudPlatoRows,
} from "../electron/persistence/cloudApply";
import {
  CATALOG_REPOSITORY_EXECUTE_CHANNEL,
  registerCatalogRepositoryIpc,
  type CatalogRepositoryIpcMain,
} from "../electron/persistence/ipc";
import { PayrollSyncClient } from "../electron/persistence/payrollSyncClient";
import { SQLitePayrollSyncStore } from "../electron/persistence/payrollSyncStore";
import { initializeTenantSchema } from "../electron/persistence/schema";
import { TenantStore } from "../electron/persistence/tenantStore";
import { initializeTenantSchema as initializeReleasedSchema } from "./fixtures/schema-v12.1.29";
import { assertSchemaIntegrity } from "./helpers/schemaIntegrity";

function getTableColumns(db: DatabaseSync, tableName: string): string[] {
  return (db.prepare(`PRAGMA table_info(${tableName});`).all() as Array<{ name: string }>).map((c) => c.name);
}

function getIndexNames(db: DatabaseSync, tableName: string): string[] {
  return (
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?").all(tableName) as Array<{
      name: string;
    }>
  ).map((i) => i.name);
}

describe("SQLite modifier tables, sync, commands, and consumos.opciones", () => {
  const tempDirs: string[] = [];
  const stores: TenantStore[] = [];
  const tenantId = "tenant-modifiers";

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close();
    }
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
    const dir = mkdtempSync(join(tmpdir(), "cb-modifiers-"));
    tempDirs.push(dir);
    const store = TenantStore.open({ dataRoot: dir, tenantId });
    stores.push(store);
    const catalog = new CatalogRepository({ store, branchId: "branch-1" });
    return { store, catalog };
  }

  function seedDishAndIngredient(catalog: CatalogRepository, store: TenantStore): void {
    catalog.execute({
      type: "catalog.branch.upsert",
      id: "branch-1",
      name: "Principal",
    });
    catalog.execute({
      type: "catalog.product.upsert",
      id: "42",
      sucursalId: "branch-1",
      nombre: "Hamburguesa",
      precio: 350,
      categoria: "Comidas",
      disponible: true,
      va_a_cocina: true,
    });
    catalog.execute({
      type: "catalog.inventory-product.upsert",
      id: "insumo-1",
      name: "Tocineta",
      unit: "oz",
    });
    // Drain seed outbox rows so tests observe only modifier operations.
    const syncStore = new SQLitePayrollSyncStore(store.getDatabase(), tenantId);
    for (const op of syncStore.claim(Date.now())) {
      syncStore.settle(op.id, "synced", {});
    }
  }

  it("creates modifier tables, indexes, and consumos.opciones on fresh and legacy DBs", () => {
    const fresh = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
    try {
      initializeTenantSchema(fresh, tenantId);
      assertSchemaIntegrity(fresh);

      expect(getTableColumns(fresh, "modifier_groups")).toEqual([
        "id", "tenant_id", "nombre", "obligatorio", "min_select", "max_select", "sort_order", "activo", "created_at", "updated_at",
      ]);
      expect(getTableColumns(fresh, "modifier_options")).toEqual([
        "id", "tenant_id", "group_id", "nombre", "precio_extra", "max_cantidad", "disponible", "sort_order", "created_at", "updated_at",
      ]);
      expect(getTableColumns(fresh, "plato_modifier_groups")).toEqual([
        "id", "tenant_id", "plato_id", "group_id", "sort_order", "created_at", "updated_at",
      ]);
      expect(getTableColumns(fresh, "modifier_option_recetas")).toEqual([
        "id", "tenant_id", "option_id", "insumo_id", "cantidad", "unidad", "created_at", "updated_at",
      ]);
      expect(getTableColumns(fresh, "consumos")).toContain("opciones");

      expect(getIndexNames(fresh, "modifier_groups")).toContain("idx_modifier_groups_tenant_id");
      expect(getIndexNames(fresh, "modifier_options")).toEqual(
        expect.arrayContaining(["idx_modifier_options_tenant_id", "idx_modifier_options_group_id"]),
      );
      expect(getIndexNames(fresh, "plato_modifier_groups")).toEqual(
        expect.arrayContaining(["idx_plato_modifier_groups_tenant_id", "idx_plato_modifier_groups_plato_id", "idx_plato_modifier_groups_group_id"]),
      );
      expect(getIndexNames(fresh, "modifier_option_recetas")).toEqual(
        expect.arrayContaining(["idx_modifier_option_recetas_tenant_id", "idx_modifier_option_recetas_option_id"]),
      );
    } finally {
      fresh.close();
    }

    const legacy = new DatabaseSync(":memory:", { enableForeignKeyConstraints: true });
    try {
      initializeReleasedSchema(legacy, tenantId);
      expect(getTableColumns(legacy, "modifier_groups")).toEqual([]);
      expect(getTableColumns(legacy, "consumos")).not.toContain("opciones");

      initializeTenantSchema(legacy, tenantId);
      assertSchemaIntegrity(legacy);

      expect(getTableColumns(legacy, "modifier_groups")).toContain("nombre");
      expect(getTableColumns(legacy, "modifier_options")).toContain("precio_extra");
      expect(getTableColumns(legacy, "plato_modifier_groups")).toContain("plato_id");
      expect(getTableColumns(legacy, "modifier_option_recetas")).toContain("insumo_id");
      expect(getTableColumns(legacy, "consumos")).toContain("opciones");
    } finally {
      legacy.close();
    }
  });

  it("pulls cloud rows for modifier tables and consumos.opciones, skips pending outbox rows, and reconciles deletes", () => {
    const { store } = openStore();
    const db = store.getDatabase();

    applyCloudPlatoRows(db, tenantId, [
      { id: 42, tenant_id: tenantId, sucursal_id: "branch-1", nombre: "Burger", precio: 350, categoria: "General", disponible: true, va_a_cocina: true },
    ]);
    applyCloudInventoryProductRows(db, tenantId, [
      { id: "insumo-1", tenant_id: tenantId, nombre: "Queso", unidad_base: "lonja" },
    ]);

    applyCloudModifierGroupRows(db, tenantId, [
      { id: "grp-1", tenant_id: tenantId, nombre: "Extras", obligatorio: false, min_select: 0, max_select: 3, sort_order: 1, activo: true },
    ]);
    applyCloudModifierOptionRows(db, tenantId, [
      { id: "opt-1", tenant_id: tenantId, group_id: "grp-1", nombre: "Queso Cheddar", precio_extra: 45, max_cantidad: 2, disponible: true, sort_order: 0 },
    ]);
    applyCloudPlatoModifierGroupRows(db, tenantId, [
      { id: "link-1", tenant_id: tenantId, plato_id: 42, group_id: "grp-1", sort_order: 0 },
    ]);
    applyCloudModifierOptionRecipeRows(db, tenantId, [
      { id: "rec-1", tenant_id: tenantId, option_id: "opt-1", insumo_id: "insumo-1", cantidad: 2, unidad: "lonja" },
    ]);

    const opciones = [{ group_id: "grp-1", group_name: "Extras", option_id: "opt-1", option_name: "Queso Cheddar", extra_price: 45, quantity: 1 }];
    applyCloudConsumoRows(db, tenantId, [
      { id: "cons-1", tenant_id: tenantId, sucursal_id: "branch-1", plato_id: 42, nombre: "Burger", cantidad: 1, precio_unitario: 395, subtotal: 395, estado: "pendiente", opciones },
    ]);

    expect(db.prepare("SELECT nombre, obligatorio, activo FROM modifier_groups WHERE id = 'grp-1'").get()).toEqual({
      nombre: "Extras",
      obligatorio: 0,
      activo: 1,
    });
    expect(db.prepare("SELECT precio_extra, max_cantidad, disponible FROM modifier_options WHERE id = 'opt-1'").get()).toEqual({
      precio_extra: 45,
      max_cantidad: 2,
      disponible: 1,
    });
    expect(db.prepare("SELECT plato_id, group_id FROM plato_modifier_groups WHERE id = 'link-1'").get()).toEqual({
      plato_id: "42",
      group_id: "grp-1",
    });
    expect(db.prepare("SELECT option_id, insumo_id, cantidad, unidad FROM modifier_option_recetas WHERE id = 'rec-1'").get()).toEqual({
      option_id: "opt-1",
      insumo_id: "insumo-1",
      cantidad: 2,
      unidad: "lonja",
    });
    const consumoRow = db.prepare("SELECT opciones FROM consumos WHERE id = 'cons-1'").get() as { opciones: string };
    expect(JSON.parse(consumoRow.opciones)).toEqual(opciones);

    // Update on re-pull + natural-key replacement for link and option recipe.
    applyCloudModifierGroupRows(db, tenantId, [
      { id: "grp-1", tenant_id: tenantId, nombre: "Extras Premium", obligatorio: true, min_select: 1, max_select: 2, sort_order: 2, activo: false },
    ]);
    expect(db.prepare("SELECT nombre, obligatorio, min_select, max_select, activo FROM modifier_groups WHERE id = 'grp-1'").get()).toEqual({
      nombre: "Extras Premium",
      obligatorio: 1,
      min_select: 1,
      max_select: 2,
      activo: 0,
    });

    // Pending outbox write protects local row from cloud overwrite.
    db.prepare(`
      INSERT INTO sync_outbox (id, tenant_id, branch_id, table_name, row_id, operation, payload_json, status)
      VALUES ('ob-1', ?, 'branch-1', 'modifier_options', 'opt-1', 'upsert', '{}', 'pending')
    `).run(tenantId);
    applyCloudModifierOptionRows(db, tenantId, [
      { id: "opt-1", tenant_id: tenantId, group_id: "grp-1", nombre: "Overwritten?", precio_extra: 999, max_cantidad: 1, disponible: false, sort_order: 5 },
    ]);
    expect((db.prepare("SELECT nombre FROM modifier_options WHERE id = 'opt-1'").get() as { nombre: string }).nombre).toBe("Queso Cheddar");
    db.prepare("DELETE FROM sync_outbox WHERE id = 'ob-1'").run();

    // Full pull delete reconciliation removes absent children before parents.
    const syncStore = new SQLitePayrollSyncStore(db, tenantId);
    syncStore.applyPull({
      cursor: "c1",
      changes: [
        { tableName: "modifier_groups", rowId: "grp-1", deleted: false, payload: { id: "grp-1", tenant_id: tenantId, nombre: "Extras Premium", obligatorio: true, min_select: 1, max_select: 2, sort_order: 2, activo: true } },
        { tableName: "modifier_options", rowId: "opt-1", deleted: false, payload: { id: "opt-1", tenant_id: tenantId, group_id: "grp-1", nombre: "Queso Cheddar", precio_extra: 45, max_cantidad: 2, disponible: true, sort_order: 0 } },
        { tableName: "plato_modifier_groups", rowId: "link-1", deleted: false, payload: { id: "link-1", tenant_id: tenantId, plato_id: 42, group_id: "grp-1", sort_order: 0 } },
        { tableName: "modifier_option_recetas", rowId: "rec-1", deleted: false, payload: { id: "rec-1", tenant_id: tenantId, option_id: "opt-1", insumo_id: "insumo-1", cantidad: 2, unidad: "lonja" } },
      ],
      snapshotTables: ["modifier_groups", "modifier_options", "plato_modifier_groups", "modifier_option_recetas"],
    });

    syncStore.applyPull({
      cursor: "c2",
      changes: [],
      snapshotTables: ["modifier_groups", "modifier_options", "plato_modifier_groups", "modifier_option_recetas"],
    });

    expect(db.prepare("SELECT count(*) n FROM modifier_option_recetas").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) n FROM plato_modifier_groups").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) n FROM modifier_options").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT count(*) n FROM modifier_groups").get()).toEqual({ n: 0 });
    expect(applyCloudDeletes(db, "modifier_groups", [], tenantId)).toBe(true);
  });

  it("executes local catalog commands atomically with sync_outbox, lists them via listCatalog, and pushes mapped payloads", async () => {
    const { store, catalog } = openStore();
    seedDishAndIngredient(catalog, store);
    const db = store.getDatabase();

    catalog.execute({
      type: "catalog.modifier-group.upsert",
      id: "grp-uuid-1",
      nombre: "Elige tu carne",
      obligatorio: true,
      min_select: 1,
      max_select: 1,
      sort_order: 0,
      activo: true,
    });
    catalog.execute({
      type: "catalog.modifier-option.upsert",
      id: "opt-uuid-1",
      group_id: "grp-uuid-1",
      nombre: "Doble Carne",
      precio_extra: 120,
      max_cantidad: 2,
      disponible: true,
      sort_order: 1,
    });
    catalog.execute({
      type: "catalog.plato-modifier-group.upsert",
      id: "link-uuid-1",
      plato_id: 42,
      group_id: "grp-uuid-1",
      sort_order: 0,
    });
    catalog.execute({
      type: "catalog.modifier-option-receta.upsert",
      id: "rec-uuid-1",
      option_id: "opt-uuid-1",
      insumo_id: "insumo-1",
      cantidad: 2.5,
      unidad: "oz",
    });

    const listed = store.listCatalog();
    expect(listed.modifierGroups).toHaveLength(1);
    expect(listed.modifierOptions).toHaveLength(1);
    expect(listed.platoModifierGroups).toHaveLength(1);
    expect(listed.modifierOptionRecipes).toHaveLength(1);

    // Failed FK insert rolls back atomically with no outbox row left behind.
    expect(() =>
      catalog.execute({
        type: "catalog.modifier-option.upsert",
        id: "opt-bad",
        group_id: "missing-group",
        nombre: "Bad",
        precio_extra: 0,
        max_cantidad: 1,
        disponible: true,
        sort_order: 0,
      }),
    ).toThrow();
    expect(db.prepare("SELECT 1 FROM sync_outbox WHERE row_id = 'opt-bad'").get()).toBeUndefined();

    const syncStore = new SQLitePayrollSyncStore(db, tenantId);
    const upserts: Array<{ table: string; payload: Record<string, unknown> }> = [];
    const deletes: Array<{ table: string; id: string }> = [];
    const fakeClient = new PayrollSyncClient({
      from: (table: string) => ({
        upsert: async (payload: Record<string, unknown>) => {
          upserts.push({ table, payload });
          return { error: null };
        },
        delete: () => ({
          eq: async (_col: string, id: string) => {
            deletes.push({ table, id });
            return { error: null };
          },
        }),
      }),
    } as any);

    const claims = syncStore.claim(Date.now());
    expect(claims.map((c) => c.tableName)).toEqual([
      "modifier_groups",
      "modifier_options",
      "plato_modifier_groups",
      "modifier_option_recetas",
    ]);

    for (const op of claims) {
      const res = await fakeClient.push(op);
      expect(res.permanent).toBeUndefined();
      syncStore.settle(op.id, "synced", {});
    }

    expect(upserts[0]).toEqual({
      table: "modifier_groups",
      payload: {
        id: "grp-uuid-1",
        tenant_id: tenantId,
        nombre: "Elige tu carne",
        obligatorio: true,
        min_select: 1,
        max_select: 1,
        sort_order: 0,
        activo: true,
      },
    });
    expect(upserts[1]).toEqual({
      table: "modifier_options",
      payload: {
        id: "opt-uuid-1",
        tenant_id: tenantId,
        group_id: "grp-uuid-1",
        nombre: "Doble Carne",
        precio_extra: 120,
        max_cantidad: 2,
        disponible: true,
        sort_order: 1,
      },
    });
    expect(upserts[2]).toEqual({
      table: "plato_modifier_groups",
      payload: {
        id: "link-uuid-1",
        tenant_id: tenantId,
        plato_id: 42,
        group_id: "grp-uuid-1",
        sort_order: 0,
      },
    });
    expect(typeof upserts[2].payload.plato_id).toBe("number");
    expect(upserts[3]).toEqual({
      table: "modifier_option_recetas",
      payload: {
        id: "rec-uuid-1",
        tenant_id: tenantId,
        option_id: "opt-uuid-1",
        insumo_id: "insumo-1",
        cantidad: 2.5,
        unidad: "oz",
      },
    });

    // Deletes write outbox rows and map to cloud deletes.
    catalog.execute({ type: "catalog.modifier-option-receta.delete", id: "rec-uuid-1" });
    catalog.execute({ type: "catalog.plato-modifier-group.delete", id: "link-uuid-1" });
    catalog.execute({ type: "catalog.modifier-option.delete", id: "opt-uuid-1" });
    catalog.execute({ type: "catalog.modifier-group.delete", id: "grp-uuid-1" });

    const delClaims = syncStore.claim(Date.now());
    expect(delClaims.map((c) => `${c.tableName}:${c.op}`)).toEqual([
      "modifier_option_recetas:delete",
      "plato_modifier_groups:delete",
      "modifier_options:delete",
      "modifier_groups:delete",
    ]);
    for (const op of delClaims) {
      await fakeClient.push(op);
      syncStore.settle(op.id, "synced", {});
    }
    expect(deletes).toEqual([
      { table: "modifier_option_recetas", id: "rec-uuid-1" },
      { table: "plato_modifier_groups", id: "link-uuid-1" },
      { table: "modifier_options", id: "opt-uuid-1" },
      { table: "modifier_groups", id: "grp-uuid-1" },
    ]);
  });

  it("validates modifier CatalogCommands in registerCatalogRepositoryIpc", async () => {
    const handlers = new Map<string, (event: { senderId: number }, payload?: unknown) => unknown>();
    const ipcMain: CatalogRepositoryIpcMain = {
      handle: (channel, handler) => handlers.set(channel, handler),
      removeHandler: (channel) => handlers.delete(channel),
    };
    const executed: unknown[] = [];
    registerCatalogRepositoryIpc({
      ipcMain,
      isTrustedSender: (e) => e.senderId === 1,
      getRepository: () => ({
        execute: (cmd) => {
          executed.push(cmd);
          return { commitId: "c1", localStatus: "committed", syncStatus: "pending" };
        },
      }),
    });

    const handler = handlers.get(CATALOG_REPOSITORY_EXECUTE_CHANNEL)!;
    await expect(
      handler({ senderId: 1 }, {
        type: "catalog.modifier-group.upsert",
        id: "g1",
        nombre: "Proteína",
        obligatorio: true,
        min_select: 1,
        max_select: 1,
        sort_order: 0,
        activo: true,
      }),
    ).resolves.toMatchObject({ ok: true });

    await expect(
      handler({ senderId: 1 }, {
        type: "catalog.modifier-group.upsert",
        id: "g2",
        nombre: "Inválido",
        obligatorio: true,
        min_select: 3,
        max_select: 1,
        sort_order: 0,
        activo: true,
      }),
    ).rejects.toThrow("Invalid catalog command");

    expect(executed).toHaveLength(1);
  });

  it("round-trips consumos.opciones through TenantStore and PayrollSyncClient", async () => {
    const { store } = openStore();
    const db = store.getDatabase();
    const snapshot = [
      {
        group_id: "g1",
        group_name: "Carne",
        option_id: "o1",
        option_name: "Res",
        extra_price: 50,
        quantity: 1,
      },
    ];

    store.saveConsumo({
      id: "cons-mod-1",
      sucursal_id: "branch-1",
      plato_id: 42,
      nombre: "Burger",
      cantidad: 2,
      precio_unitario: 400,
      subtotal: 800,
      tipo: "cocina",
      estado: "pendiente",
      opciones: snapshot,
    });

    // Stored as JSON text in SQLite
    const rawRow = db.prepare("SELECT opciones FROM consumos WHERE id = 'cons-mod-1'").get() as { opciones: string };
    expect(typeof rawRow.opciones).toBe("string");
    expect(JSON.parse(rawRow.opciones)).toEqual(snapshot);

    // Returned as parsed array from listConsumos
    const listed = store.listConsumos();
    expect(listed[0].opciones).toEqual(snapshot);

    // Partial update without opciones preserves existing opciones
    store.saveConsumo({ id: "cons-mod-1", estado: "entregado" });
    expect(store.listConsumos()[0].opciones).toEqual(snapshot);

    // Consumo without opciones returns null
    store.saveConsumo({
      id: "cons-plain-1",
      sucursal_id: "branch-1",
      plato_id: 42,
      nombre: "Burger Simple",
      cantidad: 1,
      precio_unitario: 350,
      subtotal: 350,
      estado: "pendiente",
    });
    const listedAll = store.listConsumos();
    expect(listedAll.find((r) => r.id === "cons-plain-1")?.opciones).toBeNull();

    // Push maps opciones to array (or null)
    const syncStore = new SQLitePayrollSyncStore(db, tenantId);
    const pushed: Array<Record<string, unknown>> = [];
    const client = new PayrollSyncClient({
      from: () => ({
        upsert: async (payload: Record<string, unknown>) => {
          pushed.push(payload);
          return { error: null };
        },
      }),
    } as any);

    const claims = syncStore.claim(Date.now()).filter((c) => c.tableName === "consumos");
    for (const op of claims) {
      await client.push(op);
      syncStore.settle(op.id, "synced", {});
    }

    expect(pushed[0].opciones).toEqual(snapshot);
    expect(pushed[1].opciones).toEqual(snapshot);
    expect(pushed[2].opciones).toBeNull();
  });

  describe("TenantStore.commitCheckout inventory deduction with option recipes", () => {
    function seedInventoryCheckoutFixture(catalog: CatalogRepository, store: TenantStore) {
      seedDishAndIngredient(catalog, store);
      const db = store.getDatabase();

      // Add a second inventory product (carne/pan) and set initial stock
      catalog.execute({
        type: "catalog.inventory-product.upsert",
        id: "insumo-dish",
        name: "Carne",
        unit: "unit",
      });
      db.prepare("UPDATE productos_inventario SET stock_actual = 50, costo_promedio = 10 WHERE id = 'insumo-1' AND tenant_id = ?").run(tenantId);
      db.prepare("UPDATE productos_inventario SET stock_actual = 40, costo_promedio = 20 WHERE id = 'insumo-dish' AND tenant_id = ?").run(tenantId);

      // Dish recipe: 1 unit of insumo-dish per burger
      catalog.execute({
        type: "catalog.recipe.upsert",
        id: "receta-dish-1",
        platoId: "42",
        inventoryProductId: "insumo-dish",
        quantity: 1,
      });

      // Modifier group, option, and option recipe: 2 oz of insumo-1 per option
      catalog.execute({
        type: "catalog.modifier-group.upsert",
        id: "grp-1",
        nombre: "Extras",
        obligatorio: false,
        min_select: 0,
        max_select: 3,
        sort_order: 0,
        activo: true,
      });
      catalog.execute({
        type: "catalog.modifier-option.upsert",
        id: "opt-bacon",
        group_id: "grp-1",
        nombre: "Tocineta",
        precio_extra: 50,
        max_cantidad: 3,
        disponible: true,
        sort_order: 0,
      });
      catalog.execute({
        type: "catalog.modifier-option-receta.upsert",
        id: "opt-rec-1",
        option_id: "opt-bacon",
        insumo_id: "insumo-1",
        cantidad: 2,
        unidad: "oz",
      });

      // Drain setup outbox entries so checkout outbox assertions stay clean
      const syncStore = new SQLitePayrollSyncStore(db, tenantId);
      for (const op of syncStore.claim(Date.now())) {
        syncStore.settle(op.id, "synced", {});
      }
      return db;
    }

    function runCheckoutWithItems(store: TenantStore, invoiceId: string, numeroFactura: number, items: Array<Record<string, unknown>>) {
      return store.commitCheckout({
        tenantId,
        branchId: "branch-1",
        commitId: `commit-${invoiceId}`,
        invoiceId,
        fiscalMode: "internal_receipt",
        total: 500,
        writes: [
          {
            tenantId,
            tableName: "facturas",
            rowId: invoiceId,
            op: "insert",
            authUserId: "user-1",
            deviceId: "dev-1",
            payload: {
              id: invoiceId,
              tenant_id: tenantId,
              sucursal_id: "branch-1",
              numero_factura: numeroFactura,
              metodo_pago: "efectivo",
              estado: "pagada",
              subtotal: 500,
              itbis: 0,
              total: 500,
              items,
            },
          },
        ],
      });
    }

    it("deducts both dish recipe and option recipe in the same checkout transaction", () => {
      const { store, catalog } = openStore();
      const db = seedInventoryCheckoutFixture(catalog, store);

      const res = runCheckoutWithItems(store, "inv-1", 101, [
        {
          plato_id: 42,
          nombre: "Hamburguesa",
          cantidad: 1,
          precio_unitario: 400,
          subtotal: 400,
          opciones: [
            { group_id: "grp-1", group_name: "Extras", option_id: "opt-bacon", option_name: "Tocineta", extra_price: 50, quantity: 1 },
          ],
        },
      ]);

      expect(res.inventoryMovementIds).toHaveLength(2);
      const dishStock = db.prepare("SELECT stock_actual FROM productos_inventario WHERE id = 'insumo-dish'").get() as { stock_actual: number };
      const baconStock = db.prepare("SELECT stock_actual FROM productos_inventario WHERE id = 'insumo-1'").get() as { stock_actual: number };
      expect(dishStock.stock_actual).toBe(39);
      expect(baconStock.stock_actual).toBe(48);

      const movements = db.prepare("SELECT producto_id, cantidad, referencia FROM inventario_movimientos ORDER BY producto_id").all() as Array<{ producto_id: string; cantidad: number; referencia: string }>;
      expect(movements).toEqual([
        { producto_id: "insumo-1", cantidad: 2, referencia: "Invoice #101" },
        { producto_id: "insumo-dish", cantidad: 1, referencia: "Invoice #101" },
      ]);

      const outboxTables = db.prepare("SELECT table_name, row_id FROM sync_outbox ORDER BY rowid ASC").all() as Array<{ table_name: string; row_id: string }>;
      expect(outboxTables.filter((r) => r.table_name === "productos_inventario")).toHaveLength(2);
      expect(outboxTables.filter((r) => r.table_name === "inventario_movimientos")).toHaveLength(2);
    });

    it("doubles option deduction when option quantity is 2", () => {
      const { store, catalog } = openStore();
      const db = seedInventoryCheckoutFixture(catalog, store);

      runCheckoutWithItems(store, "inv-2", 102, [
        {
          plato_id: 42,
          nombre: "Hamburguesa",
          cantidad: 1,
          precio_unitario: 450,
          subtotal: 450,
          opciones: [
            { group_id: "grp-1", group_name: "Extras", option_id: "opt-bacon", option_name: "Tocineta", extra_price: 50, quantity: 2 },
          ],
        },
      ]);

      const baconStock = db.prepare("SELECT stock_actual FROM productos_inventario WHERE id = 'insumo-1'").get() as { stock_actual: number };
      expect(baconStock.stock_actual).toBe(46);
    });

    it("multiplies both dish and option deductions by item cantidad", () => {
      const { store, catalog } = openStore();
      const db = seedInventoryCheckoutFixture(catalog, store);

      runCheckoutWithItems(store, "inv-3", 103, [
        {
          plato_id: 42,
          nombre: "Hamburguesa",
          cantidad: 3,
          precio_unitario: 450,
          subtotal: 1350,
          opciones: [
            { group_id: "grp-1", group_name: "Extras", option_id: "opt-bacon", option_name: "Tocineta", extra_price: 50, quantity: 2 },
          ],
        },
      ]);

      const dishStock = db.prepare("SELECT stock_actual FROM productos_inventario WHERE id = 'insumo-dish'").get() as { stock_actual: number };
      const baconStock = db.prepare("SELECT stock_actual FROM productos_inventario WHERE id = 'insumo-1'").get() as { stock_actual: number };
      expect(dishStock.stock_actual).toBe(37); // 40 - (1 * 3)
      expect(baconStock.stock_actual).toBe(38); // 50 - (2 * 2 * 3)
    });

    it("sums shared insumo into a single deduction and movement when used by both dish and option", () => {
      const { store, catalog } = openStore();
      const db = seedInventoryCheckoutFixture(catalog, store);

      // Dish also uses insumo-1 (1.5 oz) in addition to insumo-dish
      catalog.execute({
        type: "catalog.recipe.upsert",
        id: "receta-dish-shared",
        platoId: "42",
        inventoryProductId: "insumo-1",
        quantity: 1.5,
      });

      const res = runCheckoutWithItems(store, "inv-4", 104, [
        {
          plato_id: 42,
          nombre: "Hamburguesa",
          cantidad: 2,
          precio_unitario: 400,
          subtotal: 800,
          opciones: [
            { group_id: "grp-1", group_name: "Extras", option_id: "opt-bacon", option_name: "Tocineta", extra_price: 50, quantity: 1 },
          ],
        },
      ]);

      // Only 2 movements total (insumo-dish and insumo-1 summed once)
      expect(res.inventoryMovementIds).toHaveLength(2);
      const baconStock = db.prepare("SELECT stock_actual FROM productos_inventario WHERE id = 'insumo-1'").get() as { stock_actual: number };
      // (1.5 dish + 2 option) * 2 items = 7 deducted -> 50 - 7 = 43
      expect(baconStock.stock_actual).toBe(43);

      const baconMovements = db.prepare("SELECT cantidad, referencia FROM inventario_movimientos WHERE producto_id = 'insumo-1'").all() as Array<{ cantidad: number; referencia: string }>;
      expect(baconMovements).toEqual([{ cantidad: 7, referencia: "Invoice #104" }]);
    });

    it("leaves legacy items without opciones unchanged", () => {
      const { store, catalog } = openStore();
      const db = seedInventoryCheckoutFixture(catalog, store);

      const res = runCheckoutWithItems(store, "inv-5", 105, [
        {
          plato_id: 42,
          nombre: "Hamburguesa",
          cantidad: 2,
          precio_unitario: 350,
          subtotal: 700,
        },
      ]);

      expect(res.inventoryMovementIds).toHaveLength(1);
      const dishStock = db.prepare("SELECT stock_actual FROM productos_inventario WHERE id = 'insumo-dish'").get() as { stock_actual: number };
      const baconStock = db.prepare("SELECT stock_actual FROM productos_inventario WHERE id = 'insumo-1'").get() as { stock_actual: number };
      expect(dishStock.stock_actual).toBe(38);
      expect(baconStock.stock_actual).toBe(50);
    });
  });
});
