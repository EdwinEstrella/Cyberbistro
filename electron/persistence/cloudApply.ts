import type { DatabaseSync } from "node:sqlite";
import { deleteComandaWithReferences } from "./comandasCleanup";

/**
 * Transaction-free cloud→SQLite appliers shared by the pull path
 * (SQLitePayrollSyncStore.applyPull) and the legacy per-screen reconciliation
 * (TenantStore.syncCloud*). Callers own the surrounding transaction so a pull
 * batch can commit rows AND its cursor atomically.
 */

export function applyCloudExpenseCategoryRows(
  db: DatabaseSync,
  tenantId: string,
  categories: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO gasto_categorias (id, tenant_id, name, description, color, active)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      description = excluded.description,
      color = excluded.color,
      active = excluded.active
  `);
  for (const cat of categories) {
    if (!cat || typeof cat !== "object" || !cat.id) continue;
    if (hasPendingCloudWrite(db, tenantId, "gasto_categorias", String(cat.id))) continue;
    const name = String(cat.nombre ?? cat.name ?? "").trim();
    if (!name) continue;
    const active = (cat.activa ?? cat.active ?? true) ? 1 : 0;
    stmt.run(
      String(cat.id),
      tenantId,
      name,
      cat.descripcion ? String(cat.descripcion) : (cat.description ? String(cat.description) : null),
      cat.color ? String(cat.color) : "#ff906d",
      active,
    );
  }
}

export function applyCloudExpenseRows(
  db: DatabaseSync,
  tenantId: string,
  expenses: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)").run(defaultBranchId, tenantId, "Principal");
  const checkCompraStmt = db.prepare("SELECT 1 FROM compras WHERE id = ? AND tenant_id = ? AND sucursal_id = ?");
  const checkPayrollStmt = db.prepare("SELECT 1 FROM payroll_payments WHERE id = ? AND tenant_id = ?");
  const stmt = db.prepare(`
    INSERT INTO gastos (
      id, tenant_id, sucursal_id, category_id, cycle_id,
      compra_id, payroll_payment_id, expense_type, payment_method,
      amount, amount_cents, local_status, description, supplier, notes,
      expense_date, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'committed', ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      compra_id = excluded.compra_id,
      payroll_payment_id = excluded.payroll_payment_id,
      category_id = excluded.category_id,
      cycle_id = excluded.cycle_id,
      expense_type = excluded.expense_type,
      payment_method = excluded.payment_method,
      amount = excluded.amount,
      amount_cents = excluded.amount_cents,
      description = excluded.description,
      supplier = excluded.supplier,
      notes = excluded.notes,
      expense_date = excluded.expense_date,
      created_at = excluded.created_at
  `);
  for (const g of expenses) {
    if (!g || typeof g !== "object" || !g.id) continue;
    if (hasPendingCloudWrite(db, tenantId, "gastos", String(g.id))) continue;
    const branchId = typeof g.sucursal_id === "string" && g.sucursal_id.trim() ? g.sucursal_id.trim() : defaultBranchId;
    db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)").run(branchId, tenantId, "Principal");

    const categoryId = g.category_id ? String(g.category_id) : null;
    if (categoryId) {
      db.prepare("INSERT OR IGNORE INTO gasto_categorias (id, tenant_id, name, color, active) VALUES (?, ?, 'General', '#ff906d', 1)").run(categoryId, tenantId);
    }

    const rawAmount = Number(g.monto ?? g.amount ?? 0);
    const amount = Number.isFinite(rawAmount) && rawAmount >= 0 ? rawAmount : 0;
    const rawAmountCents = typeof g.amount_cents === "number" ? g.amount_cents : Math.round(amount * 100);
    const amountCents = Number.isFinite(rawAmountCents) && rawAmountCents >= 0 ? rawAmountCents : 0;
    const expenseType = typeof g.expense_type === "string" && ["operational", "purchase", "payroll"].includes(g.expense_type)
      ? g.expense_type
      : (g.compra_id ? "purchase" : (g.payroll_payment_id ? "payroll" : "operational"));
    const paymentMethod = typeof g.metodo_pago === "string" ? g.metodo_pago : (typeof g.payment_method === "string" ? g.payment_method : "cash");
    const description = g.descripcion ? String(g.descripcion) : (g.description ? String(g.description) : null);
    const supplier = g.proveedor ? String(g.proveedor) : (g.supplier ? String(g.supplier) : null);
    const notes = g.notas ? String(g.notas) : (g.notes ? String(g.notes) : null);
    const expenseDate = g.fecha_gasto ? String(g.fecha_gasto) : (g.expense_date ? String(g.expense_date) : new Date().toISOString());
    const createdAt = g.created_at ? String(g.created_at) : expenseDate;
    const cycleId = g.cycle_id ? String(g.cycle_id) : null;

    const hasValidCompra = g.compra_id
      ? Boolean(checkCompraStmt.get(String(g.compra_id), tenantId, branchId))
      : false;
    const compraId = hasValidCompra ? String(g.compra_id) : null;

    const hasValidPayrollPayment = g.payroll_payment_id
      ? Boolean(checkPayrollStmt.get(String(g.payroll_payment_id), tenantId))
      : false;
    const payrollPaymentId = hasValidPayrollPayment ? String(g.payroll_payment_id) : null;

    stmt.run(
      String(g.id),
      tenantId,
      branchId,
      categoryId,
      cycleId,
      compraId,
      payrollPaymentId,
      expenseType,
      paymentMethod,
      amount,
      amountCents,
      description,
      supplier,
      notes,
      expenseDate,
      createdAt,
    );
  }
}

export function applyCloudCustomerRows(
  db: DatabaseSync,
  tenantId: string,
  customers: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO customers (id, tenant_id, name, phone, email, document_id, address, notes, created_at, updated_at, deleted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      phone = excluded.phone,
      email = excluded.email,
      document_id = excluded.document_id,
      address = excluded.address,
      notes = excluded.notes,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      deleted_at = excluded.deleted_at
  `);
  for (const c of customers) {
    if (!c || typeof c !== "object" || !c.id || !c.name) continue;
    if (hasPendingCloudWrite(db, tenantId, "customers", String(c.id))) continue;
    stmt.run(
      String(c.id),
      tenantId,
      String(c.name),
      c.phone ? String(c.phone) : null,
      c.email ? String(c.email) : null,
      c.document_id ? String(c.document_id) : null,
      c.address ? String(c.address) : null,
      c.notes ? String(c.notes) : null,
      c.created_at ? String(c.created_at) : new Date().toISOString(),
      c.updated_at ? String(c.updated_at) : new Date().toISOString(),
      c.deleted_at ? String(c.deleted_at) : null,
    );
  }
}

/**
 * Applies cloud menu categories into the local mirror. Cloud rows carry an
 * opaque UUID id, a display name, color, sort order, and an optional branch
 * scope. A row with a pending local write is skipped so an unsynced local
 * edit is never clobbered.
 */
