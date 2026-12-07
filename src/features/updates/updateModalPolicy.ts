import type { AppUpdatePhase } from "./AppUpdateContext";

/** "Más tarde" hides the update popup for this long, then it comes back. */
export const UPDATE_SNOOZE_MS = 2 * 60 * 60 * 1000;

/** How often the web build polls `version.json` for a new deploy. */
export const WEB_VERSION_POLL_MS = 5 * 60 * 1000;

export type WebVersionManifest = { version: string; buildId: string };

/**
 * The popup opens by itself only when an update is ready to apply and the user has not
 * snoozed it. Earlier phases (available, downloading) run silently in the background.
 */
export function shouldAutoOpenUpdateModal(input: {
  phase: AppUpdatePhase;
  snoozedUntil: number | null;
  now: number;
}): boolean {
  if (input.phase !== "ready") return false;
  return input.snoozedUntil === null || input.now >= input.snoozedUntil;
}

export function snoozeUntil(now: number): number {
  return now + UPDATE_SNOOZE_MS;
}

export function parseWebVersionManifest(raw: unknown): WebVersionManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const { version, buildId } = raw as Record<string, unknown>;
  if (typeof version !== "string" || typeof buildId !== "string") return null;
  if (!version || !buildId) return null;
  return { version, buildId };
}

/** A different deployed build means new code; an unknown current build (dev, tests) never fires. */
export function isNewWebBuild(currentBuildId: string, manifest: WebVersionManifest | null): boolean {
  if (!currentBuildId || !manifest) return false;
  return manifest.buildId !== currentBuildId;
}
