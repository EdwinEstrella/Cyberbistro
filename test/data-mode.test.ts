import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TenantStore } from "../electron/persistence/tenantStore";
import { listPendingUploads, readSavedDataMode, resolveStartupDataMode, saveDataMode, switchToOnline } from "../electron/dataMode";

let root: string;

function withStore(tenantId: string, run: (db: ReturnType<TenantStore["getDatabase"]>) => void) {
  const store = TenantStore.open({ dataRoot: root, tenantId });
  try { run(store.getDatabase()); } finally { store.close(); }
}
const addPending = (tenantId: string, id: string, error: string | null = null) => withStore(tenantId, (db) => {
  db.prepare("INSERT INTO sync_outbox (id, tenant_id, branch_id, table_name, row_id, operation, payload_json, status, error_json) VALUES (?, ?, 'b', 'facturas', ?, 'upsert', '{}', 'pending', ?)").run(id, tenantId, id, error);
});
const upload = (tenantId: string) => withStore(tenantId, (db) => { db.exec("DELETE FROM sync_outbox"); });

describe("desktop data mode", () => {
  beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), "cloudix-mode-")); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it("is local by default and survives a damaged settings file", () => {
    expect(readSavedDataMode(root)).toBe("local");
    writeFileSync(path.join(root, "data-mode.json"), "{oops");
    expect(resolveStartupDataMode(root)).toBe("local");
  });

  it("reports unsent operations of every business on the computer", () => {
    addPending("t1", "f1");
    addPending("t1", "f2", JSON.stringify({ message: "rechazada" }));
    addPending("t2", "f3");
    expect(listPendingUploads(root)).toEqual([
      { tenantId: "t1", table: "facturas", count: 2, error: "rechazada" },
      { tenantId: "t2", table: "facturas", count: 1, error: null },
    ]);
  });

  it("treats an unreadable database as pending", () => {
    mkdirSync(path.join(root, "tenant-stores"));
    writeFileSync(path.join(root, "tenant-stores", "t1.sqlite"), "not a database");
    expect(listPendingUploads(root)).toHaveLength(1);
  });

  it("uploads first, then switches and restarts", async () => {
    addPending("t1", "f1");
    const restart = vi.fn();
    const triggerSync = vi.fn(async () => upload("t1"));
    const result = await switchToOnline({ dataRoot: root, triggerSync, closeStore: vi.fn(), restart, pollMs: 1 });
    expect(result).toEqual({ ok: true, restarting: true });
    expect(triggerSync).toHaveBeenCalledOnce();
    expect(restart).toHaveBeenCalledOnce();
    expect(resolveStartupDataMode(root)).toBe("online");
  });

  it("refuses to switch while a sale cannot be uploaded", async () => {
    addPending("t1", "f1");
    const restart = vi.fn();
    const result = await switchToOnline({ dataRoot: root, triggerSync: vi.fn().mockRejectedValue(new Error("sin red")), closeStore: vi.fn(), restart, timeoutMs: 20, pollMs: 5 });
    expect(result).toMatchObject({ ok: false, reason: "pending", pending: [{ table: "facturas", count: 1 }] });
    expect(restart).not.toHaveBeenCalled();
    expect(readSavedDataMode(root)).toBe("local");
  });

  it("starts in local mode when a sale slipped in before the restart", () => {
    saveDataMode(root, "online");
    addPending("t1", "late");
    expect(resolveStartupDataMode(root)).toBe("local");
    upload("t1");
    expect(resolveStartupDataMode(root)).toBe("online");
  });
});
