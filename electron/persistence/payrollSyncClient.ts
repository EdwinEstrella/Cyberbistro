import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DurableOperation, PullBatch, ServerChange, ServerSyncClient } from "./syncWorker";
import { createSupabaseGhostCycleCloudPort, type GhostCycleCloudPort } from "./ghostCycleReconcile";
import { LOCAL_BRANCH_SENTINEL, toRemoteBranchId } from "./branchSentinel";
import { SYNC_PULL_TABLES } from "./syncPullRegistry";
import { buildEcfDocumentPayloadForServer, buildFiscalOutboxPayloadForServer } from "../../src/shared/lib/fiscalSyncPayload";
import { parseConsumoOpciones } from "../../src/shared/lib/consumoOpciones";

/** Cloud→local pull tables, from the shared registry (single source of truth).
 * Children have neither tenant_id nor updated_at: scope via the employee join.
 * Complete snapshots also reconcile hard deletes and recover rows missed by old cursors. */
const PULL_TABLES = SYNC_PULL_TABLES.map((entry) => ({
  table: entry.remoteTable,
  localTable: entry.localTable,
  child: entry.child,
  scopeColumn: entry.scopeColumn ?? "tenant_id",
}));
const PULL_PAGE_SIZE = 500;
const MAX_CYCLE_OPEN_ATTEMPTS = 3;

export type MutationError = {
  code?: string;
  message: string;
  details?: string;
  hint?: string;
};

export type RemoteSelectLimitResult = PromiseLike<{
  data: Array<Record<string, unknown>> | null;
  error: MutationError | null;
}>;

export type RemoteMutationBuilder = {
  select?(columns?: string): {
    eq(column: string, value: string): {
      order(column: string, options: { ascending: boolean }): {
        limit(count: number): RemoteSelectLimitResult;
      };
    };
  };
  upsert(payload: Record<string, unknown>, options: { onConflict: string }): Promise<{ error: MutationError | null }>;
  update(payload: Record<string, unknown>): {
    eq(column: string, value: string): {
      select(): Promise<{ data: unknown[] | null; error: MutationError | null }>;
    };
  };
  delete(): {
    eq(column: string, value: string): Promise<{ error: MutationError | null }>;
  };
};

type RemoteRpcClient = {
  rpc(functionName: string, args: Record<string, unknown>): Promise<{ data?: unknown; error: MutationError | null }>;
};

type ClientOverride =
  | Pick<SupabaseClient, "from" | "rpc">
  | { from(table: string): RemoteMutationBuilder; rpc?(functionName: string, args: Record<string, unknown>): Promise<{ data?: unknown; error: MutationError | null }> };

type PushResponse = Awaited<ReturnType<ServerSyncClient["push"]>>;

export interface PayrollAuthorizationContext {
  tenantId: string;
  allowedBranchIds: string[];
}

export interface RemoteUpsertOptions {
  onConflict: string;
  ignoreDuplicates?: boolean;
}

export function upsertOptionsForRemoteTable(remoteTable: string): RemoteUpsertOptions {
  const onConflict = remoteTable === "fiscal_outbox"
    ? "idempotency_key"
    : (remoteTable === "mesas_estado" ? "tenant_id,id" : "id");
  const isAppendOnlyTable = remoteTable === "ecf_documents" || remoteTable === "fiscal_outbox";
  return {
    onConflict,
    ...(isAppendOnlyTable ? { ignoreDuplicates: true } : {}),
  };
}

export class PayrollSyncClient implements ServerSyncClient {
  private clientPromise: Promise<SupabaseClient | ClientOverride>;
  private readonly config: { url: string; key: string } | null;

  constructor(clientOverride?: ClientOverride, accessToken?: string | null) {
    if (clientOverride) {
      this.config = null;
      this.clientPromise = Promise.resolve(clientOverride);
    } else {
      const url = process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim() || "";
      const key = process.env.SUPABASE_PUBLISHABLE_KEY?.trim() || process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || "";
      if (!url || !key) {
        throw new Error("Missing Supabase configuration in main process");
      }
      if (!/^https:\/\/[^\s/]+/i.test(url)) {
        throw new Error("Invalid SUPABASE_URL in main process configuration");
      }
      this.config = { url, key };
      this.clientPromise = this.createClient(accessToken);
    }
  }

  setAccessToken(accessToken: string | null): void {
    if (this.config) {
      this.clientPromise = this.createClient(accessToken);
    }
  }

  async resolveAuthorizationContext(): Promise<PayrollAuthorizationContext> {
    const client: any = await this.clientPromise;
    const { data, error } = await client.rpc("cloudix_resolve_tenant_memberships", {});
    if (error) throw new Error(`Payroll authorization lookup failed: ${error.message}`);
    const rows = Array.isArray(data) ? data : data ? [data] : [];
    if (rows.length !== 1) throw new Error("Payroll authorization requires exactly one active tenant membership");

    const row = rows[0] as { tenant_id?: unknown; allowed_branch_ids?: unknown };
    if (typeof row.tenant_id !== "string" || !Array.isArray(row.allowed_branch_ids)) {
      throw new Error("Payroll authorization response is invalid");
    }
    const allowedBranchIds = [...new Set(row.allowed_branch_ids.filter((id): id is string => typeof id === "string" && id.length > 0))];
    if (allowedBranchIds.length === 0) throw new Error("Payroll authorization has no assigned branches");
    return { tenantId: row.tenant_id, allowedBranchIds };
  }

  async push(operation: DurableOperation): Promise<PushResponse> {
    if (operation.tableName === "cierres_operativos") {
      return this.pushOperationalCycle(operation);
    }
    if (operation.op === "delete") {
      return this.deleteRemote(operation);
    }

    if (operation.tableName === "compra_detalles" || operation.tableName === "detalles_compra") {
      const prodId = String(operation.payload?.producto_id ?? operation.payload?.productoId ?? operation.payload?.inventory_product_id ?? "");
      if (prodId === "item-general" || prodId === "item_general" || !prodId.trim()) {
        return { result: { synced: true, note: "skipped invalid dummy detail row", id: operation.rowId } };
      }
    }

    const mapped = mapOperation(operation);
    if (!mapped.ok) {
      return { permanent: mapped.error };
    }

    const tableClient = await this.getTableClient(mapped.remoteTable);
    let error: MutationError | null = null;
    if (operation.op === "update" || mapped.isPartial) {
      const updateResult = await tableClient.update(mapped.payload).eq("id", operation.rowId).select();
      error = updateResult.error;
    } else {
      const upsertOptions = upsertOptionsForRemoteTable(mapped.remoteTable);
      const upsertResult = await tableClient.upsert(mapped.payload, upsertOptions);
      error = upsertResult.error;
    }

    if (error) {
      if (operation.tableName === "consumos" && (error.message.includes("consumos_comanda_id_fkey") || error.message.includes("consumos_factura_id_fkey"))) {
        const fallbackPayload = { ...mapped.payload };
        let currentError: MutationError | null = error;
        for (let attempt = 0; attempt < 2 && currentError; attempt++) {
          if (currentError.message.includes("consumos_comanda_id_fkey")) fallbackPayload.comanda_id = null;
          if (currentError.message.includes("consumos_factura_id_fkey")) fallbackPayload.factura_id = null;
          const retryResult = operation.op === "update" || mapped.isPartial
            ? await tableClient.update(fallbackPayload).eq("id", operation.rowId).select()
            : await tableClient.upsert(fallbackPayload, { onConflict: "id" });
          if (!retryResult.error) {
            return { result: { synced: true, id: operation.rowId, remoteTable: mapped.remoteTable } };
          }
          currentError = retryResult.error;
        }
      }
      if ((operation.tableName === "compras" || operation.tableName === "inventario_movimientos") && error.message.includes("_usuario_id_fkey")) {
        const fallbackPayload = { ...mapped.payload, usuario_id: null };
        const retryResult = operation.op === "update" || mapped.isPartial
          ? await tableClient.update(fallbackPayload).eq("id", operation.rowId).select()
          : await tableClient.upsert(fallbackPayload, { onConflict: "id" });
        if (!retryResult.error) {
          return { result: { synced: true, id: operation.rowId, remoteTable: mapped.remoteTable } };
        }
      }
      if (operation.tableName === "compra_fiscal" && error.message.includes("compra_fiscal_check")) {
        const fallback = { ...mapped.payload };
        const servicios = Number(fallback.monto_servicios) || 0;
        const bienes = Number(fallback.monto_bienes) || 0;
        fallback.total_facturado = servicios + bienes;
        const retryResult = operation.op === "update" || mapped.isPartial
          ? await tableClient.update(fallback).eq("id", operation.rowId).select()
          : await tableClient.upsert(fallback, { onConflict: "id" });
        if (!retryResult.error) {
          return { result: { synced: true, id: operation.rowId, remoteTable: mapped.remoteTable } };
        }
      }
      if ((operation.tableName === "compra_detalles" || operation.tableName === "detalles_compra") && error.message.includes("invalid input syntax for type uuid")) {
        return { result: { synced: true, note: "skipped invalid uuid detail row", id: operation.rowId } };
      }
      return classifyRemoteError(error, operation.tableName, operation.op === "update" || mapped.isPartial ? "update" : "upsert");
    }

    return { result: { synced: true, id: operation.rowId, remoteTable: mapped.remoteTable } };
  }

