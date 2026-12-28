import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * Where this computer reads and writes the restaurant's data.
 * - local: SQLite plus background sync.
 * - online: the server is the only source; Desktop keeps printing, drawer, window and updates.
 */
export type DataMode = 'local' | 'online'

export const DATA_MODE_ARGUMENT = '--cloudix-data-mode=online'
export const DATA_MODE_STATUS_CHANNEL = 'data-mode:status'
export const DATA_MODE_SET_CHANNEL = 'data-mode:set'

export interface PendingUpload {
  tenantId: string
  table: string
  count: number
  error: string | null
}

export type SetDataModeResult =
  | { ok: true; restarting: boolean }
  | { ok: false; reason: 'pending' | 'failed'; pending: PendingUpload[] }

const settingsPath = (dataRoot: string) => path.join(dataRoot, 'data-mode.json')

export function readSavedDataMode(dataRoot: string): DataMode {
  try {
    const saved = JSON.parse(fs.readFileSync(settingsPath(dataRoot), 'utf8')) as { mode?: unknown }
    return saved.mode === 'online' ? 'online' : 'local'
  } catch {
    return 'local'
  }
}

export function saveDataMode(dataRoot: string, mode: DataMode): void {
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

/**
 * Everything any business on this computer has not uploaded yet. Uploaded rows are deleted from
 * sync_outbox, so whatever remains is unsent. An unreadable database counts as pending: never
 * assume that sales were uploaded.
 */
export function listPendingUploads(dataRoot: string): PendingUpload[] {
  const directory = path.join(dataRoot, 'tenant-stores')
  if (!fs.existsSync(directory)) return []
  const pending: PendingUpload[] = []
  for (const file of fs.readdirSync(directory).filter((name) => name.endsWith('.sqlite')).sort()) {
    const tenantId = file.slice(0, -'.sqlite'.length)
    let database: DatabaseSync | null = null
    try {
      database = new DatabaseSync(path.join(directory, file), { readOnly: true })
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

/** Online only when it was chosen and nothing is waiting: a leftover sale brings local mode back so it uploads. */
export function resolveStartupDataMode(dataRoot: string): DataMode {
  if (readSavedDataMode(dataRoot) !== 'online') return 'local'
  const pending = listPendingUploads(dataRoot)
  if (pending.length === 0) return 'online'
  console.warn('[dataMode] unsent operations found, starting in local mode', pending.length)
  return 'local'
}

export interface SwitchToOnlineDeps {
  dataRoot: string
  triggerSync: () => Promise<void>
  closeStore: () => void
  restart: () => void
  timeoutMs?: number
  pollMs?: number
}

/** Uploads what is pending, verifies that nothing is left, then saves the mode and restarts. */
export async function switchToOnline(deps: SwitchToOnlineDeps): Promise<SetDataModeResult> {
  const deadline = Date.now() + (deps.timeoutMs ?? 60_000)
  let pending = listPendingUploads(deps.dataRoot)
  while (pending.length > 0 && Date.now() < deadline) {
    await deps.triggerSync().catch((error) => console.error('[dataMode] upload failed', error))
    pending = listPendingUploads(deps.dataRoot)
    if (pending.length > 0) await new Promise((resolve) => setTimeout(resolve, deps.pollMs ?? 1_000))
  }
  if (pending.length > 0) return { ok: false, reason: 'pending', pending }
  try {
    saveDataMode(deps.dataRoot, 'online')
  } catch (error) {
    console.error('[dataMode] could not save the mode', error)
    return { ok: false, reason: 'failed', pending: [] }
  }
  deps.closeStore()
  deps.restart()
  return { ok: true, restarting: true }
}