export function applyCloudMenuCategoryRows(
  db: DatabaseSync,
  tenantId: string,
  categories: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO menu_categories (id, tenant_id, nombre, color, sort_order, sucursal_id)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      nombre = excluded.nombre,
      color = excluded.color,
      sort_order = excluded.sort_order,
      sucursal_id = excluded.sucursal_id
  `);
  for (const c of categories) {
    if (!c || typeof c !== "object" || !c.id || !c.nombre) continue;
    if (hasPendingCloudWrite(db, tenantId, "menu_categories", String(c.id))) continue;
    stmt.run(
      String(c.id),
      tenantId,
      String(c.nombre),
      c.color ? String(c.color) : null,
      c.sort_order != null ? Number(c.sort_order) : null,
      c.sucursal_id ? String(c.sucursal_id) : null,
    );
  }
}

function toIntFlag(value: unknown): number {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value === 1 ? 1 : 0;
  if (typeof value === "string") return value.trim().toLowerCase() === "true" || value.trim() === "1" ? 1 : 0;
  return 0;
}

/**
 * Tenant columns mirrored locally for offline billing, NCF sequencing, receipt
 * and kitchen printing, and plan limits. Whitelisted on purpose: the cloud row
 * also carries fiscal custody metadata, and secrets (certificates, tokens) must
 * never land in the local database.
 */
export const LOCAL_TENANT_SETTINGS_COLUMNS = [
  "nombre_negocio", "rnc", "direccion", "telefono", "moneda", "menu_url",
  "logo_url", "logo_size_px", "logo_offset_x", "logo_offset_y",
  "plan", "sucursal_limit_enabled", "sucursal_limit", "payment_day_of_month",
  "debt_amount", "debt_currency", "debt_due_date", "debt_updated_at",
  "monthly_fee_amount", "monthly_fee_currency", "last_charged_period",
  "fiscal_mode", "fiscal_mode_fallback", "ecf_environment",
  "itbis_cobro_por_defecto", "propina_cobro_por_defecto", "itbis_incluido_en_precio", "kitchen_enabled", "sin_comprobante_por_defecto", "pos_modifier_picker_enabled",
  "ncf_fiscal_activo", "ncf_tipo_default", "ncf_tipos_activos",
  "ncf_secuencia_siguiente", "ncf_secuencias_por_tipo",
  "ncf_b01_secuencia_siguiente", "ncf_b02_secuencia_siguiente", "ncf_b14_secuencia_siguiente",
  "ncf_b15_secuencia_siguiente", "ncf_b16_secuencia_siguiente", "ncf_b17_secuencia_siguiente",
  "ecf_secuencias_rangos",
  "ecf_issuer_sucursal", "ecf_issuer_municipio", "ecf_issuer_provincia",
  "ecf_issuer_actividad_economica", "ecf_issuer_correo_emisor",
  "updated_at",
] as const;

/** Picks only the whitelisted, non-secret tenant settings from a cloud row. */
export function pickLocalTenantSettings(row: Record<string, unknown>): Record<string, unknown> {
  const settings: Record<string, unknown> = {};
  for (const column of LOCAL_TENANT_SETTINGS_COLUMNS) {
    if (row[column] !== undefined) settings[column] = row[column];
  }
  return settings;
}

/**
 * Write-through for a just-saved cloud `tenants` update: overlays the written
 * whitelisted keys onto the pulled local snapshot (same shape a pull writes),
 * leaving every other key untouched. No pulled row (cloud_synced = 1) means
 * nothing to patch: the next pull creates it. Returns whether a row was patched.
 */
export function mergeLocalTenantSettings(
  db: DatabaseSync,
  tenantId: string,
  patch: Record<string, unknown>,
): boolean {
  const row = db.prepare("SELECT settings_json FROM tenants WHERE id = ? AND cloud_synced = 1")
    .get(tenantId) as { settings_json: string | null } | undefined;
  if (!row) return false;
  let current: Record<string, unknown> = {};
  try {
    const parsed = row.settings_json ? JSON.parse(row.settings_json) as unknown : null;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) current = parsed as Record<string, unknown>;
  } catch {
    current = {};
  }
  const next = { ...current, ...pickLocalTenantSettings(patch) };
  // Stamp the snapshot with the written row's updated_at so a pull that fetched
  // the cloud row BEFORE this save (pulls buffer every table and apply at the
  // end) cannot overwrite the fresh value with its older snapshot.
  const stamp = typeof patch.updated_at === "string" ? patch.updated_at : null;
  db.prepare("UPDATE tenants SET settings_json = ?, cloud_updated_at = COALESCE(?, cloud_updated_at) WHERE id = ? AND cloud_synced = 1")
    .run(JSON.stringify(next), stamp, tenantId);
  return true;
}

/**
 * Applies the current tenant's cloud row into the local `tenants` row (seeded
 * as the FK root at schema init). Rows of any other tenant are ignored. The
 * settings are a full snapshot of the whitelisted columns.
 */
export function applyCloudTenantRows(
  db: DatabaseSync,
  tenantId: string,
  tenants: Array<Record<string, unknown>>,
): void {
  const row = tenants.find((t) => t && typeof t === "object" && String(t.id ?? "") === tenantId);
  if (!row) return;
  const settings = pickLocalTenantSettings(row);
  db.prepare("INSERT OR IGNORE INTO tenants (id) VALUES (?)").run(tenantId);
  const local = db.prepare("SELECT cloud_updated_at FROM tenants WHERE id = ? AND cloud_synced = 1")
    .get(tenantId) as { cloud_updated_at: string | null } | undefined;
  const localStamp = local?.cloud_updated_at ? Date.parse(local.cloud_updated_at) : NaN;
  const incomingStamp = typeof row.updated_at === "string" ? Date.parse(row.updated_at) : NaN;
  // A snapshot older than what a write-through already stored is stale: keep local.
  if (Number.isFinite(localStamp) && Number.isFinite(incomingStamp) && incomingStamp < localStamp) return;
  db.prepare("UPDATE tenants SET settings_json = ?, cloud_synced = 1, cloud_updated_at = ? WHERE id = ?")
    .run(JSON.stringify(settings), typeof row.updated_at === "string" ? row.updated_at : null, tenantId);
}

/**
 * Applies cloud branches (sucursales) into the local mirror. Branch rows are
 * also seeded locally as 'Principal' placeholders (INSERT OR IGNORE) by every
 * write path, so a real cloud row overwrites the name/metadata of the SAME id
 * and is flagged `cloud_synced = 1`. Only flagged rows are exposed to the
 * renderer, so a placeholder (or the 'main-process-default' sentinel) can never
 * masquerade as a real branch. Each pull is a full snapshot, so tenant rows
 * missing from it are un-flagged (not deleted: many tables reference them).
 */
export function applyCloudSucursalRows(
  db: DatabaseSync,
  tenantId: string,
  sucursales: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO sucursales (id, tenant_id, name, direccion, telefono, activa, cloud_synced)
    VALUES (?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      direccion = excluded.direccion,
      telefono = excluded.telefono,
      activa = excluded.activa,
      cloud_synced = 1
  `);
  const seen = new Set<string>();
  for (const s of sucursales) {
    if (!s || typeof s !== "object" || !s.id) continue;
    const id = String(s.id);
    seen.add(id);
    stmt.run(
      id,
      tenantId,
      s.nombre ? String(s.nombre) : "Sucursal",
      s.direccion ? String(s.direccion) : null,
      s.telefono ? String(s.telefono) : null,
      s.activa === false || s.activa === 0 ? 0 : 1,
    );
  }
  if (seen.size === 0) return;
  const known = db.prepare("SELECT id FROM sucursales WHERE tenant_id = ? AND cloud_synced = 1").all(tenantId) as Array<{ id: string }>;
  const unflag = db.prepare("UPDATE sucursales SET cloud_synced = 0 WHERE id = ? AND tenant_id = ?");
  for (const row of known) if (!seen.has(row.id)) unflag.run(row.id, tenantId);
}

/**
 * Applies cloud dishes (platos) into the local mirror. Cloud ids are integers
 * (including negative temp ids assigned client-side before a real insert), so
 * they are coerced to their string form for the TEXT primary key. `categoria`
 * is a plain category name carried on the row, not a foreign key. A row with a
 * pending local write is skipped so an unsynced local edit is never clobbered.
 */