  /**
   * Bulk path: several same-table, non-partial upserts in one Supabase call.
   * Returns `{ ok: false }` (never throwing on a mappable-but-mixed group) so the
   * worker falls back to per-row {@link push} whenever the group is not cleanly
   * batchable (a partial map, a mixed remote table, or a delete slipped in).
   */
  async pushBatch(operations: DurableOperation[]): Promise<{ ok: true } | { ok: false; error?: { message: string } }> {
    if (operations.length === 0) return { ok: true };
    if (operations.some((op) => op.op === "delete")) return { ok: false };

    const mapped: Array<{ remoteTable: string; payload: Record<string, unknown> }> = [];
    for (const operation of operations) {
      const result = mapOperation(operation);
      if (!result.ok || result.isPartial) return { ok: false };
      mapped.push({ remoteTable: result.remoteTable, payload: result.payload });
    }

    const remoteTable = mapped[0].remoteTable;
    if (mapped.some((m) => m.remoteTable !== remoteTable)) return { ok: false };

    const upsertOptions = upsertOptionsForRemoteTable(remoteTable);
    const tableClient = await this.getTableClient(remoteTable);
    const { error } = await tableClient.upsert(mapped.map((m) => m.payload), upsertOptions);
    if (error) return { ok: false, error: { message: error.message } };
    return { ok: true };
  }

  private async pushOperationalCycle(operation: DurableOperation): Promise<PushResponse> {
    // SQLite is the single writer of operational cycles: it creates, closes,
    // prints, and discards the Supabase row directly. IndexedDB no longer pushes
    // cierres (see pushOutboxToServer), so there is exactly one cloud creator and
    // the historical duplicate-cycle path cannot reopen.
    const tableClient = await this.getTableClient("cierres_operativos");
    const payload = (operation.payload ?? {}) as Record<string, unknown>;

    if (operation.op === "delete" || payload.type === "orders.cycle.discard") {
      const { error } = await tableClient.delete().eq("id", operation.rowId);
      if (error) {
        if (error.code === "PGRST116" || error.message.toLowerCase().includes("not found")) {
          return { result: { deleted: true, note: "already absent", remoteTable: "cierres_operativos" } };
        }
        return classifyRemoteError(error, operation.tableName, "delete");
      }
      return { result: { deleted: true, remoteTable: "cierres_operativos" } };
    }

    // Open creates the full cloud row (all NOT NULL columns present), so an
    // upsert is safe. Close/print only touch one column: they MUST be an UPDATE,
    // never a partial upsert — a partial upsert forms an INSERT tuple missing the
    // NOT NULL business_day/cycle_number and Postgres rejects it with 23502
    // BEFORE the ON CONFLICT resolves, which classifyRemoteError treats as a
    // permanent (non-retrying) failure and silently drops the close.
    if (payload.type === "orders.cycle.open") {
      let row: Record<string, unknown>;
      try {
        row = mapOperationalCycleOpenRow(operation, payload);
      } catch (error) {
        return { permanent: permanentReason(error instanceof Error ? error.message : "Malformed operational cycle payload", "malformed_payload", operation.tableName) };
      }
      return this.upsertCycleOpenWithRenumber(operation, row);
    }

    if (payload.type === "orders.cycle.close" || payload.type === "orders.cycle.mark-printed") {
      let patch: Record<string, unknown>;
      try {
        patch = mapOperationalCyclePatch(payload);
      } catch (error) {
        return { permanent: permanentReason(error instanceof Error ? error.message : "Malformed operational cycle payload", "malformed_payload", operation.tableName) };
      }
      const { data, error } = await tableClient.update(patch).eq("id", operation.rowId).select();
      if (error) return classifyRemoteError(error, operation.tableName, "update");
      if (!Array.isArray(data) || data.length === 0) {
        // The cloud row does not exist yet: the open push is scheduled but has not
        // landed (close is pushed by the scheduler, not immediately). Retry so the
        // close/print applies once the open row is present, instead of vanishing.
        throw new Error(`Operational cycle ${operation.rowId} is not present remotely yet; retrying after its open push lands`);
      }
      return { result: { synced: true, id: operation.rowId, remoteTable: "cierres_operativos" } };
    }

    return { permanent: permanentReason(`Unsupported operational cycle command: ${String(payload.type)}`, "unsupported_cycle_command", operation.tableName) };
  }

  async pull(input: { tenantId: string; cursor: string | null }): Promise<PullBatch> {
    const client: any = await this.clientPromise;
    const changes: ServerChange[] = [];
    const snapshotTables: string[] = [];
    const failedTables: Array<{ table: string; message: string }> = [];
    // Per-table isolation: one table failing (RLS, a missing embed, a transient
    // network error) must NOT abort the whole download and leave SQLite empty.
    // Each table is buffered and only committed when its full pagination
    // succeeds, so a failing table applies nothing (no partial snapshot, no false
    // deletes) while every healthy table still downloads and retries next pull.
    for (const { table, localTable, child, scopeColumn } of PULL_TABLES) {
      const tableChanges: ServerChange[] = [];
      try {
        let afterId: string | number | null = null;
        while (true) {
          let query = client.from(table)
            .select(child ? "*, nomina_empleados!inner(tenant_id,sucursal_id)" : "*")
            .eq(child ? "nomina_empleados.tenant_id" : scopeColumn, input.tenantId)
            .order("id", { ascending: true })
            .limit(PULL_PAGE_SIZE);
          if (table === "comandas" && typeof (query as any).gte === "function") {
            const threeDaysAgo = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
            query = (query as any).gte("created_at", threeDaysAgo);
          }
          if (table === "ecf_documents" && input.cursor && typeof (query as any).gte === "function") {
            query = (query as any).gte("updated_at", input.cursor);
          }
          if (afterId != null) query = query.gt("id", afterId);
          const { data, error } = await query;
          if (error) throw new Error(`Pull failed for ${table}: ${error.message}`);
          if (!Array.isArray(data)) throw new Error(`Invalid pull response for ${table}`);
          if (data.length === 0) break;
          for (const row of data) {
            // Most cloud tables use UUID string ids, but some (e.g. platos) use
            // integer ids that PostgREST serializes as JSON numbers. Accept both
            // and keep the strictly-increasing keyset-pagination guard type-correct
            // (afterId always holds the same-typed previous id, so the comparison
            // is numeric for numbers and lexicographic for strings, matching the
            // ascending "id" order). String(rawId) normalizes the outbound rowId so
            // it matches the local TEXT primary key for delete reconciliation.
            const rawId = row?.id;
            const idKind = typeof rawId;
            if (!row || (idKind !== "string" && idKind !== "number") || (afterId != null && rawId <= afterId)) {
              throw new Error(`Invalid pull page for ${table}`);
            }
            const parent = Array.isArray(row.nomina_empleados) ? row.nomina_empleados[0] : row.nomina_empleados;
            if ((child ? parent?.tenant_id : row[scopeColumn]) !== input.tenantId) {
              throw new Error(`Tenant mismatch in pull for ${table}`);
            }
            const payload = table === "ecf_documents" ? mapEcfDocumentPullPayload(row) : row;
            tableChanges.push({ tableName: localTable, rowId: String(rawId), payload, deleted: false });
            afterId = rawId;
          }
        }
        changes.push(...tableChanges);
        snapshotTables.push(localTable);
      } catch (error) {
        // Skip only this table; it stays behind and retries on the next pull.
        const message = error instanceof Error ? error.message : "error";
        console.warn(`[sync↓] tabla ${table} no se pudo bajar (se omite, se reintenta): ${message}`);
        failedTables.push({ table: localTable, message });
      }
    }
    return { cursor: new Date().toISOString(), changes, snapshotTables, failedTables };
  }

  private async deleteRemote(operation: DurableOperation): Promise<PushResponse> {
    const mapped = mapDeleteOperation(operation);
    if (!mapped.ok) {
      return { permanent: mapped.error };
    }

    const tableClient = await this.getTableClient(mapped.remoteTable);
    const { error } = await tableClient
      .delete()
      .eq("id", operation.rowId);

    if (error) {
      if (error.code === "PGRST116" || error.message.toLowerCase().includes("not found")) {
        return { result: { deleted: true, note: "already absent", remoteTable: mapped.remoteTable } };
      }
      return classifyRemoteError(error, operation.tableName, "delete");
    }

    return { result: { deleted: true, remoteTable: mapped.remoteTable } };
  }

