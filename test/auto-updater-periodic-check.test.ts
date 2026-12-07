import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: vi.fn(), getAllWindows: vi.fn(() => []) }, ipcMain: { on: vi.fn(), handle: vi.fn() } }));
vi.mock("electron-updater", () => ({ autoUpdater: { on: vi.fn(), setFeedURL: vi.fn(), checkForUpdates: vi.fn(), downloadUpdate: vi.fn(), quitAndInstall: vi.fn() } }));
vi.mock("electron-log", () => ({ default: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), transports: { file: {} } } }));

import { PERIODIC_UPDATE_CHECK_MS, shouldRunPeriodicUpdateCheck } from "../electron/autoUpdater";

describe("periodic update check", () => {
  it("re-checks every two hours so an app left open all day still finds new releases", () => {
    expect(PERIODIC_UPDATE_CHECK_MS).toBe(2 * 60 * 60 * 1000);
  });

  it.each(["idle", "error", "available"] as const)("checks again from phase %s", (phase) => {
    expect(shouldRunPeriodicUpdateCheck(phase)).toBe(true);
  });

  it.each(["checking", "downloading", "ready", "unsupported"] as const)(
    "leaves phase %s alone (busy, or an update is already waiting)",
    (phase) => {
      expect(shouldRunPeriodicUpdateCheck(phase)).toBe(false);
    }
  );
});