export function applyCloudPlatoRows(
  db: DatabaseSync,
  tenantId: string,
  platos: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO platos (id, tenant_id, sucursal_id, nombre, precio, categoria, disponible, va_a_cocina, is_extra, created_at, updated_at, deleted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      nombre = excluded.nombre,
      precio = excluded.precio,
      categoria = excluded.categoria,
      disponible = excluded.disponible,
      va_a_cocina = excluded.va_a_cocina,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      is_extra = excluded.is_extra,
      deleted_at = excluded.deleted_at
  `);
  for (const p of platos) {
    if (!p || typeof p !== "object" || !p.id || !p.nombre) continue;
    const id = String(p.id);
    if (hasPendingCloudWrite(db, tenantId, "platos", id)) continue;
    const rawPrecio = Number(p.precio);
    stmt.run(
      id,
      tenantId,
      p.sucursal_id ? String(p.sucursal_id) : null,
      String(p.nombre),
      Number.isFinite(rawPrecio) ? rawPrecio : null,
      p.categoria ? String(p.categoria) : null,
      toIntFlag(p.disponible),
      toIntFlag(p.va_a_cocina),
      toIntFlag(p.is_extra ?? p.isExtra),
      p.created_at ? String(p.created_at) : null,
      p.updated_at ? String(p.updated_at) : null,
      p.deleted_at ? String(p.deleted_at) : null,
    );
  }
}

export function applyCloudInventoryProductRows(
  db: DatabaseSync,
  tenantId: string,
  products: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO productos_inventario
      (id, tenant_id, name, unit, sucursal_id, nombre, categoria, unidad_base, unidad_compra,
       contenido_por_unidad_compra, stock_actual, stock_minimo, costo_promedio, costo_unidad_compra,
       activo, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name, unit = excluded.unit, sucursal_id = excluded.sucursal_id,
      nombre = excluded.nombre, categoria = excluded.categoria, unidad_base = excluded.unidad_base,
      unidad_compra = excluded.unidad_compra, contenido_por_unidad_compra = excluded.contenido_por_unidad_compra,
      stock_actual = excluded.stock_actual, stock_minimo = excluded.stock_minimo,
      costo_promedio = excluded.costo_promedio, costo_unidad_compra = excluded.costo_unidad_compra,
      activo = excluded.activo, created_at = excluded.created_at, updated_at = excluded.updated_at
  `);
  for (const product of products) {
    if (!product?.id) continue;
    const id = String(product.id);
    if (hasPendingCloudWrite(db, tenantId, "productos_inventario", id)) continue;
    const name = String(product.nombre ?? product.name ?? "Product");
    const unit = String(product.unidad_base ?? product.unit ?? "ud");
    stmt.run(
      id, tenantId, name, unit,
      product.sucursal_id ? String(product.sucursal_id) : null,
      name,
      product.categoria ? String(product.categoria) : null,
      unit,
      product.unidad_compra ? String(product.unidad_compra) : null,
      Number(product.contenido_por_unidad_compra ?? 0),
      Number(product.stock_actual ?? 0),
      Number(product.stock_minimo ?? 0),
      Number(product.costo_promedio ?? 0),
      product.costo_unidad_compra == null ? null : Number(product.costo_unidad_compra),
      toIntFlag(product.activo ?? true),
      product.created_at ? String(product.created_at) : null,
      product.updated_at ? String(product.updated_at) : null,
    );
  }
}

export function applyCloudRecipeRows(
  db: DatabaseSync,
  tenantId: string,
  recipes: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO recetas (id, tenant_id, plato_id, inventory_product_id, quantity, sucursal_id, insumo_id, cantidad, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      plato_id = excluded.plato_id, inventory_product_id = excluded.inventory_product_id,
      quantity = excluded.quantity, sucursal_id = excluded.sucursal_id,
      insumo_id = excluded.insumo_id, cantidad = excluded.cantidad,
      created_at = excluded.created_at, updated_at = excluded.updated_at
  `);
  for (const recipe of recipes) {
    if (!recipe?.id || !recipe.plato_id) continue;
    const id = String(recipe.id);
    if (hasPendingCloudWrite(db, tenantId, "recetas", id)) continue;
    const productId = String(recipe.insumo_id ?? recipe.inventory_product_id ?? "");
    const quantity = Number(recipe.cantidad ?? recipe.quantity ?? 0);
    if (!productId || !Number.isFinite(quantity) || quantity <= 0) continue;
    stmt.run(id, tenantId, String(recipe.plato_id), productId, quantity,
      recipe.sucursal_id ? String(recipe.sucursal_id) : null, productId, quantity,
      recipe.created_at ? String(recipe.created_at) : null,
      recipe.updated_at ? String(recipe.updated_at) : null);
  }
}

export function applyCloudModifierGroupRows(
  db: DatabaseSync,
  tenantId: string,
  groups: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO modifier_groups (id, tenant_id, nombre, obligatorio, min_select, max_select, sort_order, activo, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      nombre = excluded.nombre,
      obligatorio = excluded.obligatorio,
      min_select = excluded.min_select,
      max_select = excluded.max_select,
      sort_order = excluded.sort_order,
      activo = excluded.activo,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at
  `);
  for (const g of groups) {
    if (!g || typeof g !== "object" || !g.id || !g.nombre) continue;
    const id = String(g.id);
    if (hasPendingCloudWrite(db, tenantId, "modifier_groups", id)) continue;
    const rawMin = Number(g.min_select ?? 0);
    const minSelect = Number.isFinite(rawMin) ? Math.max(0, Math.trunc(rawMin)) : 0;
    const rawMax = Number(g.max_select ?? 1);
    const maxSelect = Number.isFinite(rawMax) ? Math.max(Math.max(1, minSelect), Math.trunc(rawMax)) : Math.max(1, minSelect);
    const rawSort = Number(g.sort_order ?? 0);
    const sortOrder = Number.isFinite(rawSort) ? Math.trunc(rawSort) : 0;
    stmt.run(
      id,
      tenantId,
      String(g.nombre),
      toIntFlag(g.obligatorio ?? false),
      minSelect,
      maxSelect,
      sortOrder,
      toIntFlag(g.activo ?? true),
      g.created_at ? String(g.created_at) : null,
      g.updated_at ? String(g.updated_at) : null,
    );
  }
}

export function applyCloudModifierOptionRows(
  db: DatabaseSync,
  tenantId: string,
  options: Array<Record<string, unknown>>,
): void {
  const stmt = db.prepare(`
    INSERT INTO modifier_options (id, tenant_id, group_id, nombre, precio_extra, max_cantidad, disponible, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      group_id = excluded.group_id,
      nombre = excluded.nombre,
      precio_extra = excluded.precio_extra,
      max_cantidad = excluded.max_cantidad,
      disponible = excluded.disponible,
      sort_order = excluded.sort_order,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at
  `);
  for (const opt of options) {
    if (!opt || typeof opt !== "object" || !opt.id || !opt.group_id || !opt.nombre) continue;
    const id = String(opt.id);
    if (hasPendingCloudWrite(db, tenantId, "modifier_options", id)) continue;
    const rawPrice = Number(opt.precio_extra ?? 0);
    const precioExtra = Number.isFinite(rawPrice) && rawPrice >= 0 ? rawPrice : 0;
    const rawMaxQty = Number(opt.max_cantidad ?? 1);
    const maxCantidad = Number.isFinite(rawMaxQty) && rawMaxQty >= 1 ? Math.trunc(rawMaxQty) : 1;
    const rawSort = Number(opt.sort_order ?? 0);
    const sortOrder = Number.isFinite(rawSort) ? Math.trunc(rawSort) : 0;
    stmt.run(
      id,
      tenantId,
      String(opt.group_id),
      String(opt.nombre),
      precioExtra,
      maxCantidad,
      toIntFlag(opt.disponible ?? true),
      sortOrder,
      opt.created_at ? String(opt.created_at) : null,
      opt.updated_at ? String(opt.updated_at) : null,
    );
  }
}

export function applyCloudPlatoModifierGroupRows(
  db: DatabaseSync,
  tenantId: string,
  links: Array<Record<string, unknown>>,
): void {
  const findConflicting = db.prepare(`
    SELECT id FROM plato_modifier_groups
    WHERE tenant_id = ? AND plato_id = ? AND group_id = ? AND id != ?
  `);
  const deleteStale = db.prepare(`
    DELETE FROM plato_modifier_groups
    WHERE tenant_id = ? AND plato_id = ? AND group_id = ? AND id != ?
  `);
  const stmt = db.prepare(`
    INSERT INTO plato_modifier_groups (id, tenant_id, plato_id, group_id, sort_order, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      plato_id = excluded.plato_id,
      group_id = excluded.group_id,
      sort_order = excluded.sort_order,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at
  `);
  for (const link of links) {
    if (!link || typeof link !== "object" || !link.id || link.plato_id == null || !link.group_id) continue;
    const id = String(link.id);
    if (hasPendingCloudWrite(db, tenantId, "plato_modifier_groups", id)) continue;
    const platoId = String(link.plato_id);
    const groupId = String(link.group_id);
    const rawSort = Number(link.sort_order ?? 0);
    const sortOrder = Number.isFinite(rawSort) ? Math.trunc(rawSort) : 0;
    // Reconcile natural-key (plato_id, group_id) replacements before insert so
    // pull does not collide with a deleted-in-cloud link prior to delete reconciliation.
    const conflicting = findConflicting.get(tenantId, platoId, groupId, id) as { id: string } | undefined;
    if (conflicting) {
      if (hasPendingCloudWrite(db, tenantId, "plato_modifier_groups", conflicting.id)) continue;
      deleteStale.run(tenantId, platoId, groupId, id);
    }
    stmt.run(
      id,
      tenantId,
      platoId,
      groupId,
      sortOrder,
      link.created_at ? String(link.created_at) : null,
      link.updated_at ? String(link.updated_at) : null,
    );
  }
}

