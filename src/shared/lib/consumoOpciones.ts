/**
 * Parse a `consumos.opciones` value (JSON string from SQLite or array from PostgREST/IPC)
 * into a normalized array of option snapshot objects, or `null` when absent/invalid.
 */
export function parseConsumoOpciones(raw: unknown): Array<Record<string, unknown>> | null {
  if (raw == null) return null;
  if (Array.isArray(raw)) return raw as Array<Record<string, unknown>>;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      return Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Serialize a `consumos.opciones` value into a JSON array string for SQLite storage,
 * or `null` when absent/invalid.
 */
export function serializeConsumoOpciones(raw: unknown): string | null {
  const parsed = parseConsumoOpciones(raw);
  return parsed ? JSON.stringify(parsed) : null;
}
