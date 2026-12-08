import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ BrowserWindow: { getFocusedWindow: vi.fn(), getAllWindows: vi.fn(() => []) }, ipcMain: { on: vi.fn(), handle: vi.fn() } }));
vi.mock("electron-updater", () => ({ autoUpdater: { on: vi.fn(), setFeedURL: vi.fn(), checkForUpdates: vi.fn(), downloadUpdate: vi.fn(), quitAndInstall: vi.fn() } }));
vi.mock("electron-log", () => ({ default: { warn: vi.fn(), error: vi.fn(), info: vi.fn(), transports: { file: {} } } }));

import { autoUpdater } from "electron-updater";
import { setupAutoUpdater } from "../electron/autoUpdater";

describe("setupAutoUpdater", () => {
  const originalToken = process.env.CLOUDIX_UPDATE_TOKEN;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    if (originalToken === undefined) {
      delete process.env.CLOUDIX_UPDATE_TOKEN;
    } else {
      process.env.CLOUDIX_UPDATE_TOKEN = originalToken;
    }
    vi.clearAllMocks();
  });

  it("keeps the packaged public GitHub feed instead of switching to the private feed", () => {
    process.env.CLOUDIX_UPDATE_TOKEN = "dummy-read-only-token";

    setupAutoUpdater(() => null);

    const setFeedURL = vi.mocked(autoUpdater.setFeedURL);
    expect(setFeedURL).not.toHaveBeenCalled();
  });
});

describe("main bundle configuration", () => {
  it("does not embed a CLOUDIX_UPDATE_TOKEN define in the Electron main build", () => {
    const config = fs.readFileSync(path.resolve(process.cwd(), "vite.config.mts"), "utf-8");

    expect(config).not.toContain("CLOUDIX_UPDATE_TOKEN");
  });
});