export function applyCloudModifierOptionRecipeRows(
  db: DatabaseSync,
  tenantId: string,
  recipes: Array<Record<string, unknown>>,
): void {
  const findConflicting = db.prepare(`
    SELECT id FROM modifier_option_recetas
    WHERE tenant_id = ? AND option_id = ? AND insumo_id = ? AND id != ?
  `);
  const deleteStale = db.prepare(`
    DELETE FROM modifier_option_recetas
    WHERE tenant_id = ? AND option_id = ? AND insumo_id = ? AND id != ?
  `);
  const stmt = db.prepare(`
    INSERT INTO modifier_option_recetas (id, tenant_id, option_id, insumo_id, cantidad, unidad, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      option_id = excluded.option_id,
      insumo_id = excluded.insumo_id,
      cantidad = excluded.cantidad,
      unidad = excluded.unidad,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at
  `);
  for (const recipe of recipes) {
    if (!recipe || typeof recipe !== "object" || !recipe.id || !recipe.option_id || !recipe.insumo_id) continue;
    const id = String(recipe.id);
    if (hasPendingCloudWrite(db, tenantId, "modifier_option_recetas", id)) continue;
    const optionId = String(recipe.option_id);
    const insumoId = String(recipe.insumo_id);
    const cantidad = Number(recipe.cantidad);
    if (!Number.isFinite(cantidad) || cantidad <= 0) continue;
    const conflicting = findConflicting.get(tenantId, optionId, insumoId, id) as { id: string } | undefined;
    if (conflicting) {
      if (hasPendingCloudWrite(db, tenantId, "modifier_option_recetas", conflicting.id)) continue;
      deleteStale.run(tenantId, optionId, insumoId, id);
    }
    stmt.run(
      id,
      tenantId,
      optionId,
      insumoId,
      cantidad,
      recipe.unidad != null && String(recipe.unidad).trim() !== "" ? String(recipe.unidad) : null,
      recipe.created_at ? String(recipe.created_at) : null,
      recipe.updated_at ? String(recipe.updated_at) : null,
    );
  }
}

/**
 * Applies cloud operational cycles into the local mirror, mapping the cloud shape
 * (efectivo_inicial, closed_at-derived open/closed state) onto the local columns
 * and preserving cycle_number/opened_at so analytics can group "por ciclo".
 */
export function applyCloudOperationalCycleRows(
  db: DatabaseSync,
  tenantId: string,
  cycles: Array<Record<string, unknown>>,
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  const stmt = db.prepare(`
    INSERT INTO cierres_operativos (id, tenant_id, sucursal_id, business_day, opening_cash, state, closed_at, cycle_number, opened_at, printed_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      business_day = excluded.business_day,
      opening_cash = excluded.opening_cash,
      state = excluded.state,
      closed_at = excluded.closed_at,
      cycle_number = excluded.cycle_number,
      opened_at = excluded.opened_at,
      printed_at = excluded.printed_at,
      created_at = excluded.created_at
  `);
  for (const c of cycles) {
    if (!c || typeof c !== "object" || !c.id || !c.business_day) continue;
    if (hasPendingCloudWrite(db, tenantId, "cierres_operativos", String(c.id))) continue;
    const sucursalId = c.sucursal_id ? String(c.sucursal_id) : null;
    if (sucursalId) ensureBranch.run(sucursalId, tenantId, "Principal");
    const closedAt = c.closed_at ? String(c.closed_at) : null;
    stmt.run(
      String(c.id),
      tenantId,
      sucursalId,
      String(c.business_day),
      Number(c.efectivo_inicial ?? 0),
      closedAt ? "closed" : "open",
      closedAt,
      c.cycle_number != null ? Number(c.cycle_number) : null,
      c.opened_at ? String(c.opened_at) : null,
      c.printed_at ? String(c.printed_at) : null,
      c.created_at ? String(c.created_at) : null,
    );
  }
}

/**
 * Applies cloud invoices into the local SQLite mirror. The cloud shape carries
 * the full invoice (line items as a JSONB array, fiscal fields, totals); we map
 * it onto the evolved local `facturas` columns so analytics and the invoice
 * list can read from SQLite. Pulled rows are always `committed`. A row with a
 * pending local write is skipped so an unsynced local edit is never clobbered.
 */
