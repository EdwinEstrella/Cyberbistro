export const WEB_SAVED_LOGINS_KEY = "cloudix_web_saved_logins";
export const MAX_WEB_SAVED_LOGINS = 10;

export type StorageLike = Pick<Storage, "getItem" | "setItem">;

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

export function readWebSavedLogins(storage: StorageLike): string[] {
  let raw: string | null = null;
  try {
    raw = storage.getItem(WEB_SAVED_LOGINS_KEY);
  } catch {
    return [];
  }

  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  const seen = new Set<string>();
  const emails: string[] = [];

  for (const item of parsed) {
    const normalized = normalizeEmail(item);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    emails.push(normalized);
  }

  return emails;
}

export function rememberWebLogin(storage: StorageLike, email: string): string[] {
  const current = readWebSavedLogins(storage);
  const normalized = normalizeEmail(email);
  if (!normalized) return current;

  const next = [
    normalized,
    ...current.filter((item) => item !== normalized),
  ].slice(0, MAX_WEB_SAVED_LOGINS);

  try {
    storage.setItem(WEB_SAVED_LOGINS_KEY, JSON.stringify(next));
  } catch {
    // Swallow storage write errors (e.g., quota exceeded or restricted storage).
  }

  return next;
}

export function forgetWebLogin(storage: StorageLike, email: string): string[] {
  const current = readWebSavedLogins(storage);
  const normalized = normalizeEmail(email);
  if (!normalized) return current;

  const next = current.filter((item) => item !== normalized);

  try {
    storage.setItem(WEB_SAVED_LOGINS_KEY, JSON.stringify(next));
  } catch {
    // Swallow storage write errors.
  }

  return next;
}
