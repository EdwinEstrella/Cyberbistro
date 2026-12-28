import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TenantStore } from "../electron/persistence/tenantStore";
import { listPendingUploads, readSavedDataMode, resolveStartupDataMode } from "../electron/dataMode";

let root: string;
const start = () => resolveStartupDataMode(root, undefined);

function withStore(tenantId: string, run: (db: ReturnType<TenantStore["getDatabase"]>) => void) {
  const store = TenantStore.open({ dataRoot: root, tenantId });
  try { run(store.getDatabase()); } finally { store.close(); }
}
const addPending = (tenantId: string, id: string, error: string | null = null) => withStore(tenantId, (db) => {
  db.prepare("INSERT INTO sync_outbox (id, tenant_id, branch_id, table_name, row_id, operation, payload_json, status, error_json) VALUES (?, ?, 'b', 'facturas', ?, 'upsert', '{}', 'pending', ?)").run(id, tenantId, id, error);
});
const upload = (tenantId: string) => withStore(tenantId, (db) => { db.exec("DELETE FROM sync_outbox"); });

describe("desktop data mode", () => {
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "cloudix-mode-"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it("opens a new computer online", () => {
    expect(start()).toBe("online");
    expect(readSavedDataMode(root)).toBe("online");
  });

  it("goes online on the first start when everything was already uploaded", () => {
    withStore("t1", () => undefined);
    expect(start()).toBe("online");
  });

  it("stays local while something is unsent and goes online on the next start after uploading", () => {
    addPending("t1", "f1");
    expect(start()).toBe("local");
    expect(readSavedDataMode(root)).toBeNull();
    upload("t1");
    expect(start()).toBe("online");
  });

  it("waits for every business on the computer", () => {
    withStore("t1", () => undefined);
    addPending("t2", "f1");
    expect(start()).toBe("local");
  });

  it("goes back to local if unsent data appears after the move", () => {
    expect(start()).toBe("online");
    addPending("t1", "late");
    expect(start()).toBe("local");
    upload("t1");
    expect(start()).toBe("online");
  });

  it("finds a purchase that was saved without an upload entry", () => {
    withStore("t1", (db) => {
      db.exec("PRAGMA foreign_keys = OFF");
      const columns = db.prepare("PRAGMA table_info(compras)").all() as Array<{ name: string; type: string; notnull: number; dflt_value: unknown }>;
      const known: Record<string, unknown> = { id: "c1", tenant_id: "t1", sucursal_id: "b", local_status: "pending_sync" };
      const used = columns.filter((column) => column.name in known || (column.notnull && column.dflt_value === null));
      db.prepare(`INSERT INTO compras (${used.map((c) => c.name).join(",")}) VALUES (${used.map(() => "?").join(",")})`)
        .run(...used.map((c) => (known[c.name] ?? (c.type === "TEXT" ? "cash" : 1)) as string | number));
    });
    expect(start()).toBe("local");
    expect(listPendingUploads(root)).toMatchObject([{ tenantId: "t1", table: "compras", count: 1 }]);
    // Uploading removes the entry but the purchase keeps its old mark: it must not be queued again.
    upload("t1");
    expect(start()).toBe("online");
  });

  it("reports the unsent operations and the reason", () => {
    addPending("t1", "f1");
    addPending("t1", "f2", JSON.stringify({ message: "rechazada" }));
    expect(listPendingUploads(root)).toEqual([{ tenantId: "t1", table: "facturas", count: 2, error: "rechazada" }]);
  });

  it("stays local when a database cannot be read", () => {
    mkdirSync(path.join(root, "tenant-stores"));
    writeFileSync(path.join(root, "tenant-stores", "t1.sqlite"), "not a database");
    expect(start()).toBe("local");
  });

  it("lets support keep one computer local", () => {
    writeFileSync(path.join(root, "data-mode.json"), '{"mode":"local"}');
    expect(start()).toBe("local");
    expect(readFileSync(path.join(root, "data-mode.json"), "utf8")).toBe('{"mode":"local"}');
    expect(resolveStartupDataMode(root, "online")).toBe("online");
  });
});