  private async getTableClient(table: string): Promise<RemoteMutationBuilder> {
    const client = await this.clientPromise;

    if (client?.from && typeof client.from === "function") {
      return client.from(table) as unknown as RemoteMutationBuilder;
    }
    throw new Error("Invalid Supabase client: missing from method");
  }

  private async fetchCloudMaxCycleNumber(tenantId: string): Promise<number | null> {
    try {
      const queryClient = await this.getTableClient("cierres_operativos");
      if (typeof queryClient.select !== "function") {
        return null;
      }
      const { data, error } = await queryClient
        .select("cycle_number")
        .eq("tenant_id", tenantId)
        .order("cycle_number", { ascending: false })
        .limit(1);

      if (error || !Array.isArray(data) || data.length === 0) {
        return null;
      }
      const maxVal = Number(data[0]?.cycle_number);
      if (!Number.isFinite(maxVal)) {
        return null;
      }
      return maxVal;
    } catch {
      return null;
    }
  }

  private async upsertCycleOpenWithRenumber(
    operation: DurableOperation,
    initialRow: Record<string, unknown>,
  ): Promise<PushResponse> {
    let row = initialRow;
    const tableClient = await this.getTableClient(operation.tableName);
    const { error } = await tableClient.upsert(row, { onConflict: "id" });
    if (!error) {
      return { result: { synced: true, id: operation.rowId, remoteTable: "cierres_operativos" } };
    }

    if (!isCycleNumberConflict(error)) {
      return classifyRemoteError(error, operation.tableName, "upsert");
    }

    let lastError = error;
    for (let attempt = 2; attempt <= MAX_CYCLE_OPEN_ATTEMPTS; attempt++) {
      const cloudMax = await this.fetchCloudMaxCycleNumber(operation.tenantId);
      if (cloudMax === null) {
        return classifyRemoteError(lastError, operation.tableName, "upsert");
      }

      const nextNumber = cloudMax + 1;
      row = { ...row, cycle_number: nextNumber };
      const retryClient = await this.getTableClient(operation.tableName);
      const retryRes = await retryClient.upsert(row, { onConflict: "id" });
      if (!retryRes.error) {
        return {
          result: {
            synced: true,
            id: operation.rowId,
            remoteTable: "cierres_operativos",
            renumberedCycleNumber: nextNumber,
          },
        };
      }
      lastError = retryRes.error;
      if (!isCycleNumberConflict(lastError)) {
        return classifyRemoteError(lastError, operation.tableName, "upsert");
      }
    }

    return classifyRemoteError(lastError, operation.tableName, "upsert");
  }

  getGhostCycleCloudPort(tenantId: string): GhostCycleCloudPort {
    return createSupabaseGhostCycleCloudPort((table) => this.getTableClient(table), tenantId);
  }

  private createClient(accessToken?: string | null): Promise<SupabaseClient> {
    if (!this.config) {
      throw new Error("Payroll sync client configuration is unavailable");
    }
    return Promise.resolve(createClient(this.config.url, this.config.key, {
      global: { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined },
      auth: { autoRefreshToken: false, persistSession: false },
    }));
  }
}

function mapDeleteOperation(operation: DurableOperation):
  | { ok: true; remoteTable: string }
  | { ok: false; error: Record<string, unknown> & { reason: string; retryable: false } } {
  if (operation.tableName === "gastos") {
    return { ok: true, remoteTable: "gastos" };
  }
  if (operation.tableName === "gasto_categorias") {
    return { ok: true, remoteTable: "gasto_categorias" };
  }
  if (operation.tableName === "customers") {
    return { ok: true, remoteTable: "customers" };
  }
  if (operation.tableName === "platos") {
    return { ok: true, remoteTable: "platos" };
  }
  if (operation.tableName === "productos_inventario") {
    return { ok: true, remoteTable: "productos_inventario" };
  }
  if (operation.tableName === "menu_categories") {
    return { ok: true, remoteTable: "menu_categories" };
  }
  if (operation.tableName === "modifier_groups") {
    return { ok: true, remoteTable: "modifier_groups" };
  }
  if (operation.tableName === "modifier_options") {
    return { ok: true, remoteTable: "modifier_options" };
  }
  if (operation.tableName === "plato_modifier_groups") {
    return { ok: true, remoteTable: "plato_modifier_groups" };
  }
  if (operation.tableName === "modifier_option_recetas") {
    return { ok: true, remoteTable: "modifier_option_recetas" };
  }
  // Deleting a cxc_pago fires the cloud trigger, which recomputes the parent
  // cuentas_cobrar balance from the remaining payments — no parent update needed.
  if (operation.tableName === "cxc_pagos") {
    return { ok: true, remoteTable: "cxc_pagos" };
  }
  if (operation.tableName === "cuentas_cobrar") {
    return { ok: true, remoteTable: "cuentas_cobrar" };
  }
  // Deleting a cxp_pago fires the cloud trigger to recompute the payable balance.
  if (operation.tableName === "cxp_pagos") {
    return { ok: true, remoteTable: "cxp_pagos" };
  }
  if (operation.tableName === "cuentas_pagar") {
    return { ok: true, remoteTable: "cuentas_pagar" };
  }
  if (operation.tableName === "facturas") {
    return { ok: true, remoteTable: "facturas" };
  }
  if (operation.tableName === "mesas_estado") {
    return { ok: true, remoteTable: "mesas_estado" };
  }
  if (operation.tableName === "cocina_estado") {
    return { ok: true, remoteTable: "cocina_estado" };
  }
  if (operation.tableName === "comandas") {
    return { ok: true, remoteTable: "comandas" };
  }
  if (operation.tableName === "consumos") {
    return { ok: true, remoteTable: "consumos" };
  }
  if (operation.tableName === "compras") {
    return { ok: true, remoteTable: "compras" };
  }
  if (operation.tableName === "detalles_compra" || operation.tableName === "compra_detalles") {
    return { ok: true, remoteTable: "compra_detalles" };
  }
  if (operation.tableName === "compra_fiscal") {
    return { ok: true, remoteTable: "compra_fiscal" };
  }
  if (operation.tableName === "movimientos_inventario" || operation.tableName === "inventario_movimientos") {
    return { ok: true, remoteTable: "inventario_movimientos" };
  }
  if (operation.tableName === "proveedores") {
    return { ok: true, remoteTable: "proveedores" };
  }
  if (operation.tableName === "ecf_documents") {
    return { ok: true, remoteTable: "ecf_documents" };
  }
  if (operation.tableName === "fiscal_outbox") {
    return { ok: true, remoteTable: "fiscal_outbox" };
  }

  const remoteTable = PAYROLL_TABLES[operation.tableName];
  if (!remoteTable) {
    return { ok: false, error: permanentReason(`Unsupported payroll sync table: ${operation.tableName}`, "unsupported_table", operation.tableName) };
  }

  return { ok: true, remoteTable };
}