export function applyCloudFacturaRows(
  db: DatabaseSync,
  tenantId: string,
  facturas: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const stmt = db.prepare(`
    INSERT INTO facturas (
      id, tenant_id, sucursal_id, fiscal_mode, total, local_status,
      numero_factura, mesa_numero, cliente_nombre, metodo_pago, estado,
      subtotal, itbis, propina, moneda, items, notas, ncf, ncf_tipo,
      cliente_rnc, customer_id, created_at, updated_at, pagada_at,
      credit_note_of, ref_ncf, ref_fecha_emision, ref_codigo_modificacion, ref_razon_modificacion
    ) VALUES (?, ?, ?, ?, ?, 'committed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      fiscal_mode = CASE
        WHEN facturas.fiscal_mode = 'dgii_ecf' AND excluded.fiscal_mode <> 'dgii_ecf' THEN facturas.fiscal_mode
        ELSE excluded.fiscal_mode
      END,
      total = excluded.total,
      numero_factura = excluded.numero_factura,
      mesa_numero = excluded.mesa_numero,
      cliente_nombre = excluded.cliente_nombre,
      metodo_pago = excluded.metodo_pago,
      estado = excluded.estado,
      subtotal = excluded.subtotal,
      itbis = excluded.itbis,
      propina = excluded.propina,
      moneda = excluded.moneda,
      items = excluded.items,
      notas = excluded.notas,
      ncf = COALESCE(excluded.ncf, facturas.ncf),
      ncf_tipo = COALESCE(excluded.ncf_tipo, facturas.ncf_tipo),
      cliente_rnc = excluded.cliente_rnc,
      customer_id = excluded.customer_id,
      created_at = excluded.created_at,
      updated_at = excluded.updated_at,
      pagada_at = excluded.pagada_at,
      credit_note_of = excluded.credit_note_of,
      ref_ncf = excluded.ref_ncf,
      ref_fecha_emision = excluded.ref_fecha_emision,
      ref_codigo_modificacion = excluded.ref_codigo_modificacion,
      ref_razon_modificacion = excluded.ref_razon_modificacion
  `);
  const allowedFiscalModes = new Set(["internal_receipt", "ncf_legacy", "dgii_ecf"]);
  const str = (value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    const s = String(value);
    return s.length > 0 ? s : null;
  };
  const int = (value: unknown): number | null => {
    const n = Number(value);
    return Number.isFinite(n) ? Math.round(n) : null;
  };
  const real = (value: unknown): number | null => {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  for (const f of facturas) {
    if (!f || typeof f !== "object" || !f.id) continue;
    if (hasPendingCloudWrite(db, tenantId, "facturas", String(f.id))) continue;
    const branchId = typeof f.sucursal_id === "string" && f.sucursal_id.trim() ? f.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");

    const rawTotal = Number(f.total ?? 0);
    const total = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : 0;
    const fiscalMode = typeof f.fiscal_mode === "string" && allowedFiscalModes.has(f.fiscal_mode) ? f.fiscal_mode : "internal_receipt";
    const items = f.items == null ? null : (typeof f.items === "string" ? f.items : JSON.stringify(f.items));

    stmt.run(
      String(f.id),
      tenantId,
      branchId,
      fiscalMode,
      total,
      int(f.numero_factura),
      int(f.mesa_numero),
      str(f.cliente_nombre),
      str(f.metodo_pago),
      str(f.estado),
      real(f.subtotal),
      real(f.itbis),
      real(f.propina),
      str(f.moneda),
      items,
      str(f.notas),
      str(f.ncf),
      str(f.ncf_tipo),
      str(f.cliente_rnc),
      str(f.customer_id),
      str(f.created_at),
      str(f.updated_at),
      str(f.pagada_at),
      str(f.credit_note_of),
      str(f.ref_ncf),
      str(f.ref_fecha_emision),
      int(f.ref_codigo_modificacion),
      str(f.ref_razon_modificacion),
    );
  }
}

/**
 * Applies cloud ecf_documents into the local SQLite mirror.
 *
 * Rules:
 * 1. Only applies mirror columns (dgii_status, dgii_track_id, dgii_status_message,
 *    dgii_security_code, submitted_at, accepted_at, updated_at).
 * 2. Never alters the local checkout `status` column (docs/fiscal-status-truths.md).
 * 3. Never downgrades once local `dgii_status` is 'accepted' or 'rejected'.
 * 4. Matches local rows by `id` or `factura_id`.
 * 5. Never inserts server-only rows for other devices unless the factura exists locally
 *    (justification: ecf_documents has a strict FK to facturas; inserting an orphaned
 *    document would violate foreign key constraints and be unrenderable locally).
 */
export function applyCloudEcfDocumentRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const findLocalStmt = db.prepare(`
    SELECT id, factura_id, status, dgii_status, dgii_security_code, dgii_track_id, submitted_at, accepted_at
    FROM ecf_documents
    WHERE tenant_id = ? AND (id = ? OR factura_id = ?)
    LIMIT 1
  `);

  const facturaExistsStmt = db.prepare(`
    SELECT id, sucursal_id FROM facturas WHERE tenant_id = ? AND id = ? LIMIT 1
  `);

  const updateStmt = db.prepare(`
    UPDATE ecf_documents
    SET
      dgii_status = ?,
      dgii_track_id = COALESCE(?, dgii_track_id),
      dgii_status_message = COALESCE(?, dgii_status_message),
      dgii_security_code = COALESCE(?, dgii_security_code),
      submitted_at = COALESCE(?, submitted_at),
      accepted_at = COALESCE(?, accepted_at),
      updated_at = COALESCE(?, updated_at)
    WHERE id = ? AND tenant_id = ?
  `);

  const insertStmt = db.prepare(`
    INSERT INTO ecf_documents (
      id, tenant_id, sucursal_id, factura_id, document_type, status,
      dgii_status, dgii_track_id, dgii_status_message, dgii_security_code,
      submitted_at, accepted_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?, ?)
  `);

  const TERMINAL_STATUSES = new Set(["accepted", "rejected"]);

  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const rowId = row.id ? String(row.id) : null;
    const facturaId = row.factura_id ? String(row.factura_id) : null;
    if (!rowId && !facturaId) continue;

    if (rowId && hasPendingCloudWrite(db, tenantId, "ecf_documents", rowId)) continue;

    const existing = findLocalStmt.get(tenantId, rowId ?? "", facturaId ?? "") as {
      id: string;
      factura_id: string;
      status: string;
      dgii_status: string | null;
      dgii_security_code: string | null;
      dgii_track_id: string | null;
      submitted_at: string | null;
      accepted_at: string | null;
    } | undefined;

    const incomingStatus = row.dgii_status ? String(row.dgii_status) : (row.status ? String(row.status) : null);
    const incomingTrackId = row.dgii_track_id ? String(row.dgii_track_id) : null;
    const incomingMessage = row.dgii_status_message ? String(row.dgii_status_message) : null;
    const incomingSecurityCode = row.dgii_security_code ? String(row.dgii_security_code) : null;
    const incomingSubmittedAt = row.submitted_at ? String(row.submitted_at) : null;
    const incomingAcceptedAt = row.accepted_at ? String(row.accepted_at) : null;
    const incomingUpdatedAt = row.updated_at ? String(row.updated_at) : null;

    if (existing) {
      let targetDgiiStatus = incomingStatus ?? existing.dgii_status;
      if (existing.dgii_status && TERMINAL_STATUSES.has(existing.dgii_status)) {
        targetDgiiStatus = existing.dgii_status;
      }

      updateStmt.run(
        targetDgiiStatus,
        incomingTrackId,
        incomingMessage,
        incomingSecurityCode,
        incomingSubmittedAt,
        incomingAcceptedAt,
        incomingUpdatedAt,
        existing.id,
        tenantId,
      );
    } else {
      if (!facturaId) continue;
      const factura = facturaExistsStmt.get(tenantId, facturaId) as { id: string; sucursal_id: string } | undefined;
      if (!factura) continue;

      const branchId = factura.sucursal_id || (typeof row.sucursal_id === "string" && row.sucursal_id ? row.sucursal_id : defaultBranchId);
      const docType = String(row.ecf_type ?? row.document_type ?? "E32");

      insertStmt.run(
        rowId ?? `ecf-${facturaId}`,
        tenantId,
        branchId,
        facturaId,
        docType,
        incomingStatus,
        incomingTrackId,
        incomingMessage,
        incomingSecurityCode,
        incomingSubmittedAt,
        incomingAcceptedAt,
        incomingUpdatedAt,
      );
    }
  }
}

/**
 * Applies cloud purchases into the local SQLite mirror. The local `compras` table
 * is a cash-only stub (payment_method CHECK = 'cash'); the real method/invoice/
 * date fields live in the columns added by `ensureComprasSchemaEvolution`, so the
 * legacy `payment_method` is pinned to 'cash' and the real method goes to
 * `metodo_pago`. Proveedor and sucursal FKs are ensured before insert. A row with
 * a pending local write is skipped so an unsynced local edit is never clobbered.
 * An existing row keeps its local sucursal_id: gastos and movimientos_inventario
 * reference (compra_id, tenant_id, sucursal_id), so re-homing the compra (e.g.
 * sentinel -> real branch) would orphan them and fail the FK.
 */
