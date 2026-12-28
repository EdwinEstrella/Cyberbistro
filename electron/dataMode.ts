import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { PendingUpload } from '../src/shared/lib/dataModeContracts'
import { TenantStore } from './persistence/tenantStore'

/**
 * Where this computer reads and writes the restaurant's data.
 * - local: SQLite plus background sync. Transitional: only kept until everything is uploaded.
 * - online: the server is the only source; Desktop keeps printing, drawer, window and updates.
 *
 * The move is automatic and only happens while the app is opening, never in the middle of a sale:
 * nothing left to upload -> online; something left -> one more local session that uploads it.
 */
export type DataMode = 'local' | 'online'

export const DATA_MODE_ARGUMENT = '--cloudix-data-mode=online'
export const DATA_MODE_STATUS_CHANNEL = 'data-mode:status'

const settingsPath = (dataRoot: string) => path.join(dataRoot, 'data-mode.json')

/** What was saved for this computer. Support can write {"mode":"local"} by hand to keep it local. */
export function readSavedDataMode(dataRoot: string): DataMode | null {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsPath(dataRoot), 'utf8')) as { mode?: unknown }
    return saved.mode === 'online' || saved.mode === 'local' ? saved.mode : null
  } catch {
    return null
  }
}

function saveDataMode(dataRoot: string, mode: DataMode): void {
  const target = settingsPath(dataRoot)
  fs.writeFileSync(`${target}.tmp`, JSON.stringify({ mode }), 'utf8')
  fs.renameSync(`${target}.tmp`, target)
}

function describeError(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const text = parsed.message ?? parsed.reason
    return typeof text === 'string' ? text.slice(0, 200) : 'Error al subir'
  } catch {
    return 'Error al subir'
  }
}

function listStoredTenants(dataRoot: string): string[] {
  const directory = path.join(dataRoot, 'tenant-stores')
  if (!fs.existsSync(directory)) return []
  return fs.readdirSync(directory)
    .filter((name) => name.endsWith('.sqlite'))
    .map((name) => name.slice(0, -'.sqlite'.length))
    .sort()
}

/**
 * Everything any business on this computer has not uploaded yet. Uploaded rows are deleted from
 * sync_outbox, so whatever remains is unsent. An unreadable database counts as pending: never
 * assume that sales were uploaded.
 */
export function listPendingUploads(dataRoot: string): PendingUpload[] {
  const directory = path.join(dataRoot, 'tenant-stores')
  const pending: PendingUpload[] = []
  for (const tenantId of listStoredTenants(dataRoot)) {
    let database: DatabaseSync | null = null
    try {
      database = new DatabaseSync(path.join(directory, `${tenantId}.sqlite`), { readOnly: true })
      const rows = database
        .prepare('SELECT table_name, COUNT(*) AS total, MAX(error_json) AS error FROM sync_outbox GROUP BY table_name ORDER BY table_name')
        .all() as Array<{ table_name: string; total: number; error: string | null }>
      for (const row of rows) {
        pending.push({ tenantId, table: row.table_name, count: Number(row.total), error: describeError(row.error) })
      }
    } catch {
      pending.push({ tenantId, table: 'base local', count: 1, error: 'No se pudo leer la base local' })
    } finally {
      database?.close()
    }
  }
  return pending
}

/** Queues rows that an older version saved without an upload entry, so they count as pending. */
function queueForgottenRows(dataRoot: string): void {
  for (const tenantId of listStoredTenants(dataRoot)) {
    // Opening also upgrades older databases and queues unsent fiscal rows.
    const store = TenantStore.open({ dataRoot, tenantId })
    try {
      store.ensureComprasOutboxIntegrity()
    } finally {
      store.close()
    }
  }
}

/** Decides the mode for this session. Any doubt means local, where nothing is lost. */
export function resolveStartupDataMode(dataRoot: string, forced = process.env.CLOUDIX_DATA_MODE): DataMode {
  if (forced === 'local' || forced === 'online') return forced
  const saved = readSavedDataMode(dataRoot)
  if (saved === 'local') return 'local'
  try {
    if (saved !== 'online') queueForgottenRows(dataRoot)
    const pending = listPendingUploads(dataRoot)
    if (pending.length > 0) {
      console.warn('[dataMode] datos sin subir, esta sesión sigue en modo local:', pending.map((row) => `${row.table} ${row.count}`).join(', '))
      return 'local'
    }
    if (saved !== 'online') saveDataMode(dataRoot, 'online')
    return 'online'
  } catch (error) {
    console.error('[dataMode] no se pudo comprobar lo pendiente, sigue en modo local', error)
    return 'local'
  }
}