function mapOperation(operation: DurableOperation):
  | { ok: true; remoteTable: string; payload: Record<string, unknown>; isPartial?: boolean }
  | { ok: false; error: Record<string, unknown> & { reason: string; retryable: false } } {
  if (!operation.payload || typeof operation.payload !== "object") {
    return { ok: false, error: permanentReason("Missing payload for payroll sync upsert", "missing_payload", operation.tableName) };
  }

  try {
    switch (operation.tableName) {
      case "payroll_employees":
        return { ok: true, remoteTable: "nomina_empleados", payload: mapEmployeePayload(operation, operation.payload) };
      case "payroll_payments":
        return { ok: true, remoteTable: "nomina_pagos", payload: mapPaymentPayload(operation, operation.payload) };
      case "payroll_payment_adjustments":
        return { ok: true, remoteTable: "nomina_ajustes", payload: mapAdjustmentPayload(operation, operation.payload) };
      case "gasto_categorias":
        return { ok: true, remoteTable: "gasto_categorias", payload: mapCategoryPayload(operation, operation.payload) };
      case "customers":
        return { ok: true, remoteTable: "customers", payload: mapCustomerPayload(operation, operation.payload) };
      case "platos":
        return { ok: true, remoteTable: "platos", payload: mapPlatoPayload(operation, operation.payload) };
      case "productos_inventario":
        return { ok: true, remoteTable: "productos_inventario", payload: mapInventoryProductStockPayload(operation, operation.payload), isPartial: true };
      case "menu_categories":
        return { ok: true, remoteTable: "menu_categories", payload: mapMenuCategoryPayload(operation, operation.payload) };
      case "modifier_groups":
        return { ok: true, remoteTable: "modifier_groups", payload: mapModifierGroupPayload(operation, operation.payload) };
      case "modifier_options":
        return { ok: true, remoteTable: "modifier_options", payload: mapModifierOptionPayload(operation, operation.payload) };
      case "plato_modifier_groups":
        return { ok: true, remoteTable: "plato_modifier_groups", payload: mapPlatoModifierGroupPayload(operation, operation.payload) };
      case "modifier_option_recetas":
        return { ok: true, remoteTable: "modifier_option_recetas", payload: mapModifierOptionRecipePayload(operation, operation.payload) };
      case "cuentas_cobrar":
        return { ok: true, remoteTable: "cuentas_cobrar", payload: mapReceivablePayload(operation, operation.payload) };
      case "cxc_pagos":
        return { ok: true, remoteTable: "cxc_pagos", payload: mapReceivablePaymentPayload(operation, operation.payload) };
      case "cuentas_pagar":
        return { ok: true, remoteTable: "cuentas_pagar", payload: mapPayablePayload(operation, operation.payload) };
      case "cxp_pagos":
        return { ok: true, remoteTable: "cxp_pagos", payload: mapPayablePaymentPayload(operation, operation.payload) };
      case "facturas":
        if (operation.op === "update") {
          return { ok: true, remoteTable: "facturas", payload: mapFacturaHeaderUpdatePayload(operation.payload), isPartial: true };
        }
        return { ok: true, remoteTable: "facturas", payload: mapFacturaPayload(operation, operation.payload) };
      case "ecf_documents":
        return { ok: true, remoteTable: "ecf_documents", payload: mapEcfDocumentPayload(operation, operation.payload) };
      case "fiscal_outbox":
        return { ok: true, remoteTable: "fiscal_outbox", payload: mapFiscalOutboxPayload(operation, operation.payload) };
      case "mesas_estado":
        return { ok: true, remoteTable: "mesas_estado", payload: mapMesasEstadoPayload(operation, operation.payload) };
      case "cocina_estado":
        return { ok: true, remoteTable: "cocina_estado", payload: mapCocinaEstadoPayload(operation, operation.payload) };
      case "comandas":
        return { ok: true, remoteTable: "comandas", payload: mapComandaPayload(operation, operation.payload) };
      case "consumos": {
        const mapped = mapConsumoPayload(operation, operation.payload);
        return { ok: true, remoteTable: "consumos", payload: mapped.payload, isPartial: mapped.isPartial };
      }
      case "gastos": {
        if (operation.payload.expenseType === "payroll") {
          const tableResult = mapPayrollExpenseTable(operation);
          if (!tableResult.ok) {
            return tableResult;
          }
          return { ok: true, remoteTable: tableResult.remoteTable, payload: mapPayrollExpensePayload(operation, operation.payload) };
        }
        return { ok: true, remoteTable: "gastos", payload: mapGeneralExpensePayload(operation, operation.payload) };
      }
      case "compras":
        return { ok: true, remoteTable: "compras", payload: mapCompraPayload(operation, operation.payload) };
      case "detalles_compra":
      case "compra_detalles":
        return { ok: true, remoteTable: "compra_detalles", payload: mapCompraDetallePayload(operation, operation.payload) };
      case "compra_fiscal":
        return { ok: true, remoteTable: "compra_fiscal", payload: mapCompraFiscalPayload(operation, operation.payload) };
      case "movimientos_inventario":
      case "inventario_movimientos":
        return { ok: true, remoteTable: "inventario_movimientos", payload: mapInventarioMovimientoPayload(operation, operation.payload) };
      case "proveedores":
        return { ok: true, remoteTable: "proveedores", payload: mapProveedorPayload(operation, operation.payload) };
      default:
        return { ok: false, error: permanentReason(`Unsupported payroll sync table: ${operation.tableName}`, "unsupported_table", operation.tableName) };
    }
  } catch (error) {
    return {
      ok: false,
      error: permanentReason(
        error instanceof Error ? error.message : "Malformed payroll sync payload",
        "malformed_payload",
        operation.tableName,
      ),
    };
  }
}

const PAYROLL_TABLES: Record<string, string> = {
  payroll_employees: "nomina_empleados",
  payroll_payment_adjustments: "nomina_ajustes",
  payroll_payments: "nomina_pagos",
};

function mapEmployeePayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const firstName = requireString(payload.firstName, "payroll_employees.firstName");
  const lastName = requireString(payload.lastName, "payroll_employees.lastName");
  const frequency = mapFrequency(requireString(payload.frequency, "payroll_employees.frequency"), operation.tableName);

  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: requireString(payload.sucursalId, "payroll_employees.sucursalId"),
    nombre_completo: `${firstName} ${lastName}`.trim(),
    identificacion: operation.rowId,
    telefono: null,
    cargo: requireString(payload.role, "payroll_employees.role"),
    salario_base_mensual: requireNumber(payload.baseSalaryCents, "payroll_employees.baseSalaryCents"),
    frecuencia_pago: frequency,
    activo: requireBoolean(payload.isActive, "payroll_employees.isActive"),
  };
}

function mapPaymentPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const delta = requireNumber(payload.adjustmentsDeltaCents, "payroll_payments.adjustmentsDeltaCents");
  return {
    id: operation.rowId,
    empleado_id: requireString(payload.employeeId, "payroll_payments.employeeId"),
    periodo: requireString(payload.period, "payroll_payments.period"),
    monto_base: requireNumber(payload.periodSalaryCents ?? payload.baseSalaryCents, "payroll_payments.periodSalaryCents"),
    total_bonos: payload.totalBonusesCents ?? (delta > 0 ? delta : 0),
    total_descuentos: payload.totalDiscountsCents ?? (delta < 0 ? Math.abs(delta) : 0),
    monto_neto: requireNumber(payload.totalDueCents, "payroll_payments.totalDueCents"),
    monto_pagado: requireNumber(payload.paymentAmountCents, "payroll_payments.paymentAmountCents"),
    monto_pendiente: requireNumber(payload.pendingCents, "payroll_payments.pendingCents"),
    gasto_id: payload.gastoId ?? null,
    ...(payload.createdAt ? { created_at: requireString(payload.createdAt, "payroll_payments.createdAt") } : {}),
  };
}

function mapAdjustmentPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const kind = requireString(payload.kind, "payroll_payment_adjustments.kind");
  return {
    id: operation.rowId,
    empleado_id: requireString(payload.employeeId, "payroll_payment_adjustments.employeeId"),
    tipo: kind === "bonus" ? "bono" : kind === "discount" ? "descuento" : unsupportedValue("payroll_payment_adjustments.kind", kind),
    frecuencia: requireString(payload.scope, "payroll_payment_adjustments.scope") === "currentPayment" ? "unico" : "por_periodo",
    monto: requireNumber(payload.amountCents, "payroll_payment_adjustments.amountCents"),
    motivo: buildAdjustmentReason(payload),
  };
}

function mapPayrollExpensePayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const payrollPaymentId = requireString(payload.payrollPaymentId, "gastos.payrollPaymentId");
  const amountCents = requireNumber(payload.amountCents, "gastos.amountCents");
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    descripcion: requireString(payload.description, "gastos.description", { fallback: `Payroll payment ${payrollPaymentId}` }),
    sucursal_id: resolveRemoteBranchId(operation, payload),
    monto: centsToAmount(amountCents),
    metodo_pago: mapExpensePaymentMethod(requireString(payload.paymentMethod, "gastos.paymentMethod")),
    fecha_gasto: requireString(payload.recordedAt, "gastos.recordedAt"),
    payroll_payment_id: payrollPaymentId,
    payroll_sync_status: requireString(payload.localStatus, "gastos.localStatus"),
  };
}

function mapGeneralExpensePayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const amount = typeof payload.amount === "number" ? payload.amount : Number(payload.amount ?? 0);
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: resolveRemoteBranchId(operation, payload),
    category_id: payload.categoryId ? String(payload.categoryId) : null,
    cycle_id: payload.cycleId ? String(payload.cycleId) : null,
    descripcion: typeof payload.description === "string" ? payload.description : "Gasto operacional",
    proveedor: payload.supplier ? String(payload.supplier) : null,
    monto: amount,
    metodo_pago: payload.paymentMethod ? String(payload.paymentMethod) : "cash",
    fecha_gasto: payload.expenseDate ? String(payload.expenseDate) : new Date().toISOString(),
    notas: payload.notes ? String(payload.notes) : null,
  };
}

function mapCategoryPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    nombre: typeof payload.name === "string" ? payload.name : "Categoría",
    descripcion: payload.description ? String(payload.description) : null,
    color: payload.color ? String(payload.color) : "#ff906d",
    activa: payload.active !== false,
  };
}