export function applyCloudCompraRows(
  db: DatabaseSync,
  tenantId: string,
  compras: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  const ensureProveedor = db.prepare("INSERT OR IGNORE INTO proveedores (id, tenant_id, name) VALUES (?, ?, ?)");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const stmt = db.prepare(`
    INSERT INTO compras (
      id, tenant_id, sucursal_id, proveedor_id, payment_method, total, local_status,
      numero_factura, tipo_pago, metodo_pago, monto_pagado, fecha_compra, cycle_id, estado, observacion, usuario_id
    ) VALUES (?, ?, ?, ?, 'cash', ?, 'committed', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      proveedor_id = excluded.proveedor_id,
      total = excluded.total,
      numero_factura = excluded.numero_factura,
      tipo_pago = excluded.tipo_pago,
      metodo_pago = excluded.metodo_pago,
      monto_pagado = excluded.monto_pagado,
      fecha_compra = excluded.fecha_compra,
      cycle_id = excluded.cycle_id,
      estado = excluded.estado,
      observacion = excluded.observacion,
      usuario_id = excluded.usuario_id
  `);
  const str = (value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    const s = String(value);
    return s.length > 0 ? s : null;
  };
  const real = (value: unknown): number | null => {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  for (const c of compras) {
    if (!c || typeof c !== "object" || !c.id) continue;
    if (hasPendingCloudWrite(db, tenantId, "compras", String(c.id))) continue;
    const branchId = typeof c.sucursal_id === "string" && c.sucursal_id.trim() ? c.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");
    const proveedorId = typeof c.proveedor_id === "string" && c.proveedor_id.trim() ? c.proveedor_id.trim() : null;
    if (!proveedorId) continue; // proveedor_id is NOT NULL locally; skip malformed rows.
    ensureProveedor.run(proveedorId, tenantId, "Proveedor");

    const rawTotal = Number(c.total ?? 0);
    const total = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : 0;

    stmt.run(
      String(c.id),
      tenantId,
      branchId,
      proveedorId,
      total,
      str(c.numero_factura),
      str(c.tipo_pago),
      str(c.metodo_pago),
      real(c.monto_pagado),
      str(c.fecha_compra),
      str(c.cycle_id),
      str(c.estado),
      str(c.observacion),
      str(c.usuario_id),
    );
  }
}

/**
 * Applies cloud fiscal (606) headers into the local `compra_fiscal` mirror so a
 * SQLite-only fiscal edit has a row to update. Skips rows whose parent purchase
 * has not been pulled yet (FK) and rows with a pending local write.
 */
export function applyCloudCompraFiscalRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
): void {
  const compraExists = db.prepare("SELECT 1 FROM compras WHERE id = ? AND tenant_id = ?");
  const stmt = db.prepare(`
    INSERT INTO compra_fiscal (
      id, tenant_id, compra_id, rnc_cedula, tipo_identificacion, tipo_bien_servicio, ncf, ncf_modificado,
      fecha_comprobante, fecha_pago, monto_servicios, monto_bienes, total_facturado, itbis_facturado,
      itbis_retenido, itbis_proporcionalidad, itbis_costo, itbis_adelantar, itbis_percibido,
      tipo_retencion_isr, retencion_isr, isr_percibido, impuesto_selectivo, otros_impuestos, propina_legal, forma_pago
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      compra_id = excluded.compra_id,
      rnc_cedula = excluded.rnc_cedula,
      tipo_identificacion = excluded.tipo_identificacion,
      tipo_bien_servicio = excluded.tipo_bien_servicio,
      ncf = excluded.ncf,
      ncf_modificado = excluded.ncf_modificado,
      fecha_comprobante = excluded.fecha_comprobante,
      fecha_pago = excluded.fecha_pago,
      monto_servicios = excluded.monto_servicios,
      monto_bienes = excluded.monto_bienes,
      total_facturado = excluded.total_facturado,
      itbis_facturado = excluded.itbis_facturado,
      itbis_retenido = excluded.itbis_retenido,
      itbis_proporcionalidad = excluded.itbis_proporcionalidad,
      itbis_costo = excluded.itbis_costo,
      itbis_adelantar = excluded.itbis_adelantar,
      itbis_percibido = excluded.itbis_percibido,
      tipo_retencion_isr = excluded.tipo_retencion_isr,
      retencion_isr = excluded.retencion_isr,
      isr_percibido = excluded.isr_percibido,
      impuesto_selectivo = excluded.impuesto_selectivo,
      otros_impuestos = excluded.otros_impuestos,
      propina_legal = excluded.propina_legal,
      forma_pago = excluded.forma_pago
  `);
  const str = (value: unknown): string | null => {
    if (value === null || value === undefined) return null;
    const s = String(value);
    return s.length > 0 ? s : null;
  };
  const num = (value: unknown): number | null => {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  for (const f of rows) {
    if (!f || typeof f !== "object" || !f.id || !f.compra_id) continue;
    if (hasPendingCloudWrite(db, tenantId, "compra_fiscal", String(f.id))) continue;
    if (!compraExists.get(String(f.compra_id), tenantId)) continue; // FK parent not pulled yet.
    stmt.run(
      String(f.id), tenantId, String(f.compra_id), str(f.rnc_cedula), str(f.tipo_identificacion), str(f.tipo_bien_servicio),
      str(f.ncf), str(f.ncf_modificado), str(f.fecha_comprobante), str(f.fecha_pago), num(f.monto_servicios), num(f.monto_bienes),
      num(f.total_facturado), num(f.itbis_facturado), num(f.itbis_retenido), num(f.itbis_proporcionalidad), num(f.itbis_costo),
      num(f.itbis_adelantar), num(f.itbis_percibido), str(f.tipo_retencion_isr), num(f.retencion_isr), num(f.isr_percibido),
      num(f.impuesto_selectivo), num(f.otros_impuestos), num(f.propina_legal), str(f.forma_pago),
    );
  }
}

/**
 * Cloud receivables/payables carry `monto_pagado` and a feminine `estado`
 * (pagada/vencida); the local STRICT tables store `monto_pendiente` and a
 * masculine `estado` (CHECK pendiente/parcial/pagado/vencido). This maps the
 * cloud estado onto the local domain, deriving from the amounts when the cloud
 * value is absent or unrecognized so the CHECK never rejects a pulled row.
 */
function mapCuentaEstadoToLocal(cloudEstado: unknown, montoTotal: number, montoPendiente: number): string {
  const e = String(cloudEstado ?? "").toLowerCase();
  if (e === "pagada" || e === "pagado") return "pagado";
  if (e === "vencida" || e === "vencido") return "vencido";
  if (e === "parcial") return "parcial";
  if (e === "pendiente") return "pendiente";
  if (montoPendiente <= 0 && montoTotal > 0) return "pagado";
  if (montoPendiente < montoTotal) return "parcial";
  return "pendiente";
}

function cloudAmount(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

/** Applies cloud accounts receivable into the local mirror (monto_pagado→monto_pendiente). */
export function applyCloudReceivableRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  const ensureCustomer = db.prepare("INSERT OR IGNORE INTO customers (id, tenant_id, name) VALUES (?, ?, 'Cliente')");
  const facturaExists = db.prepare("SELECT 1 FROM facturas WHERE id = ? AND tenant_id = ?");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const stmt = db.prepare(`
    INSERT INTO cuentas_cobrar (id, tenant_id, sucursal_id, factura_id, customer_id, monto_total, monto_pendiente, estado, fecha_vencimiento, fecha_emision, observacion)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      factura_id = excluded.factura_id,
      customer_id = excluded.customer_id,
      monto_total = excluded.monto_total,
      monto_pendiente = excluded.monto_pendiente,
      estado = excluded.estado,
      fecha_vencimiento = excluded.fecha_vencimiento,
      fecha_emision = excluded.fecha_emision,
      observacion = excluded.observacion
  `);
  for (const c of rows) {
    if (!c || typeof c !== "object" || !c.id || !c.customer_id) continue;
    if (hasPendingCloudWrite(db, tenantId, "cuentas_cobrar", String(c.id))) continue;
    const branchId = typeof c.sucursal_id === "string" && c.sucursal_id.trim() ? c.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");
    ensureCustomer.run(String(c.customer_id), tenantId);
    const montoTotal = cloudAmount(c.monto_total);
    const montoPendiente = Math.max(0, montoTotal - cloudAmount(c.monto_pagado));
    const facturaId = c.factura_id && facturaExists.get(String(c.factura_id), tenantId) ? String(c.factura_id) : null;
    stmt.run(
      String(c.id),
      tenantId,
      branchId,
      facturaId,
      String(c.customer_id),
      montoTotal,
      montoPendiente,
      mapCuentaEstadoToLocal(c.estado, montoTotal, montoPendiente),
      c.fecha_vencimiento ? String(c.fecha_vencimiento) : null,
      c.fecha_emision ? String(c.fecha_emision) : null,
      c.observacion ? String(c.observacion) : null,
    );
  }
}

/** Applies cloud accounts payable into the local mirror (monto_pagado→monto_pendiente). */
export function applyCloudPayableRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  const ensureProveedor = db.prepare("INSERT OR IGNORE INTO proveedores (id, tenant_id, name) VALUES (?, ?, 'Proveedor')");
  const compraExists = db.prepare("SELECT 1 FROM compras WHERE id = ? AND tenant_id = ?");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const stmt = db.prepare(`
    INSERT INTO cuentas_pagar (id, tenant_id, sucursal_id, compra_id, proveedor_id, monto_total, monto_pendiente, estado, fecha_vencimiento, fecha_emision, observacion)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      compra_id = excluded.compra_id,
      proveedor_id = excluded.proveedor_id,
      monto_total = excluded.monto_total,
      monto_pendiente = excluded.monto_pendiente,
      estado = excluded.estado,
      fecha_vencimiento = excluded.fecha_vencimiento,
      fecha_emision = excluded.fecha_emision,
      observacion = excluded.observacion
  `);
  for (const c of rows) {
    if (!c || typeof c !== "object" || !c.id || !c.proveedor_id) continue;
    if (hasPendingCloudWrite(db, tenantId, "cuentas_pagar", String(c.id))) continue;
    const branchId = typeof c.sucursal_id === "string" && c.sucursal_id.trim() ? c.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");
    ensureProveedor.run(String(c.proveedor_id), tenantId);
    const montoTotal = cloudAmount(c.monto_total);
    const montoPendiente = Math.max(0, montoTotal - cloudAmount(c.monto_pagado));
    const compraId = c.compra_id && compraExists.get(String(c.compra_id), tenantId) ? String(c.compra_id) : null;
    stmt.run(
      String(c.id),
      tenantId,
      branchId,
      compraId,
      String(c.proveedor_id),
      montoTotal,
      montoPendiente,
      mapCuentaEstadoToLocal(c.estado, montoTotal, montoPendiente),
      c.fecha_vencimiento ? String(c.fecha_vencimiento) : null,
      c.fecha_emision ? String(c.fecha_emision) : null,
      c.observacion ? String(c.observacion) : null,
    );
  }
}

/** Applies cloud receivable payments; skips a payment whose parent account is not local yet. */
export function applyCloudCxcPagoRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  applyCloudPagoRows(db, tenantId, rows, "cxc_pagos", "cuenta_cobrar_id", "cuentas_cobrar", defaultBranchId);
}

