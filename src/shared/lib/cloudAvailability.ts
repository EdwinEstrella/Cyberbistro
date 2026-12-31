let registeredAnonKey: string | null = null;
let registeredBaseUrl: string | null = null;

/** Registers the anon key so the cloud probe can authenticate against PostgREST. */
export function registerCloudAnonKey(key: string): void {
  registeredAnonKey = key;
}

/** Registers the base URL without importing the Supabase client and creating a module cycle. */
export function registerCloudBaseUrl(baseUrl: string): void {
  registeredBaseUrl = baseUrl;
}

export type CloudCircuitState = "closed" | "open" | "half-open";

export interface CloudAvailabilitySnapshot {
  internetOnline: boolean;
  cloudAvailable: boolean;
  circuitState: CloudCircuitState;
  failures: number;
  lastOkAt: number | null;
  lastFailAt: number | null;
  nextProbeAt: number;
}

const PROBE_TIMEOUT_MS = 2_500;
const CLOSED_CACHE_MS = 15_000;
const OPEN_BACKOFF_MS = [5_000, 15_000, 30_000, 60_000] as const;

let circuitState: CloudCircuitState = "closed";
let failures = 0;
let lastOkAt: number | null = null;
let lastFailAt: number | null = null;
let nextProbeAt = 0;
let inFlightProbe: Promise<boolean> | null = null;

/** Desktop with its own local store. False in online mode, where Desktop behaves like the web app. */
export function isDesktopRuntime(): boolean {
  if (typeof window === "undefined") return false;
  const api = (window as Window & { electronAPI?: { onlineMode?: boolean } }).electronAPI;
  return Boolean(api) && api?.onlineMode !== true;
}

export function isOfflineCapableRuntime(): boolean {
  if (typeof window === "undefined") return false;
  // `window.location` can be absent when `window` is a partial stand-in (e.g. a
  // desktop shell that only exposes `electronAPI`); guard it so offline
  // detection degrades gracefully instead of throwing and being swallowed by a
  // caller's catch, which would misclassify the cloud as available.
  const location = (window as Window & { location?: Location }).location;
  const edgeHosted =
    !!location &&
    (location.protocol === "http:" || location.protocol === "https:") &&
    location.port === "47821";
  return isDesktopRuntime() || edgeHosted || import.meta.env.VITE_ENABLE_WEB_LOCAL_FIRST === "true";
}

export function getCloudAvailabilitySnapshot(): CloudAvailabilitySnapshot {
  const internetOnline = typeof navigator === "undefined" ? true : navigator.onLine;
  return {
    internetOnline,
    cloudAvailable: !isOfflineCapableRuntime() || (internetOnline && circuitState === "closed"),
    circuitState,
    failures,
    lastOkAt,
    lastFailAt,
    nextProbeAt,
  };
}

export function recordCloudSuccess(now = Date.now()): void {
  if (!isOfflineCapableRuntime()) return;
  circuitState = "closed";
  failures = 0;
  lastOkAt = now;
  nextProbeAt = now + CLOSED_CACHE_MS;
}

export function recordCloudFailure(now = Date.now()): void {
  if (!isOfflineCapableRuntime()) return;
  failures += 1;
  circuitState = "open";
  lastFailAt = now;
  const backoff = OPEN_BACKOFF_MS[Math.min(failures - 1, OPEN_BACKOFF_MS.length - 1)];
  nextProbeAt = now + backoff;
}

function getNumericStatus(value: unknown): number | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  for (const key of ["status", "statusCode", "httpStatus"]) {
    const raw = record[key];
    if (typeof raw === "number") return raw;
    if (typeof raw === "string" && raw.trim() !== "") {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

function getErrorText(value: unknown): string {
  if (value instanceof Error) return `${value.name} ${value.message}`.toLowerCase();
  if (typeof value === "string") return value.toLowerCase();
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  return [record.name, record.message, record.details, record.hint, record.code]
    .filter((part): part is string => typeof part === "string")
    .join(" ")
    .toLowerCase();
}

export function isCloudAvailabilityFailure(error: unknown): boolean {
  const status = getNumericStatus(error);
  if (status != null) {
    return status === 0 || status === 408 || status === 429 || status >= 500;
  }

  const text = getErrorText(error);
  if (!text) return false;

  return [
    "aborterror",
    "timeout",
    "timed out",
    "failed to fetch",
    "fetch failed",
    "networkerror",
    "network error",
    "network request failed",
    "connection refused",
    "econnrefused",
    "econnreset",
    "enotfound",
    "etimedout",
    "dns",
    "service unavailable",
    "bad gateway",
    "gateway timeout",
  ].some((needle) => text.includes(needle));
}

async function runCloudProbe(): Promise<boolean> {
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    const url = `${registeredBaseUrl ?? ""}/rest/v1/tenants?select=id&limit=1`;
    const headers: Record<string, string> = {};
    if (registeredAnonKey) {
      headers["apikey"] = registeredAnonKey;
      headers["Authorization"] = `Bearer ${registeredAnonKey}`;
    }
    const response = await fetch(url, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: controller.signal,
    }).catch(async () => {
      // Fallback probe
      return await fetch(`${registeredBaseUrl ?? ""}/`, {
        method: "HEAD",
        cache: "no-store",
        signal: controller.signal,
      });
    });
    return response.status < 500 && response.status !== 404;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function probeCloudAvailability(force = false): Promise<boolean> {
  if (!isOfflineCapableRuntime()) return true;
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    circuitState = "open";
    nextProbeAt = Date.now();
    return false;
  }

  const now = Date.now();
  if (!force && circuitState === "closed" && now < nextProbeAt) return true;
  if (!force && circuitState === "open" && now < nextProbeAt) return false;
  if (inFlightProbe) return inFlightProbe;

  circuitState = circuitState === "open" ? "half-open" : circuitState;
  inFlightProbe = runCloudProbe().then((available) => {
    if (available) recordCloudSuccess();
    else recordCloudFailure();
    return available;
  }).finally(() => {
    inFlightProbe = null;
  });
  return inFlightProbe;
}

export async function isCloudAvailableForDesktop(): Promise<boolean> {
  return probeCloudAvailability(false);
}

export async function isDesktopCloudUnavailable(): Promise<boolean> {
  return isOfflineCapableRuntime() && !(await probeCloudAvailability(false));
}

/**
 * Gate for optional cloud reads/fallbacks on UI critical paths.
 *
 * `navigator.onLine` alone is not enough on desktop: with the backend down
 * (e.g. HTTP 530) Windows still reports connectivity, and any `supabase.from()`
 * awaits `auth.getSession()`, which waits for auth-js to finish refreshing an
 * expired token with exponential backoff (~25s of retries). Checking the cloud
 * circuit first keeps local-first screens from waiting on that.
 * On web (not offline-capable) this is equivalent to `navigator.onLine`.
 */
export async function canAttemptCloudRead(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  return !(await isDesktopCloudUnavailable().catch(() => true));
}
