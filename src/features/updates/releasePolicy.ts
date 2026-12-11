import { compareVersions } from "./minimumVersion";

/** Last-known minimum, so a register that starts offline still knows it must update. */
export const MIN_VERSION_CACHE_KEY = "cloudix.minDesktopVersion";

/** How often a running app re-reads the policy. */
export const RELEASE_POLICY_POLL_MS = 30 * 60 * 1000;

export type ReleasePolicyRow = { min_desktop_version?: unknown } | null;

export type ReleasePolicyStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

function isValidVersion(value: unknown): value is string {
  return typeof value === "string" && compareVersions(value, value) === 0;
}

function readCache(storage: ReleasePolicyStorage): string | null {
  try {
    const cached = storage.getItem(MIN_VERSION_CACHE_KEY);
    return isValidVersion(cached) ? cached : null;
  } catch {
    return null;
  }
}

function writeCache(storage: ReleasePolicyStorage, value: string): void {
  try {
    storage.setItem(MIN_VERSION_CACHE_KEY, value);
  } catch {
    // Best effort: the cloud value still applies for this session.
  }
}

/**
 * Minimum desktop version: the cloud value when reachable (cached for offline starts), otherwise the
 * last-known one, otherwise null (nobody is forced).
 */
export async function loadMinimumDesktopVersion(input: {
  fetchPolicy: () => Promise<ReleasePolicyRow>;
  storage: ReleasePolicyStorage;
}): Promise<string | null> {
  try {
    const row = await input.fetchPolicy();
    const cloudMinimum = row?.min_desktop_version;
    if (isValidVersion(cloudMinimum)) {
      writeCache(input.storage, cloudMinimum);
      return cloudMinimum;
    }
  } catch {
    // Offline or the table is unreachable: fall back to the last-known minimum.
  }
  return readCache(input.storage);
}