function mapOperationalCycleOpenRow(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const openedAt = requireString(payload.openedAt, "cierres_operativos.openedAt");
  const rawBranch = typeof payload.sucursalId === "string" && payload.sucursalId.trim()
    ? payload.sucursalId.trim()
    : (typeof payload.branchId === "string" && payload.branchId.trim() ? payload.branchId.trim() : operation.branchId);
  const branchId = toRemoteBranchId(rawBranch);
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: branchId,
    business_day: requireString(payload.businessDay, "cierres_operativos.businessDay"),
    cycle_number: requireNumber(payload.cycleNumber, "cierres_operativos.cycleNumber"),
    efectivo_inicial: requireNumber(payload.openingCash, "cierres_operativos.openingCash"),
    opened_at: openedAt,
    created_at: openedAt,
    closed_at: null,
  };
}

/** UPDATE patch (id is the filter, never in the SET) for close/print. */
function mapOperationalCyclePatch(payload: Record<string, unknown>): Record<string, unknown> {
  if (payload.type === "orders.cycle.close") {
    return { closed_at: requireString(payload.closedAt, "cierres_operativos.closedAt") };
  }
  return { printed_at: requireString(payload.printedAt, "cierres_operativos.printedAt") };
}

function mapCustomerPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    name: requireString(payload.name, "customers.name"),
    phone: payload.phone ? String(payload.phone) : null,
    email: payload.email ? String(payload.email) : null,
    document_id: payload.documentId ? String(payload.documentId) : null,
    address: payload.address ? String(payload.address) : null,
    notes: payload.notes ? String(payload.notes) : null,
    updated_at: payload.updatedAt ? String(payload.updatedAt) : new Date().toISOString(),
  };
}

// platos.id is a client-chosen plain integer (no cloud serial/identity), so the
// negative temp id created on the desktop is permanent on both sides forever —
// there is no id reconciliation step. The local TEXT primary key is coerced back
// to a number here because the cloud column is a plain integer.
function mapPlatoPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: Number(operation.rowId),
    tenant_id: operation.tenantId,
    sucursal_id: requireString(payload.sucursalId, "platos.sucursalId"),
    nombre: requireString(payload.nombre, "platos.nombre"),
    precio: requireNumber(payload.precio, "platos.precio"),
    categoria: requireString(payload.categoria, "platos.categoria"),
    disponible: coerceBoolean(payload.disponible, "platos.disponible"),
    va_a_cocina: coerceBoolean(payload.va_a_cocina, "platos.va_a_cocina"),
  is_extra: coerceBoolean(payload.is_extra ?? payload.isExtra ?? false, "platos.is_extra"),
};
}

function mapMenuCategoryPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    nombre: requireString(payload.nombre, "menu_categories.nombre"),
    color: payload.color ? String(payload.color) : null,
    sort_order: typeof payload.sortOrder === "number" ? payload.sortOrder : null,
    sucursal_id: requireString(payload.sucursalId, "menu_categories.sucursalId"),
  };
}

function mapModifierGroupPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    nombre: requireString(payload.nombre, "modifier_groups.nombre"),
    obligatorio: coerceBoolean(payload.obligatorio ?? false, "modifier_groups.obligatorio"),
    min_select: coerceNumber(payload.min_select ?? payload.minSelect ?? 0, "modifier_groups.min_select"),
    max_select: coerceNumber(payload.max_select ?? payload.maxSelect ?? 1, "modifier_groups.max_select"),
    sort_order: coerceNumber(payload.sort_order ?? payload.sortOrder ?? 0, "modifier_groups.sort_order"),
    activo: coerceBoolean(payload.activo ?? true, "modifier_groups.activo"),
  };
}

function mapModifierOptionPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    group_id: requireString(payload.group_id ?? payload.groupId, "modifier_options.group_id"),
    nombre: requireString(payload.nombre, "modifier_options.nombre"),
    precio_extra: coerceNumber(payload.precio_extra ?? payload.precioExtra ?? 0, "modifier_options.precio_extra"),
    max_cantidad: coerceNumber(payload.max_cantidad ?? payload.maxCantidad ?? 1, "modifier_options.max_cantidad"),
    disponible: coerceBoolean(payload.disponible ?? true, "modifier_options.disponible"),
    sort_order: coerceNumber(payload.sort_order ?? payload.sortOrder ?? 0, "modifier_options.sort_order"),
  };
}

function mapPlatoModifierGroupPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    plato_id: coerceNumber(payload.plato_id ?? payload.platoId, "plato_modifier_groups.plato_id"),
    group_id: requireString(payload.group_id ?? payload.groupId, "plato_modifier_groups.group_id"),
    sort_order: coerceNumber(payload.sort_order ?? payload.sortOrder ?? 0, "plato_modifier_groups.sort_order"),
  };
}

function mapModifierOptionRecipePayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const rawUnit = payload.unidad;
  const unidad = rawUnit != null && String(rawUnit).trim() !== "" ? String(rawUnit) : null;
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    option_id: requireString(payload.option_id ?? payload.optionId, "modifier_option_recetas.option_id"),
    insumo_id: requireString(payload.insumo_id ?? payload.insumoId, "modifier_option_recetas.insumo_id"),
    cantidad: coerceNumber(payload.cantidad, "modifier_option_recetas.cantidad"),
    unidad,
  };
}

// The receivables outbox rows carry the ReceivablesCommand (camelCase), not a
// table row. monto_pagado/estado on cuentas_cobrar are cloud-derived by the
// cxc_pagos trigger, so a create only sends the debt's fixed fields and every
// payment is an independent cxc_pagos upsert — order- and device-independent.
function mapReceivablePayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const dueDate = typeof payload.dueDate === "string" && payload.dueDate.trim()
    ? payload.dueDate
    : defaultDueDate(payload.fechaEmision);
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: resolveRemoteBranchId(operation, payload),
    factura_id: payload.facturaId ? String(payload.facturaId) : null,
    customer_id: requireString(payload.customerId, "cuentas_cobrar.customerId"),
    monto_total: requireNumber(payload.totalAmount, "cuentas_cobrar.totalAmount"),
    fecha_vencimiento: dueDate,
    ...(payload.fechaEmision ? { fecha_emision: String(payload.fechaEmision) } : {}),
    ...(payload.observacion ? { observacion: String(payload.observacion) } : {}),
  };
}

function mapReceivablePaymentPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: resolveRemoteBranchId(operation, payload),
    cuenta_cobrar_id: requireString(payload.receivableId, "cxc_pagos.receivableId"),
    monto: requireNumber(payload.amount, "cxc_pagos.amount"),
    metodo_pago: requireString(payload.paymentMethod, "cxc_pagos.paymentMethod"),
    ...(payload.fechaPago ? { fecha_pago: String(payload.fechaPago) } : {}),
    ...(payload.notas ? { notas: String(payload.notas) } : {}),
    ...(payload.cycleId ? { cycle_id: String(payload.cycleId) } : {}),
    ...(payload.usuarioId ? { created_by_auth_user_id: String(payload.usuarioId) } : {}),
  };
}

// Payables mirror of the receivables mappers. cuentas_pagar.monto_pagado/estado
// are cloud-derived by the cxp_pagos trigger, so create sends only fixed fields.
function mapPayablePayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const dueDate = typeof payload.dueDate === "string" && payload.dueDate.trim()
    ? payload.dueDate
    : defaultDueDate(payload.fechaEmision);
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: resolveRemoteBranchId(operation, payload),
    compra_id: payload.compraId ? String(payload.compraId) : null,
    proveedor_id: requireString(payload.supplierId, "cuentas_pagar.supplierId"),
    monto_total: requireNumber(payload.totalAmount, "cuentas_pagar.totalAmount"),
    fecha_vencimiento: dueDate,
    ...(payload.fechaEmision ? { fecha_emision: String(payload.fechaEmision) } : {}),
    ...(payload.observacion ? { observacion: String(payload.observacion) } : {}),
  };
}

function mapPayablePaymentPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: resolveRemoteBranchId(operation, payload),
    cuenta_pagar_id: requireString(payload.payableId, "cxp_pagos.payableId"),
    monto: requireNumber(payload.amount, "cxp_pagos.amount"),
    metodo_pago: requireString(payload.paymentMethod, "cxp_pagos.paymentMethod"),
    ...(payload.fechaPago ? { fecha_pago: String(payload.fechaPago) } : {}),
    ...(payload.notas ? { notas: String(payload.notas) } : {}),
    ...(payload.cycleId ? { cycle_id: String(payload.cycleId) } : {}),
    ...(payload.usuarioId ? { created_by_auth_user_id: String(payload.usuarioId) } : {}),
  };
}

