/**
 * In-app speed meter. Times every Supabase request in memory only: nothing is
 * stored or sent, and only the table/function name is kept (never filters or data).
 */
export interface PerfSample {
  name: string;
  ms: number;
  ok: boolean;
  at: number;
}

export interface PerfRow {
  name: string;
  count: number;
  errors: number;
  p50: number;
  p95: number;
  max: number;
}

export type SpeedRating = "rapido" | "aceptable" | "lento";

const MAX_SAMPLES = 500;
const samples: PerfSample[] = [];
const listeners = new Set<() => void>();

/** `/rest/v1/facturas?tenant_id=eq.x` + GET -> `GET facturas`. Query strings are dropped. */
export function describeRequest(url: string, method = "GET"): string {
  let path = url.split(/[?#]/)[0];
  try {
    path = new URL(url, "http://localhost").pathname;
  } catch {
    // Keep the raw path.
  }
  const rpc = path.match(/\/rest\/v1\/rpc\/([^/]+)/);
  if (rpc) return `función ${rpc[1]}`;
  const table = path.match(/\/rest\/v1\/([^/]+)/);
  if (table) return `${method.toUpperCase()} ${table[1]}`;
  const service = path.match(/\/(auth|storage|functions)\/v1\/([^/]+)/);
  return service ? `${service[1]} ${service[2]}` : "otro";
}

export function recordRequest(sample: PerfSample): void {
  samples.push(sample);
  if (samples.length > MAX_SAMPLES) samples.shift();
  for (const listener of listeners) listener();
}

export async function measureRequest(
  url: string,
  method: string | undefined,
  run: () => Promise<Response>,
): Promise<Response> {
  const start = performance.now();
  let ok = false;
  try {
    const response = await run();
    ok = response.ok;
    return response;
  } finally {
    recordRequest({ name: describeRequest(url, method), ms: performance.now() - start, ok, at: Date.now() });
  }
}

export function percentile(values: readonly number[], fraction: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

function toRow(name: string, list: readonly PerfSample[]): PerfRow {
  const times = list.map((sample) => sample.ms);
  return {
    name,
    count: list.length,
    errors: list.filter((sample) => !sample.ok).length,
    p50: Math.round(percentile(times, 0.5)),
    p95: Math.round(percentile(times, 0.95)),
    max: Math.round(percentile(times, 1)),
  };
}

/** Overall figures plus one row per operation, slowest first. */
export function summarizePerf(list: readonly PerfSample[] = samples): { overall: PerfRow; rows: PerfRow[] } {
  const groups = new Map<string, PerfSample[]>();
  for (const sample of list) groups.set(sample.name, [...(groups.get(sample.name) ?? []), sample]);
  const rows = [...groups].map(([name, group]) => toRow(name, group)).sort((a, b) => b.p95 - a.p95);
  return { overall: toRow("Todo", list), rows };
}

/** Under 300 ms feels immediate; over 800 ms users notice the wait. */
export function rateSpeed(ms: number): SpeedRating {
  if (ms <= 300) return "rapido";
  return ms <= 800 ? "aceptable" : "lento";
}

export function clearPerfSamples(): void {
  samples.length = 0;
  for (const listener of listeners) listener();
}

export function subscribePerf(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
