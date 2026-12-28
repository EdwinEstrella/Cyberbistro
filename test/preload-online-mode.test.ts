import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

/** Runs the packaged preload exactly as Electron does and returns what the page receives. */
function loadPreload(argv: string[]): Record<string, unknown> {
  const exposed: Record<string, Record<string, unknown>> = {};
  const electron = {
    contextBridge: { exposeInMainWorld: (name: string, api: Record<string, unknown>) => { exposed[name] = api; } },
    ipcRenderer: { invoke: vi.fn(), send: vi.fn(), on: vi.fn(), removeListener: vi.fn() },
  };
  vm.runInNewContext(readFileSync(path.resolve("electron/preload.cjs"), "utf8"), {
    require: () => electron,
    process: { argv, versions: {} },
    window: { addEventListener: vi.fn() },
    console,
  });
  return exposed.electronAPI;
}

describe("preload data mode", () => {
  it("exposes every bridge in local mode", () => {
    const api = loadPreload([]);
    expect(api.onlineMode).toBe(false);
    expect(api.commitCheckout).toBeTypeOf("function");
    expect(api.listInvoices).toBeTypeOf("function");
  });

  it("exposes only device features in online mode", () => {
    const api = loadPreload(["--cloudix-data-mode=online"]);
    expect(Object.keys(api).sort()).toEqual([
      "checkForUpdates", "close", "deleteSavedAccount", "downloadUpdate", "ensureInputFocus", "getDataModeStatus",
      "getDeviceSessionPreference", "getOpenAtLogin", "getSavedAccountCredential", "getUpdateState", "getVersions",
      "htmlToPdf", "installUpdate", "listPrinters", "listSavedAccounts", "lookupBusinessRnc", "maximize", "minimize",
      "onUpdateEvents", "onWindowMaximized", "onlineMode", "openCashDrawer", "openCertificationPortal", "openLogsFolder",
      "printThermal", "saveDeviceSessionPreference", "saveSavedAccount", "setDataMode", "setOpenAtLogin",
    ]);
    expect(api.onlineMode).toBe(true);
  });
});