/** Applies cloud payable payments; skips a payment whose parent account is not local yet. */
export function applyCloudCxpPagoRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  applyCloudPagoRows(db, tenantId, rows, "cxp_pagos", "cuenta_pagar_id", "cuentas_pagar", defaultBranchId);
}

export function applyCloudMesasEstadoRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const deleteDuplicateTable = db.prepare("DELETE FROM mesas_estado WHERE tenant_id = ? AND sucursal_id = ? AND table_number = ? AND id <> ?");
  const stmt = db.prepare(`
    INSERT INTO mesas_estado (id, tenant_id, sucursal_id, table_number, state, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      table_number = excluded.table_number,
      state = excluded.state,
      updated_at = excluded.updated_at
  `);
  for (const m of rows) {
    if (!m || typeof m !== "object" || !m.id) continue;
    if (hasPendingCloudWrite(db, tenantId, "mesas_estado", String(m.id))) continue;
    const branchId = typeof m.sucursal_id === "string" && m.sucursal_id.trim() ? m.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");
    const tableNum = m.table_number != null ? Number(m.table_number) : (Number.isFinite(Number(m.id)) ? Number(m.id) : null);
    if (!tableNum || tableNum <= 0) continue;
    const rawState = typeof m.state === "string" ? m.state : (typeof m.estado === "string" ? m.estado : "");
    const stateStr = (rawState === "occupied" || rawState === "ocupada") ? "occupied" : "free";
    deleteDuplicateTable.run(tenantId, branchId, tableNum, String(m.id));
    stmt.run(
      String(m.id),
      tenantId,
      branchId,
      tableNum,
      stateStr,
      m.created_at ? String(m.created_at) : new Date().toISOString(),
      m.updated_at ? String(m.updated_at) : new Date().toISOString(),
    );
  }
}

export function applyCloudCocinaEstadoRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const stmt = db.prepare(`
    INSERT INTO cocina_estado (id, tenant_id, sucursal_id, is_open)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      is_open = excluded.is_open
  `);
  for (const c of rows) {
    if (!c || typeof c !== "object" || !c.id) continue;
    if (hasPendingCloudWrite(db, tenantId, "cocina_estado", String(c.id))) continue;
    const branchId = typeof c.sucursal_id === "string" && c.sucursal_id.trim() ? c.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");
    stmt.run(
      String(c.id),
      tenantId,
      branchId,
      c.is_open === 1 || c.is_open === true ? 1 : 0
    );
  }
}

export function applyCloudComandaRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const stmt = db.prepare(`
    INSERT INTO comandas (id, tenant_id, sucursal_id, numero_comanda, mesa_id, mesa_numero, state, estado, items, notas, creado_por, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      numero_comanda = excluded.numero_comanda,
      mesa_id = excluded.mesa_id,
      mesa_numero = excluded.mesa_numero,
      state = excluded.state,
      estado = excluded.estado,
      items = excluded.items,
      notas = excluded.notas,
      creado_por = excluded.creado_por,
      updated_at = excluded.updated_at
  `);
  const stateMap: Record<string, string> = {
    pendiente: "pending",
    en_preparacion: "preparing",
    listo: "ready",
    entregado: "delivered",
  };
  for (const c of rows) {
    if (!c || typeof c !== "object" || !c.id) continue;
    if (hasPendingCloudWrite(db, tenantId, "comandas", String(c.id))) continue;
    const branchId = typeof c.sucursal_id === "string" && c.sucursal_id.trim() ? c.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");
    const itemsStr = c.items == null ? null : (typeof c.items === "string" ? c.items : JSON.stringify(c.items));
    const estado = c.estado ? String(c.estado) : "pendiente";
    const state = stateMap[estado] || "pending";
    const mesaNum = c.mesa_numero != null && Number(c.mesa_numero) > 0 ? Number(c.mesa_numero) : null;
    let resolvedMesaId: string | null = null;
    if (c.mesa_id) {
      const byId = db.prepare("SELECT id FROM mesas_estado WHERE id = ?").get(String(c.mesa_id)) as { id: string } | undefined;
      if (byId) resolvedMesaId = byId.id;
    }
    if (!resolvedMesaId && mesaNum != null) {
      const byNum = db.prepare("SELECT id FROM mesas_estado WHERE tenant_id = ? AND sucursal_id = ? AND table_number = ?")
        .get(tenantId, branchId, mesaNum) as { id: string } | undefined;
      if (byNum) {
        resolvedMesaId = byNum.id;
      } else {
        const candidateId = c.mesa_id ? String(c.mesa_id) : `mesa_${branchId}_${mesaNum}`;
        db.prepare("INSERT OR IGNORE INTO mesas_estado (id, tenant_id, sucursal_id, table_number, state) VALUES (?, ?, ?, ?, 'free')")
          .run(candidateId, tenantId, branchId, mesaNum);
        const check = db.prepare("SELECT id FROM mesas_estado WHERE tenant_id = ? AND sucursal_id = ? AND table_number = ?")
          .get(tenantId, branchId, mesaNum) as { id: string } | undefined;
        resolvedMesaId = check?.id ?? null;
      }
    }
    stmt.run(
      String(c.id),
      tenantId,
      branchId,
      c.numero_comanda != null ? Number(c.numero_comanda) : null,
      resolvedMesaId,
      mesaNum,
      state,
      estado,
      itemsStr,
      c.notas ? String(c.notas) : null,
      c.creado_por ? String(c.creado_por) : null,
      c.created_at ? String(c.created_at) : new Date().toISOString(),
      c.updated_at ? String(c.updated_at) : new Date().toISOString(),
    );
  }
}

export function applyCloudConsumoRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  defaultBranchId = "main-process-default",
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const stmt = db.prepare(`
    INSERT INTO consumos (id, tenant_id, sucursal_id, comanda_id, plato_id, name, nombre, quantity, cantidad, unit_price, precio_unitario, subtotal, tipo, state, estado, factura_id, mesa_numero, opciones, created_by_auth_user_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      comanda_id = excluded.comanda_id,
      plato_id = excluded.plato_id,
      name = excluded.name,
      nombre = excluded.nombre,
      quantity = excluded.quantity,
      cantidad = excluded.cantidad,
      unit_price = excluded.unit_price,
      precio_unitario = excluded.precio_unitario,
      subtotal = excluded.subtotal,
      tipo = excluded.tipo,
      state = CASE WHEN consumos.estado = 'pagado' THEN consumos.state ELSE excluded.state END,
      estado = CASE WHEN consumos.estado = 'pagado' THEN 'pagado' ELSE excluded.estado END,
      factura_id = COALESCE(consumos.factura_id, excluded.factura_id),
      mesa_numero = excluded.mesa_numero,
      opciones = excluded.opciones,
      created_by_auth_user_id = excluded.created_by_auth_user_id,
      updated_at = excluded.updated_at
  `);
  const stateMap: Record<string, string> = {
    pendiente: "sent_to_kitchen",
    en_preparacion: "sent_to_kitchen",
    listo: "ready",
    entregado: "delivered",
    pagado: "delivered",
  };
  for (const c of rows) {
    if (!c || typeof c !== "object" || !c.id) continue;
    if (hasPendingCloudWrite(db, tenantId, "consumos", String(c.id))) continue;
    const branchId = typeof c.sucursal_id === "string" && c.sucursal_id.trim() ? c.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");
    if (c.comanda_id) {
      db.prepare("INSERT OR IGNORE INTO comandas (id, tenant_id, sucursal_id, mesa_id, mesa_numero, state) VALUES (?, ?, ?, NULL, NULL, 'pending')").run(String(c.comanda_id), tenantId, branchId);
    }
    const cant = Number(c.cantidad ?? c.quantity);
    const cantidad = Number.isFinite(cant) && cant > 0 ? Math.round(cant) : 1;
    const precio = Number(c.precio_unitario ?? c.unit_price);
    const precioUnitario = Number.isFinite(precio) && precio >= 0 ? precio : 0;
    const sub = Number(c.subtotal);
    const subtotal = Number.isFinite(sub) && sub >= 0 ? sub : cantidad * precioUnitario;
    const itemName = c.nombre ? String(c.nombre) : (c.name ? String(c.name) : "Item");
    const estado = c.estado ? String(c.estado) : "pendiente";
    const state = stateMap[estado] || "sent_to_kitchen";
    const opcionesStr = c.opciones == null
      ? null
      : (typeof c.opciones === "string"
        ? (c.opciones.trim() ? c.opciones : null)
        : JSON.stringify(c.opciones));

    stmt.run(
      String(c.id),
      tenantId,
      branchId,
      c.comanda_id ? String(c.comanda_id) : null,
      c.plato_id != null ? String(c.plato_id) : null,
      itemName,
      itemName,
      cantidad,
      cantidad,
      precioUnitario,
      precioUnitario,
      subtotal,
      c.tipo ? String(c.tipo) : "plato",
      state,
      estado,
      c.factura_id ? String(c.factura_id) : null,
      c.mesa_numero != null ? Number(c.mesa_numero) : null,
      opcionesStr,
      c.created_by_auth_user_id ? String(c.created_by_auth_user_id) : null,
      c.created_at ? String(c.created_at) : new Date().toISOString(),
      c.updated_at ? String(c.updated_at) : new Date().toISOString(),
    );
  }
}