// The main process writes with branchId "main-process-default", a local-only
// sentinel that is not a UUID. The renderer's real sucursal travels in the
// payload, so it wins; the sentinel is never sent to the cloud (null instead).
export function resolveRemoteBranchId(operation: DurableOperation, payload: Record<string, unknown>): string | null {
  const candidates = [payload.sucursal_id, payload.sucursalId, operation.branchId];
  for (const candidate of candidates) {
    const branchId = toRemoteBranchId(candidate);
    if (branchId) return branchId;
  }
  return null;
}

function defaultDueDate(fechaEmision: unknown): string {
  const base = typeof fechaEmision === "string" && fechaEmision.trim() ? new Date(fechaEmision) : new Date();
  const d = Number.isNaN(base.getTime()) ? new Date() : base;
  d.setDate(d.getDate() + 30);
  return d.toISOString();
}

function mapCompraPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const sucursalId = resolveRemoteBranchId(operation, payload);
  const proveedorId = payload.proveedor_id ?? payload.proveedorId ?? payload.supplierId;
  const numeroFactura = payload.numero_factura ?? payload.numeroFactura;
  const tipoPago = payload.tipo_pago ?? payload.tipoPago ?? "contado";
  const metodoPago = payload.metodo_pago ?? payload.metodoPago ?? payload.payment_method ?? payload.paymentMethod ?? null;
  const rawTotal = payload.total ?? (typeof payload.quantity === "number" && typeof payload.unitCost === "number" ? payload.quantity * payload.unitCost : 0);
  const total = Number(rawTotal) || 0;
  const montoPagado = payload.monto_pagado ?? payload.montoPagado ?? (tipoPago === "contado" ? total : 0);
  const fechaCompra = payload.fecha_compra ?? payload.fechaCompra ?? new Date().toISOString();
  const estado = payload.estado ?? "completada";
  const observacion = payload.observacion ?? null;
  const usuarioId = payload.usuario_id ?? payload.usuarioId ?? null;
  const cycleId = payload.cycle_id ?? payload.cycleId ?? null;

  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    ...(sucursalId ? { sucursal_id: sucursalId } : {}),
    ...(proveedorId ? { proveedor_id: String(proveedorId) } : {}),
    ...(numeroFactura ? { numero_factura: String(numeroFactura) } : {}),
    tipo_pago: String(tipoPago),
    ...(metodoPago ? { metodo_pago: String(metodoPago) } : {}),
    monto_pagado: Number(montoPagado) || 0,
    fecha_compra: String(fechaCompra),
    total,
    estado: String(estado),
    ...(observacion ? { observacion: String(observacion) } : {}),
    ...(usuarioId ? { usuario_id: String(usuarioId) } : {}),
    ...(cycleId ? { cycle_id: String(cycleId) } : {}),
  };
}

function mapCompraDetallePayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const compraId = payload.compra_id ?? payload.compraId;
  const productoId = payload.producto_id ?? payload.productoId ?? payload.inventory_product_id ?? payload.inventoryProductId;
  const cantidad = payload.cantidad ?? payload.quantity ?? 0;
  const costoUnitario = payload.costo_unitario ?? payload.costoUnitario ?? payload.unit_cost ?? payload.unitCost ?? 0;
  const total = payload.total ?? payload.subtotal ?? (Number(cantidad) * Number(costoUnitario)) ?? 0;

  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    compra_id: requireString(compraId, "compra_detalles.compra_id"),
    producto_id: requireString(productoId, "compra_detalles.producto_id"),
    cantidad: Number(cantidad) || 0,
    costo_unitario: Number(costoUnitario) || 0,
    total: Number(total) || 0,
  };
}

function mapCompraFiscalPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const compraId = payload.compra_id ?? payload.compraId;
  const rncCedula = payload.rnc_cedula ?? payload.rncCedula ?? "";
  const tipoIdentificacion = payload.tipo_identificacion ?? payload.tipoIdentificacion ?? (String(rncCedula).length === 9 ? "1" : "2");
  const tipoBienServicio = payload.tipo_bien_servicio ?? payload.tipoBienServicio ?? "09";
  const ncf = payload.ncf ?? "";
  const ncfModificado = payload.ncf_modificado ?? payload.ncfModificado ?? null;
  const fechaComprobante = payload.fecha_comprobante ?? payload.fechaComprobante ?? new Date().toISOString().slice(0, 10);
  const fechaPago = payload.fecha_pago ?? payload.fechaPago ?? null;
  let montoServicios = Number(payload.monto_servicios ?? payload.montoServicios) || 0;
  let montoBienes = Number(payload.monto_bienes ?? payload.montoBienes) || 0;
  const rawTotal = Number(payload.total_facturado ?? payload.totalFacturado) || 0;

  if (rawTotal > 0 && (montoServicios + montoBienes) !== rawTotal) {
    if (montoServicios > 0 && montoBienes === 0) {
      if (rawTotal >= montoServicios) {
        montoBienes = rawTotal - montoServicios;
      } else {
        montoServicios = rawTotal;
      }
    } else {
      montoBienes = rawTotal - montoServicios;
    }
  }
  const totalFacturado = montoServicios + montoBienes;
  const itbisFacturado = payload.itbis_facturado ?? payload.itbisFacturado ?? 0;
  const itbisRetenido = payload.itbis_retenido ?? payload.itbisRetenido ?? 0;
  const formaPago = payload.forma_pago ?? payload.formaPago ?? "01";

  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    compra_id: requireString(compraId, "compra_fiscal.compra_id"),
    rnc_cedula: String(rncCedula),
    tipo_identificacion: String(tipoIdentificacion),
    tipo_bien_servicio: String(tipoBienServicio),
    ncf: String(ncf),
    ncf_modificado: ncfModificado ? String(ncfModificado) : null,
    fecha_comprobante: String(fechaComprobante),
    fecha_pago: fechaPago ? String(fechaPago) : null,
    monto_servicios: montoServicios,
    monto_bienes: montoBienes,
    total_facturado: totalFacturado,
    itbis_facturado: Number(itbisFacturado) || 0,
    itbis_retenido: Number(itbisRetenido) || 0,
    itbis_proporcionalidad: Number(payload.itbis_proporcionalidad ?? payload.itbisProporcionalidad) || 0,
    itbis_costo: Number(payload.itbis_costo ?? payload.itbisCosto ?? itbisFacturado) || 0,
    itbis_adelantar: Number(payload.itbis_adelantar ?? payload.itbisAdelantar) || 0,
    itbis_percibido: Number(payload.itbis_percibido ?? payload.itbisPercibido) || 0,
    tipo_retencion_isr: (payload.tipo_retencion_isr ?? payload.tipoRetencionIsr) ? String(payload.tipo_retencion_isr ?? payload.tipoRetencionIsr) : null,
    retencion_isr: Number(payload.retencion_isr ?? payload.retencionIsr) || 0,
    isr_percibido: Number(payload.isr_percibido ?? payload.isrPercibido) || 0,
    impuesto_selectivo: Number(payload.impuesto_selectivo ?? payload.impuestoSelectivo) || 0,
    otros_impuestos: Number(payload.otros_impuestos ?? payload.otrosImpuestos) || 0,
    propina_legal: Number(payload.propina_legal ?? payload.propinaLegal) || 0,
    forma_pago: String(formaPago),
  };
}

function mapInventarioMovimientoPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const productoId = payload.producto_id ?? payload.productoId ?? payload.inventory_product_id ?? payload.inventoryProductId;
  const tipo = payload.tipo ?? payload.movement_type ?? "entrada";
  const cantidad = payload.cantidad ?? payload.quantity ?? 0;
  const stockAntes = payload.stock_antes ?? payload.stockAntes ?? 0;
  const stockDespues = payload.stock_despues ?? payload.stockDespues ?? cantidad;
  const costoUnitario = payload.costo_unitario ?? payload.unit_cost ?? payload.unitCost ?? 0;
  const motivo = payload.motivo ?? payload.reason ?? "Ingreso por compra";
  const referencia = payload.referencia ?? payload.reference ?? null;
  const fecha = payload.fecha ?? payload.created_at ?? new Date().toISOString();
  const usuarioId = payload.usuario_id ?? payload.usuarioId ?? null;
  const sucursalId = resolveRemoteBranchId(operation, payload);

  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    ...(sucursalId ? { sucursal_id: sucursalId } : {}),
    producto_id: requireString(productoId, "inventario_movimientos.producto_id"),
    tipo: String(tipo) === "purchase_receipt" ? "entrada" : String(tipo),
    cantidad: Number(cantidad) || 0,
    stock_antes: Number(stockAntes) || 0,
    stock_despues: Number(stockDespues) || 0,
    costo_unitario: Number(costoUnitario) || 0,
    ...(motivo ? { motivo: String(motivo) } : {}),
    ...(referencia ? { referencia: String(referencia) } : {}),
    fecha: String(fecha),
    ...(usuarioId ? { usuario_id: String(usuarioId) } : {}),
  };
}

