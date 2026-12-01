/**
 * Single source of truth for cloud→local pull (download) tables — shape only.
 *
 * Every table downloaded from Supabase into the local SQLite mirror is declared
 * here exactly once. This module intentionally holds no persistence logic: the
 * cloud-transport client reads {@link remoteTable}/{@link child} to fetch rows,
 * and the local store maps {@link localTable} to its own applier. Keeping apply
 * functions out of here preserves the transport↔persistence boundary so the
 * sync client never imports the DB layer.
 *
 * Adding a table to the download path is one entry here plus its applier in the
 * store, instead of edits scattered across the client's pull list, the store's
 * pullable set, its apply dispatch, and its delete-reconciliation loop.
 */
export interface SyncPullTable {
  /** Cloud (Supabase) table name. */
  remoteTable: string;
  /** Local SQLite table name. */
  localTable: string;
  /** True when the cloud table has no direct tenant_id and is scoped via a parent join. */
  child: boolean;
  /** True when absent-from-snapshot rows should be reconciled as remote hard deletes. */
  deletable: boolean;
  /** Column scoping the table to the tenant; defaults to `tenant_id` (`id` for the tenants table itself). */
  scopeColumn?: "tenant_id" | "id";
}

export const SYNC_PULL_TABLES: readonly SyncPullTable[] = [
  // Branches first: other tables reference sucursales. Never hard-deleted via
  // pull (FK parent of nearly everything); absent rows are un-flagged instead.
  { remoteTable: "sucursales", localTable: "sucursales", child: false, deletable: false },
  // The current tenant's own row (billing, NCF sequences, print headers) so the
  // POS can bill offline. Scoped by id; never deleted (FK root of everything).
  { remoteTable: "tenants", localTable: "tenants", child: false, deletable: false, scopeColumn: "id" },
  { remoteTable: "nomina_empleados", localTable: "payroll_employees", child: false, deletable: true },
  { remoteTable: "nomina_pagos", localTable: "payroll_payments", child: true, deletable: true },
  { remoteTable: "nomina_ajustes", localTable: "payroll_cloud_adjustments", child: true, deletable: true },
  { remoteTable: "gasto_categorias", localTable: "gasto_categorias", child: false, deletable: true },
  { remoteTable: "gastos", localTable: "gastos", child: false, deletable: true },
  { remoteTable: "customers", localTable: "customers", child: false, deletable: true },
  // Operational cycles download for analytics grouping. Never hard-deleted via
  // pull: a cycle absent from a snapshot page must survive locally.
  { remoteTable: "cierres_operativos", localTable: "cierres_operativos", child: false, deletable: false },
  // Invoices download for analytics (ventas) and the local-first invoice list.
  // Not hard-deleted via pull: invoice deletion is audited, never a silent
  // snapshot-absence removal.
  { remoteTable: "facturas", localTable: "facturas", child: false, deletable: false },
  // e-CF mirror: DGII processing outcomes (status, track ID, security code)
  // download into separate nullable columns on local ecf_documents rows.
  // Never hard-deleted via pull. Follows facturas for FK resolution.
  { remoteTable: "ecf_documents", localTable: "ecf_documents", child: false, deletable: false },
  // Purchases download for the compras module and finance analytics.
  // Reconciles remote deletions when a purchase is cancelled or deleted in web.
  { remoteTable: "compras", localTable: "compras", child: false, deletable: true },
  // Fiscal (606) headers download so a SQLite-only fiscal edit has a local row.
  // MUST follow compras: the local FK requires the parent purchase first.
  { remoteTable: "compra_fiscal", localTable: "compra_fiscal", child: false, deletable: true },
  // Accounts receivable/payable + their payments for the finance analytics
  // (por cobrar / por pagar). Accounts MUST precede their payments so the
  // payment foreign keys resolve within a single pull batch. Not hard-deleted
  // via pull. cloud monto_pagado is mapped to local monto_pendiente on apply.
  { remoteTable: "cuentas_cobrar", localTable: "cuentas_cobrar", child: false, deletable: false },
  { remoteTable: "cxc_pagos", localTable: "cxc_pagos", child: false, deletable: false },
  { remoteTable: "cuentas_pagar", localTable: "cuentas_pagar", child: false, deletable: false },
  { remoteTable: "cxp_pagos", localTable: "cxp_pagos", child: false, deletable: false },
  // Catálogo (menú) download for the carta/dashboard local-first read cutover.
  { remoteTable: "menu_categories", localTable: "menu_categories", child: false, deletable: true },
  { remoteTable: "platos", localTable: "platos", child: false, deletable: true },
  { remoteTable: "productos_inventario", localTable: "productos_inventario", child: false, deletable: true },
  { remoteTable: "recetas", localTable: "recetas", child: false, deletable: true },
  // Modifier groups, options, dish links, and option recipes (parents before children)
  { remoteTable: "modifier_groups", localTable: "modifier_groups", child: false, deletable: true },
  { remoteTable: "modifier_options", localTable: "modifier_options", child: false, deletable: true },
  { remoteTable: "plato_modifier_groups", localTable: "plato_modifier_groups", child: false, deletable: true },
  { remoteTable: "modifier_option_recetas", localTable: "modifier_option_recetas", child: false, deletable: true },
  // Salón y Cocina (mesas, cocina, comandas, consumos)
  { remoteTable: "mesas_estado", localTable: "mesas_estado", child: false, deletable: true },
  { remoteTable: "cocina_estado", localTable: "cocina_estado", child: false, deletable: true },
  { remoteTable: "comandas", localTable: "comandas", child: false, deletable: true },
  { remoteTable: "consumos", localTable: "consumos", child: false, deletable: true },
] as const;

/** Local table names whose cloud→local pull is implemented. */
export const SYNC_PULLABLE_LOCAL_TABLES: ReadonlySet<string> = new Set(SYNC_PULL_TABLES.map((table) => table.localTable));

/**
 * Delete-reconciliation order: children before parents so foreign keys never
 * block a legitimate remote hard delete. Declared explicitly to preserve the
 * exact historical order the store relied on; new deletable tables must be
 * inserted at the position that respects their foreign-key dependencies.
 */
export const SYNC_PULL_DELETE_ORDER: readonly string[] = [
  "consumos",
  "comandas",
  "mesas_estado",
  "cocina_estado",
  "compra_fiscal",
  "compras",
  "gastos",
  "payroll_cloud_adjustments",
  "payroll_payments",
  "payroll_employees",
  "gasto_categorias",
  "customers",
  "modifier_option_recetas",
  "plato_modifier_groups",
  "modifier_options",
  "modifier_groups",
  "recetas",
  "productos_inventario",
  "platos",
  "menu_categories",
];