function applyCloudPagoRows(
  db: DatabaseSync,
  tenantId: string,
  rows: Array<Record<string, unknown>>,
  table: "cxc_pagos" | "cxp_pagos",
  parentColumn: "cuenta_cobrar_id" | "cuenta_pagar_id",
  parentTable: "cuentas_cobrar" | "cuentas_pagar",
  defaultBranchId: string,
): void {
  const ensureBranch = db.prepare("INSERT OR IGNORE INTO sucursales (id, tenant_id, name) VALUES (?, ?, ?)");
  ensureBranch.run(defaultBranchId, tenantId, "Principal");
  const parentExists = db.prepare(`SELECT 1 FROM ${parentTable} WHERE id = ? AND tenant_id = ?`);
  // Both cxc_pagos and cxp_pagos carry notas/cycle_id/created_by_auth_user_id after
  // schema evolution. cycle_id is load-bearing for cxc (the cierre attributes a
  // pulled cash collection to the open cycle by it); kept for both for parity.
  const extended = table === "cxc_pagos" || table === "cxp_pagos";
  const stmt = db.prepare(extended ? `
    INSERT INTO ${table} (id, tenant_id, sucursal_id, ${parentColumn}, monto, metodo_pago, fecha_pago, notas, cycle_id, created_by_auth_user_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      ${parentColumn} = excluded.${parentColumn},
      monto = excluded.monto,
      metodo_pago = excluded.metodo_pago,
      fecha_pago = excluded.fecha_pago,
      notas = excluded.notas,
      cycle_id = excluded.cycle_id,
      created_by_auth_user_id = excluded.created_by_auth_user_id
  ` : `
    INSERT INTO ${table} (id, tenant_id, sucursal_id, ${parentColumn}, monto, metodo_pago, fecha_pago)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      sucursal_id = excluded.sucursal_id,
      ${parentColumn} = excluded.${parentColumn},
      monto = excluded.monto,
      metodo_pago = excluded.metodo_pago,
      fecha_pago = excluded.fecha_pago
  `);
  for (const p of rows) {
    if (!p || typeof p !== "object" || !p.id || !p[parentColumn]) continue;
    if (hasPendingCloudWrite(db, tenantId, table, String(p.id))) continue;
    const parentId = String(p[parentColumn]);
    // A payment whose account has not been pulled yet would violate the FK.
    if (!parentExists.get(parentId, tenantId)) continue;
    const monto = Number(p.monto);
    if (!Number.isFinite(monto) || monto <= 0) continue;
    const branchId = typeof p.sucursal_id === "string" && p.sucursal_id.trim() ? p.sucursal_id.trim() : defaultBranchId;
    ensureBranch.run(branchId, tenantId, "Principal");
    const baseArgs: Array<string | number | null> = [
      String(p.id),
      tenantId,
      branchId,
      parentId,
      monto,
      typeof p.metodo_pago === "string" && p.metodo_pago ? p.metodo_pago : "efectivo",
      p.fecha_pago ? String(p.fecha_pago) : new Date().toISOString(),
    ];
    if (extended) {
      baseArgs.push(
        p.notas != null ? String(p.notas) : null,
        p.cycle_id != null ? String(p.cycle_id) : null,
        p.created_by_auth_user_id != null ? String(p.created_by_auth_user_id) : null,
      );
    }
    stmt.run(...baseArgs);
  }
}

function hasPendingCloudWrite(db: DatabaseSync, tenantId: string, table: string, id: string): boolean {
  return Boolean(db.prepare("SELECT 1 FROM sync_outbox WHERE tenant_id=? AND table_name=? AND row_id=? LIMIT 1")
    .get(tenantId, table, id));
}

/** Deletes rows by id from a known synced table (used for cloud tombstones). */
export function applyCloudDeletes(
  db: DatabaseSync,
  tableName: string,
  ids: string[],
  tenantId?: string,
): boolean {
  if (ids.length === 0) return true;
  const allowed = new Set([
    "gastos",
    "gasto_categorias",
    "customers",
    "payroll_employees",
    "payroll_payments",
    "payroll_cloud_adjustments",
    "platos",
    "menu_categories",
    "modifier_groups",
    "modifier_options",
    "plato_modifier_groups",
    "modifier_option_recetas",
    "mesas_estado",
    "cocina_estado",
    "comandas",
    "consumos",
    "compra_fiscal",
    "compras",
  ]);
  if (!allowed.has(tableName)) return false;
  const stmt = db.prepare(`DELETE FROM ${tableName} WHERE id = ?${tenantId ? " AND tenant_id = ?" : ""}`);
  let complete = true;
  for (const id of ids) {
    if (tableName === "compras") {
      if (tenantId) {
        db.prepare("DELETE FROM detalles_compra WHERE compra_id = ? AND tenant_id = ?").run(id, tenantId);
        db.prepare("DELETE FROM movimientos_inventario WHERE compra_id = ? AND tenant_id = ?").run(id, tenantId);
        db.prepare("DELETE FROM compra_fiscal WHERE compra_id = ? AND tenant_id = ?").run(id, tenantId);
        db.prepare("DELETE FROM cuentas_pagar WHERE compra_id = ? AND tenant_id = ?").run(id, tenantId);
        db.prepare("DELETE FROM gastos WHERE compra_id = ? AND tenant_id = ?").run(id, tenantId);
      } else {
        db.prepare("DELETE FROM detalles_compra WHERE compra_id = ?").run(id);
        db.prepare("DELETE FROM movimientos_inventario WHERE compra_id = ?").run(id);
        db.prepare("DELETE FROM compra_fiscal WHERE compra_id = ?").run(id);
        db.prepare("DELETE FROM cuentas_pagar WHERE compra_id = ?").run(id);
        db.prepare("DELETE FROM gastos WHERE compra_id = ?").run(id);
      }
    }
    if (tableName === "payroll_payments") {
      // A retained expense may still be pending locally; keep its parent.
      if (db.prepare("SELECT 1 FROM gastos WHERE payroll_payment_id=?").get(id)) { complete = false; continue; }
      if (db.prepare(`SELECT 1 FROM payroll_payment_adjustments a JOIN sync_outbox o
        ON o.row_id=a.id AND o.tenant_id=a.tenant_id AND o.table_name='payroll_payment_adjustments'
        WHERE a.payment_id=? LIMIT 1`).get(id)) { complete = false; continue; }
      db.prepare("DELETE FROM payroll_payment_adjustments WHERE payment_id=?").run(id);
    }
    if (tableName === "payroll_employees" && db.prepare("SELECT 1 FROM payroll_payments WHERE employee_id=?").get(id)) { complete = false; continue; }
    if (tableName === "gasto_categorias" && db.prepare("SELECT 1 FROM gastos WHERE category_id=?").get(id)) { complete = false; continue; }
    if (tableName === "customers" && db.prepare("SELECT 1 FROM cuentas_cobrar WHERE customer_id=?").get(id)) { complete = false; continue; }
    if (tableName === "payroll_cloud_adjustments") {
      if (tenantId) db.prepare("DELETE FROM payroll_payment_adjustments WHERE id=? AND tenant_id=?").run(id, tenantId);
    }
    if (tableName === "comandas") {
      deleteComandaWithReferences(db, id, tenantId);
      continue;
    }
    if (tenantId) stmt.run(id, tenantId); else stmt.run(id);
  }
  return complete;
}