function mapInventoryProductStockPayload(_operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const stock = Number(payload.stock_actual);
  if (!Number.isFinite(stock)) throw new Error("productos_inventario.stock_actual must be a finite number");
  return {
    stock_actual: stock,
    updated_at: payload.updated_at ? String(payload.updated_at) : new Date().toISOString(),
  };
}

function mapProveedorPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const nombre = payload.nombre ?? payload.name ?? "Proveedor";
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    nombre: String(nombre),
    ...(payload.rnc ? { rnc: String(payload.rnc) } : {}),
    ...(payload.telefono ? { telefono: String(payload.telefono) } : {}),
    ...(payload.email ? { email: String(payload.email) } : {}),
    ...(payload.direccion ? { direccion: String(payload.direccion) } : {}),
    activo: payload.activo !== undefined ? Boolean(payload.activo) : true,
  };
}

function mapPayrollExpenseTable(operation: DurableOperation):
  | { ok: true; remoteTable: string }
  | { ok: false; error: Record<string, unknown> & { reason: string; retryable: false } } {
  const payload = operation.payload;
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: permanentReason("Missing payload for payroll gasto sync", "missing_payload", operation.tableName) };
  }
  if (payload.expenseType !== "payroll") {
    return { ok: false, error: permanentReason("Only payroll-tagged gastos rows are eligible for payroll sync", "unsupported_payload", operation.tableName) };
  }
  return { ok: true, remoteTable: "gastos" };
}

function buildAdjustmentReason(payload: Record<string, unknown>): string {
  const type = typeof payload.type === "string" ? payload.type.trim() : "";
  const note = typeof payload.note === "string" ? payload.note.trim() : "";
  return [type, note].filter(Boolean).join(": ") || type || note || "Ajuste de nómina";
}

function mapFrequency(value: string, tableName: string): string {
  if (value === "monthly") return "mensual";
  if (value === "biweekly") return "quincenal";
  if (value === "weekly") return "semanal";
  unsupportedValue(`${tableName}.frequency`, value);
}

export function isCycleNumberConflict(error: MutationError): boolean {
  const code = error.code ?? "";
  const is23505 =
    code === "23505" ||
    error.message.toLowerCase().includes("duplicate key");
  if (!is23505) return false;

  const rawText = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();

  const isIdConflict =
    rawText.includes("cierres_operativos_pkey") ||
    rawText.includes("key (id)=") ||
    rawText.includes("primary key") ||
    rawText.includes("id_pkey");
  if (isIdConflict) return false;

  return (
    rawText.includes("cierres_operativos_unique_cycle") ||
    rawText.includes("cycle_number")
  );
}

export function classifyRemoteError(error: MutationError, tableName: string, operation: "upsert" | "update" | "delete"): PushResponse {
  const code = error.code ?? "unknown";
  const message = error.message;

  if (code === "23505" || message.toLowerCase().includes("duplicate key") || message.toLowerCase().includes("already exists")) {
    // upsert(id) already handles a retry of the same ID. Any remaining unique
    // violation may refer to another row and is not an acknowledgement.
    return { conflict: { reason: `Remote ${operation} conflict for ${tableName}: ${message}` } };
  }

  if (
    tableName === "cierres_operativos" &&
    message.toLowerCase().includes("ya existe un ciclo operativo abierto")
  ) {
    return { conflict: { reason: `Remote ${operation} conflict for ${tableName}: ${message}` } };
  }

  if (isPermanentRemoteError(code)) {
    return {
      permanent: permanentReason(`Remote ${operation} rejected for ${tableName}: ${message}`, "remote_structural_error", tableName, { code }),
    };
  }

  throw new Error(`${capitalize(operation)} failed: ${message}`);
}

function isPermanentRemoteError(code: string): boolean {
  return code === "23502" || code.startsWith("22") || (code.startsWith("42") && code !== "42501") || code === "PGRST204";
}

function permanentReason(reason: string, category: string, tableName: string, extra: Record<string, unknown> = {}): Record<string, unknown> & { reason: string; retryable: false } {
  return {
    reason,
    category,
    tableName,
    retryable: false,
    ...extra,
  };
}

function requireString(value: unknown, field: string, options?: { fallback?: string }): string {
  if (typeof value === "string" && value.trim()) {
    return value.trim();
  }
  if (options && Object.prototype.hasOwnProperty.call(options, "fallback") && typeof options.fallback === "string" && options.fallback.trim()) {
    return options.fallback.trim();
  }
  unsupportedValue(field, value);
}

function requireNumber(value: unknown, field: string): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  unsupportedValue(field, value);
}

function coerceNumber(value: unknown, field: string): number {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  unsupportedValue(field, value);
}

function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value === "boolean") {
    return value;
  }
  unsupportedValue(field, value);
}

// Accepts a real boolean or the 0/1 SQLite INTEGER encoding of one.
function coerceBoolean(value: unknown, field: string): boolean {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === 0) return value === 1;
  unsupportedValue(field, value);
}

function centsToAmount(amountCents: number): number {
  return Number((amountCents / 100).toFixed(2));
}

function mapExpensePaymentMethod(value: string): string {
  return value === "cash" ? "efectivo" : value;
}

function unsupportedValue(field: string, value: unknown): never {
  throw new Error(`Unsupported payroll sync payload field ${field}: ${JSON.stringify(value)}`);
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

/** Partial facturas update: only the editable header columns, never items or amounts. */
const FACTURA_HEADER_UPDATE_FIELDS = ["ncf", "ncf_tipo", "cliente_nombre", "cliente_rnc", "notas", "updated_at"] as const;
function mapFacturaHeaderUpdatePayload(payload: Record<string, unknown>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const key of FACTURA_HEADER_UPDATE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(payload, key)) {
      const value = payload[key];
      row[key] = value == null || String(value).length === 0 ? null : String(value);
    }
  }
  return row;
}

function mapFacturaPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown): string | null => (v != null && String(v).length > 0 ? String(v) : null);
  const num = (v: unknown): number | null => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  let items = payload.items;
  if (typeof items === "string") {
    try {
      items = JSON.parse(items);
    } catch {
      items = [];
    }
  }
  if (!Array.isArray(items)) items = [];

  const row: Record<string, unknown> = {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: str(payload.sucursal_id) ?? str(payload.sucursalId),
    numero_factura: num(payload.numero_factura) ?? num(payload.numeroFactura),
    mesa_numero: num(payload.mesa_numero) ?? num(payload.mesaNumero) ?? 0,
    cliente_nombre: str(payload.cliente_nombre) ?? str(payload.clienteNombre),
    metodo_pago: str(payload.metodo_pago) ?? str(payload.metodoPago) ?? "efectivo",
    estado: str(payload.estado) ?? "pagada",
    subtotal: num(payload.subtotal) ?? 0,
    itbis: num(payload.itbis) ?? 0,
    propina: num(payload.propina) ?? 0,
    total: num(payload.total) ?? 0,
    moneda: str(payload.moneda) ?? "DOP",
    items,
    notas: str(payload.notas),
    created_at: str(payload.created_at) ?? new Date().toISOString(),
    updated_at: str(payload.updated_at) ?? new Date().toISOString(),
    pagada_at: str(payload.pagada_at),
  };
  if (payload.ncf) row.ncf = str(payload.ncf);
  if (payload.ncf_tipo || payload.ncfTipo) row.ncf_tipo = str(payload.ncf_tipo ?? payload.ncfTipo);
  if (payload.cliente_rnc || payload.clienteRnc) row.cliente_rnc = str(payload.cliente_rnc ?? payload.clienteRnc);
  if (payload.fiscal_mode || payload.fiscalMode) row.fiscal_mode = str(payload.fiscal_mode ?? payload.fiscalMode);
  if (payload.fiscal_status || payload.fiscalStatus) row.fiscal_status = str(payload.fiscal_status ?? payload.fiscalStatus);
  if (payload.fiscal_document_id || payload.fiscalDocumentId) row.fiscal_document_id = str(payload.fiscal_document_id ?? payload.fiscalDocumentId);
  return row;
}

const ECF_DOCUMENTS_CLOUD_COLUMNS = [
  "id",
  "tenant_id",
  "factura_id",
  "certificate_metadata_id",
  "ecf_type",
  "status",
  "dgii_track_id",
  "dgii_status_code",
  "dgii_status_message",
  "xml_hash",
  "signed_xml_storage_key",
  "submitted_at",
  "accepted_at",
  "rejected_at",
  "last_error",
  "created_at",
  "updated_at",
  "batch_id",
  "rejection_scope",
  "rfce_threshold_used",
] as const;

