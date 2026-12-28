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

interface SavedSettings {
  /** Support can write {"mode":"local"} by hand to keep one computer local. */
  mode: DataMode | null
  /** Rows without an upload entry were already searched for and queued. */
  reviewed: boolean
}

function readSettings(dataRoot: string): SavedSettings {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsPath(dataRoot), 'utf8')) as { mode?: unknown; reviewed?: unknown }
    return {
      mode: saved.mode === 'online' || saved.mode === 'local' ? saved.mode : null,
      reviewed: saved.reviewed === true,
    }
  } catch {
    return { mode: null, reviewed: false }
  }
}

export function readSavedDataMode(dataRoot: string): DataMode | null {
  return readSettings(dataRoot).mode
}

function saveSettings(dataRoot: string, settings: SavedSettings): void {
  const target = settingsPath(dataRoot)
  fs.writeFileSync(`${target}.tmp`, JSON.stringify(settings), 'utf8')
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
  const saved = readSettings(dataRoot)
  if (saved.mode === 'local') return 'local'
  try {
    // Only once: an uploaded purchase can keep its old "pending" mark, and queueing it again on
    // every start would keep the computer local forever.
    if (saved.mode !== 'online' && !saved.reviewed) {
      queueForgottenRows(dataRoot)
      saveSettings(dataRoot, { mode: null, reviewed: true })
    }
    const pending = listPendingUploads(dataRoot)
    if (pending.length > 0) {
      console.warn('[dataMode] datos sin subir, esta sesión sigue en modo local:', pending.map((row) => `${row.table} ${row.count}`).join(', '))
      return 'local'
    }
    if (saved.mode !== 'online') saveSettings(dataRoot, { mode: 'online', reviewed: true })
    return 'online'
  } catch (error) {
    console.error('[dataMode] no se pudo comprobar lo pendiente, sigue en modo local', error)
    return 'local'
  }
}
