import type { AppUpdatePhase } from "./AppUpdateContext";

/**
 * none: no requirement (meets the minimum, or the app cannot self-update).
 * pending: below the minimum, update not downloaded yet. The app stays usable: poor connections
 *   must never stop a restaurant from selling.
 * blocking: below the minimum and the update is downloaded. Installing is the only way forward.
 */
export type MandatoryUpdateState = "none" | "pending" | "blocking";

const VERSION_PATTERN = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;

function parseVersion(value: string): [number, number, number] | null {
  const match = VERSION_PATTERN.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** Numeric x.y.z comparison (pre-release/build suffixes ignored). null when either is not x.y.z. */
export function compareVersions(a: string, b: string): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return 0;
}

/** Unknown or invalid versions never force an update. */
export function isBelowMinimum(current: string, minimum: string | null): boolean {
  if (!minimum) return false;
  const comparison = compareVersions(current, minimum);
  return comparison !== null && comparison < 0;
}

export function resolveMandatoryUpdate(input: {
  belowMinimum: boolean;
  phase: AppUpdatePhase;
}): MandatoryUpdateState {
  if (!input.belowMinimum || input.phase === "unsupported") return "none";
  return input.phase === "ready" ? "blocking" : "pending";
}

/** Below the minimum, the app asks the updater to check this often instead of every 2 hours. */
export const MANDATORY_RECHECK_MS = 10 * 60 * 1000;

/** Ask for a check only when nothing is in flight: idle, or the last attempt failed. */
export function shouldRequestMandatoryCheck(input: {
  mandatoryUpdate: MandatoryUpdateState;
  phase: AppUpdatePhase;
}): boolean {
  return input.mandatoryUpdate === "pending" && (input.phase === "idle" || input.phase === "error");
}

/** Milliseconds until the next allowed check; 0 = check now. */
export function mandatoryRecheckDelay(lastCheckAt: number, now: number): number {
  return Math.max(0, lastCheckAt + MANDATORY_RECHECK_MS - now);
}