function mapEcfDocumentPayload(operation: DurableOperation, rawPayload: Record<string, unknown>): Record<string, unknown> {
  const { payload: translated } = buildEcfDocumentPayloadForServer(rawPayload);
  const ecfType = translated.ecf_type ?? translated.document_type ?? null;
  const row: Record<string, unknown> = {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    factura_id: String(translated.factura_id),
    status: String(translated.status ?? "queued"),
  };
  if (ecfType != null) {
    row.ecf_type = String(ecfType);
  }
  for (const col of ECF_DOCUMENTS_CLOUD_COLUMNS) {
    if (col in row) continue;
    if (col in translated && translated[col] !== undefined) {
      row[col] = translated[col];
    }
  }
  return row;
}

/**
 * Maps incoming cloud ecf_documents rows to local pull changes.
 * The server's `status` represents DGII processing outcomes and must be mirrored
 * to `dgii_status` rather than local `status` (docs/fiscal-status-truths.md).
 */
function mapEcfDocumentPullPayload(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(row.id),
    tenant_id: String(row.tenant_id),
    factura_id: row.factura_id ? String(row.factura_id) : null,
    ecf_type: row.ecf_type ?? row.document_type ?? null,
    dgii_status: row.status ? String(row.status) : null,
    dgii_track_id: row.dgii_track_id ? String(row.dgii_track_id) : null,
    dgii_status_message: row.dgii_status_message ? String(row.dgii_status_message) : null,
    dgii_security_code: row.dgii_security_code ? String(row.dgii_security_code) : null,
    submitted_at: row.submitted_at ? String(row.submitted_at) : null,
    accepted_at: row.accepted_at ? String(row.accepted_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  };
}

const FISCAL_OUTBOX_CLOUD_COLUMNS = [
  "id",
  "tenant_id",
  "ecf_document_id",
  "factura_id",
  "operation",
  "status",
  "attempts",
  "next_attempt_at",
  "locked_at",
  "locked_by",
  "idempotency_key",
  "error_message",
  "created_at",
  "updated_at",
] as const;

function mapFiscalOutboxPayload(operation: DurableOperation, rawPayload: Record<string, unknown>): Record<string, unknown> {
  const { payload: translated } = buildFiscalOutboxPayloadForServer(rawPayload);
  const operationKind = String(translated.operation ?? "submit");
  const row: Record<string, unknown> = {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    ecf_document_id: String(translated.ecf_document_id),
    factura_id: String(translated.factura_id),
    operation: operationKind,
    status: String(translated.status ?? "queued"),
    attempts: Number(translated.attempts ?? 0),
    idempotency_key: String(translated.idempotency_key ?? `${operation.tenantId}:${translated.factura_id}:${operationKind}`),
  };
  for (const col of FISCAL_OUTBOX_CLOUD_COLUMNS) {
    if (col in row) continue;
    if (col in translated && translated[col] !== undefined) {
      row[col] = translated[col];
    }
  }
  return row;
}

function mapMesasEstadoPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown) => (v != null && String(v).length > 0 ? String(v) : null);
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const tableId = num(operation.rowId) ?? num(payload.id) ?? num(payload.table_number) ?? num(payload.tableNumber);
  if (tableId == null) {
    throw new Error("Invalid mesa id: expected integer table number");
  }
  const rawState = typeof payload.state === "string" ? payload.state : (typeof payload.estado === "string" ? payload.estado : "");
  const estadoStr = (rawState === "occupied" || rawState === "ocupada") ? "ocupada" : "libre";
  const rawBranch = str(payload.sucursal_id) ?? str(payload.sucursalId);
  const branchId = toRemoteBranchId(rawBranch);
  return {
    id: tableId,
    tenant_id: operation.tenantId,
    sucursal_id: branchId,
    estado: estadoStr,
    updated_at: str(payload.updated_at) ?? new Date().toISOString(),
    ...(payload.fusionada !== undefined ? { fusionada: Boolean(payload.fusionada) } : {}),
    ...(payload.fusion_padre_id !== undefined ? { fusion_padre_id: num(payload.fusion_padre_id) } : {}),
    ...(payload.span_filas !== undefined ? { span_filas: num(payload.span_filas) ?? 1 } : {}),
    ...(payload.span_columnas !== undefined ? { span_columnas: num(payload.span_columnas) ?? 1 } : {}),
  };
}

function mapCocinaEstadoPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown) => (v != null && String(v).length > 0 ? String(v) : null);
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: str(payload.sucursal_id) ?? str(payload.sucursalId),
    is_open: payload.is_open === 1 || payload.is_open === true || payload.isOpen === true,
  };
}

function mapComandaPayload(operation: DurableOperation, payload: Record<string, unknown>): Record<string, unknown> {
  const str = (v: unknown) => (v != null && String(v).length > 0 ? String(v) : null);
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  let items = payload.items;
  if (typeof items === "string") {
    try {
      items = JSON.parse(items);
    } catch {
      items = [];
    }
  }
  if (!Array.isArray(items)) items = [];
  return {
    id: operation.rowId,
    tenant_id: operation.tenantId,
    sucursal_id: str(payload.sucursal_id) ?? str(payload.sucursalId),
    numero_comanda: num(payload.numero_comanda) ?? num(payload.numeroComanda) ?? 1,
    mesa_id: str(payload.mesa_id) ?? str(payload.mesaId),
    mesa_numero: num(payload.mesa_numero) ?? num(payload.mesaNumero),
    estado: str(payload.estado) ?? "pendiente",
    items,
    notas: str(payload.notas),
    creado_por: str(payload.creado_por) ?? str(payload.creadoPor),
    created_at: str(payload.created_at) ?? new Date().toISOString(),
    updated_at: str(payload.updated_at) ?? new Date().toISOString(),
  };
}

function mapConsumoPayload(operation: DurableOperation, payload: Record<string, unknown>): { payload: Record<string, unknown>; isPartial: boolean } {
  const str = (v: unknown) => (v != null && String(v).length > 0 ? String(v) : null);
  const num = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const rawBranch = str(payload.sucursal_id) ?? str(payload.sucursalId);
  const branchId = toRemoteBranchId(rawBranch);

  const platoId = num(payload.plato_id) ?? num(payload.platoId);
  const isPartial = operation.op === "update" || (payload.nombre == null && payload.name == null && (platoId == null || platoId === 0));

  if (isPartial) {
    const patch: Record<string, unknown> = {
      updated_at: str(payload.updated_at) ?? new Date().toISOString(),
    };
    if (payload.estado != null) patch.estado = String(payload.estado);
    if (payload.factura_id != null || payload.facturaId != null) {
      patch.factura_id = str(payload.factura_id) ?? str(payload.facturaId);
    }
    if (payload.mesa_numero != null || payload.mesaNumero != null) {
      patch.mesa_numero = num(payload.mesa_numero) ?? num(payload.mesaNumero);
    }
    if (branchId) patch.sucursal_id = branchId;
    if (payload.cantidad != null || payload.quantity != null) {
      patch.cantidad = num(payload.cantidad) ?? num(payload.quantity);
    }
    if (payload.precio_unitario != null || payload.precioUnitario != null || payload.unit_price != null) {
      patch.precio_unitario = num(payload.precio_unitario) ?? num(payload.precioUnitario) ?? num(payload.unit_price);
    }
    if (payload.subtotal != null) patch.subtotal = num(payload.subtotal);
    if (platoId != null && platoId !== 0) patch.plato_id = platoId;
    if ("opciones" in payload) patch.opciones = parseConsumoOpciones(payload.opciones);
    return { payload: patch, isPartial: true };
  }

  return {
    payload: {
      id: operation.rowId,
      tenant_id: operation.tenantId,
      sucursal_id: branchId,
      comanda_id: str(payload.comanda_id) ?? str(payload.comandaId),
      plato_id: platoId ?? 0,
      nombre: str(payload.nombre) ?? str(payload.name) ?? "Item",
      cantidad: num(payload.cantidad) ?? num(payload.quantity) ?? 1,
      precio_unitario: num(payload.precio_unitario) ?? num(payload.precioUnitario) ?? num(payload.unit_price) ?? 0,
      subtotal: num(payload.subtotal) ?? 0,
      tipo: str(payload.tipo) ?? "plato",
      estado: str(payload.estado) ?? "pendiente",
      factura_id: str(payload.factura_id) ?? str(payload.facturaId),
      mesa_numero: num(payload.mesa_numero) ?? num(payload.mesaNumero),
      opciones: parseConsumoOpciones(payload.opciones),
      created_by_auth_user_id: str(payload.created_by_auth_user_id) ?? str(payload.createdByAuthUserId),
      created_at: str(payload.created_at) ?? new Date().toISOString(),
      updated_at: str(payload.updated_at) ?? new Date().toISOString(),
    },
    isPartial: false,
  };
}

