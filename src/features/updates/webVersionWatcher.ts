import { isNewWebBuild, parseWebVersionManifest, type WebVersionManifest } from "./updateModalPolicy";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Reads the deployed version.json; any failure (offline, 404, bad JSON) yields null. */
export async function fetchWebVersionManifest(
  baseUrl: string,
  fetchImpl: FetchLike,
  now: number = Date.now()
): Promise<WebVersionManifest | null> {
  try {
    const url = new URL(`version.json?t=${now}`, baseUrl).toString();
    const response = await fetchImpl(url, { cache: "no-store" });
    if (!response.ok) return null;
    return parseWebVersionManifest(await response.json());
  } catch {
    return null;
  }
}

/**
 * Polls version.json and calls onNewVersion once when a build other than the running one is deployed.
 * Returns a stop function. `check` lets callers poll immediately (e.g. when the tab regains focus).
 */
export function watchWebVersion(options: {
  currentBuildId: string;
  baseUrl: string;
  intervalMs: number;
  fetchImpl: FetchLike;
  onNewVersion: (manifest: WebVersionManifest) => void;
}): (() => void) & { check: () => Promise<void> } {
  let stopped = !options.currentBuildId;
  let notified = false;

  const check = async () => {
    if (stopped || notified) return;
    const manifest = await fetchWebVersionManifest(options.baseUrl, options.fetchImpl);
    if (stopped || notified || !manifest) return;
    if (isNewWebBuild(options.currentBuildId, manifest)) {
      notified = true;
      options.onNewVersion(manifest);
    }
  };

  const timer = stopped ? null : setInterval(() => void check(), options.intervalMs);

  const stop = () => {
    stopped = true;
    if (timer) clearInterval(timer);
  };
  return Object.assign(stop, { check });
}
