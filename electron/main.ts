import { app, BrowserWindow, ipcMain, nativeImage, safeStorage, shell } from 'electron'
import type { NativeImage } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import log from 'electron-log'
import { setupAutoUpdater } from './autoUpdater'
import { startLanEdgeServer, type LanEdgeServerHandle } from './lanEdgeServer'
import { ThermalPrintQueue } from './thermalPrintQueue'
import { registerCashPurchaseRepositoryIpc, registerCatalogRepositoryIpc, registerDesktopRepositoryIpc, registerOrdersRepositoryIpc, registerSalesFiscalRepositoryIpc, registerTenantStoreIpc, registerPayrollRepositoryIpc, registerPayrollSyncAccessTokenIpc, registerReceivablesRepositoryIpc, registerPayablesRepositoryIpc, registerSavedAccountIpc, registerExpenseRepositoryIpc, registerCustomerRepositoryIpc, SYNC_DIAGNOSTICS_REPORT_CHANNEL, SYNC_TRIGGER_CHANNEL, SYNC_RETRY_ERRORS_CHANNEL, SYNC_ROW_VERSIONS_CHANNEL, SYNC_OPEN_LOGS_CHANNEL } from './persistence/ipc'
import { PayrollRepository } from './persistence/payrollRepository'
import { PayrollSyncClient, type PayrollAuthorizationContext } from './persistence/payrollSyncClient'
import type { PayrollCommand } from '../src/shared/lib/payrollContracts'
import { TenantStoreController } from './persistence/tenantStore'
import { DesktopRepository } from '../src/shared/lib/desktopRepository'
import { CatalogRepository } from './persistence/catalogRepository'
import { OrdersRepository } from './persistence/ordersRepository'
import { SalesFiscalRepository } from './persistence/salesFiscalRepository'
import { CashPurchaseRepository } from './persistence/cashPurchaseRepository'
import { ReceivablesRepository } from './persistence/receivablesRepository'
import { PayablesRepository } from './persistence/payablesRepository'
import { ExpenseRepository } from './persistence/expenseRepository'
import { CustomerRepository } from './persistence/customerRepository'
import { DeviceAccountDirectory } from './persistence/deviceAccountDirectory'
import { AutoLaunchManager, registerAutoLaunchIpc } from './autoLaunch'
import { DATA_MODE_ARGUMENT, DATA_MODE_SET_CHANNEL, DATA_MODE_STATUS_CHANNEL, listPendingUploads, readSavedDataMode, resolveStartupDataMode, saveDataMode, switchToOnline, type DataMode } from './dataMode'

// Rotating log file for production diagnostics. The global console is NOT
// replaced (that hung the main process on CI runners); sync errors are written
// to the file explicitly by the sync orchestrator. Never log tokens.
log.transports.file.level = 'info'
log.transports.file.maxSize = 5 * 1024 * 1024

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CERTIFICATION_PORTAL_URL = 'https://ecf.dgii.gov.do/certecf/portalcertificacion/Login?ReturnUrl=%2Fcertecf%2Fportalcertificacion'
let mainWindow: BrowserWindow | null = null
let dataMode: DataMode = 'local'
let lanEdgeServer: LanEdgeServerHandle | null = null
let tenantStoreController: TenantStoreController | null = null
let deviceAccountDirectory: DeviceAccountDirectory | null = null
let autoLaunchManager: AutoLaunchManager | null = null
let payrollAuthorizationContext: PayrollAuthorizationContext | null = null
let thermalPrintWindow: BrowserWindow | null = null
let thermalPrintWindowReady: Promise<BrowserWindow> | null = null
const thermalPrintQueue = new ThermalPrintQueue()

// Deshabilitar la aceleración de hardware para evitar bugs de focus/puntero en Windows
// app.disableHardwareAcceleration()

type PrintThermalOptions = {
  html: string
  deviceName?: string
  silent?: boolean
  paperWidthMm?: number
}

type PrintThermalResponse = { ok: boolean; error?: string }

type HtmlToPdfOptions = { html: string; paperWidthMm: number }
type HtmlToPdfResponse = { ok: true; data: Uint8Array } | { ok: false; error: string }

const MM_PER_INCH = 25.4
const CSS_PX_PER_INCH = 96

/**
 * Renders receipt HTML in a short-lived hidden window and returns it as a single continuous
 * PDF page of the roll width, so the exported file looks exactly like the printed receipt.
 */
async function renderHtmlToPdf(opts: HtmlToPdfOptions): Promise<HtmlToPdfResponse> {
  const pdfWin = new BrowserWindow({
    width: 420,
    height: 900,
    show: false,
    skipTaskbar: true,
    backgroundColor: '#ffffff',
    webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: false },
  })
  let timer: NodeJS.Timeout | undefined
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Tiempo de generación del PDF agotado')), 30_000)
    })
    const render = async () => {
      await pdfWin.loadURL('about:blank')
      const heightPx = (await pdfWin.webContents.executeJavaScript(
        `new Promise((resolve) => {
          document.open();
          document.write(${JSON.stringify(opts.html)});
          document.close();
          const pending = Array.from(document.images).filter((img) => !img.complete)
            .map((img) => new Promise((done) => { img.onload = done; img.onerror = done; }));
          Promise.all(pending).then(() => requestAnimationFrame(() => requestAnimationFrame(() =>
            resolve(Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0)))));
        })`,
        true
      )) as number
      const data = await pdfWin.webContents.printToPDF({
        printBackground: true,
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
        pageSize: {
          width: opts.paperWidthMm / MM_PER_INCH,
          height: Math.max(Number(heightPx) || 0, CSS_PX_PER_INCH) / CSS_PX_PER_INCH + 0.2,
        },
      })
      return new Uint8Array(data)
    }
    const data = await Promise.race([render(), timeout])
    return { ok: true, data }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    if (timer) clearTimeout(timer)
    if (!pdfWin.isDestroyed()) pdfWin.destroy()
  }
}

function isHtmlToPdfPayload(v: unknown): v is HtmlToPdfOptions {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return (
    typeof o.html === 'string' &&
    o.html.length > 0 &&
    o.html.length <= 5_000_000 &&
    typeof o.paperWidthMm === 'number' &&
    Number.isFinite(o.paperWidthMm) &&
    o.paperWidthMm >= 40 &&
    o.paperWidthMm <= 120
  )
}

type RncLookupResponse = {
  data: {
    rnc: string
    legalName: string
    tradeName: string
    status: string
  } | null
  error: string | null
}

async function lookupBusinessRnc(rawRnc: unknown): Promise<RncLookupResponse> {
  const rnc = typeof rawRnc === 'string' ? rawRnc.replace(/\D/g, '') : ''
  if (rnc.length !== 9) {
    return { data: null, error: 'Ingresá un RNC válido de 9 dígitos.' }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 10_000)

  try {
    const response = await fetch('https://rnc.megaplus.com.do/api/consulta', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ rnc }),
      signal: controller.signal,
    })
    const payload = await response.json().catch(() => null) as Record<string, unknown> | null

    if (response.status === 404 || payload?.error) {
      return { data: null, error: String(payload?.mensaje || 'No encontramos un negocio registrado con ese RNC.') }
    }

    if (!response.ok || typeof payload?.nombre_razon_social !== 'string') {
      return { data: null, error: 'No pudimos consultar la DGII. Intentá de nuevo.' }
    }

    return {
      data: {
        rnc: typeof payload.cedula_rnc === 'string' ? payload.cedula_rnc : rnc,
        legalName: payload.nombre_razon_social,
        tradeName: typeof payload.nombre_comercial === 'string' ? payload.nombre_comercial : '',
        status: typeof payload.estado === 'string' ? payload.estado : '',
      },
      error: null,
    }
  } catch (error) {
    return {
      data: null,
      error: error instanceof Error && error.name === 'AbortError'
        ? 'La consulta tardó demasiado. Intentá de nuevo.'
        : 'No pudimos conectar con la DGII. Intentá de nuevo.',
    }
  } finally {
    clearTimeout(timeout)
  }
}

function discardThermalPrintWindow(window = thermalPrintWindow): void {
  if (!window) return
  if (thermalPrintWindow === window) {
    thermalPrintWindow = null
    thermalPrintWindowReady = null
  }
  if (!window.isDestroyed()) window.destroy()
}

async function getThermalPrintWindow(): Promise<BrowserWindow> {
  if (thermalPrintWindow && !thermalPrintWindow.isDestroyed() && !thermalPrintWindow.webContents.isDestroyed()) {
    if (thermalPrintWindowReady) return thermalPrintWindowReady
    return thermalPrintWindow
  }

  discardThermalPrintWindow()
  const printWin = new BrowserWindow({
      width: 420,
      height: 900,
      show: false,
      skipTaskbar: true,
      backgroundColor: '#ffffff',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: false,
        // This window is always hidden (show: false). Chromium throttles
        // requestAnimationFrame/timers in hidden windows (~1 Hz), which made the
        // double-rAF "wait for paint" before printing take ~1–2 s per receipt.
        // Disabling background throttling keeps it at full speed so printing is fast.
        backgroundThrottling: false,
      },
  })
  thermalPrintWindow = printWin
  printWin.on('closed', () => {
    if (thermalPrintWindow === printWin) {
      thermalPrintWindow = null
      thermalPrintWindowReady = null
    }
  })
  printWin.webContents.on('render-process-gone', (_event, details) => {
    console.error('thermal print renderer exited:', details.reason)
    discardThermalPrintWindow(printWin)
  })

  let loadTimer: NodeJS.Timeout | undefined
  const ready = Promise.race([
      printWin.loadURL('about:blank'),
      new Promise<never>((_resolve, reject) => {
        loadTimer = setTimeout(() => reject(new Error('Tiempo de carga agotado')), 15_000)
      }),
    ])
    .then(() => printWin)
  thermalPrintWindowReady = ready
  try {
    return await ready
  } catch (error) {
    discardThermalPrintWindow(printWin)
    throw new Error(`No se pudo preparar el renderer térmico: ${error instanceof Error ? error.message : String(error)}`)
  } finally {
    if (loadTimer) clearTimeout(loadTimer)
    if (thermalPrintWindowReady === ready) thermalPrintWindowReady = null
  }
}

async function printHtmlToThermal(opts: PrintThermalOptions): Promise<PrintThermalResponse> {
  return thermalPrintQueue.enqueue(async () => {
    let printWin: BrowserWindow
    try {
      printWin = await getThermalPrintWindow()
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }

    return new Promise((resolve) => {
      let settled = false
      let printStarted = false
      const renderTimer = setTimeout(() => fail('Tiempo de preparación de impresión agotado', true), 45_000)

      const cleanup = () => {
        clearTimeout(renderTimer)
        printWin.removeListener('closed', onRendererDestroyed)
        printWin.webContents.removeListener('render-process-gone', onRendererGone)
        printWin.webContents.removeListener('did-fail-load', onLoadFailed)
      }
      const finish = (response: PrintThermalResponse) => {
        if (settled) return
        settled = true
        cleanup()
        resolve(response)
      }
      const fail = (error: string, discardRenderer: boolean) => {
        if (settled) return
        finish({ ok: false, error })
        if (discardRenderer) discardThermalPrintWindow(printWin)
      }
      const onRendererDestroyed = () => fail('El renderer térmico se cerró antes de completar la impresión', true)
      const onRendererGone = () => fail('El renderer térmico falló antes de completar la impresión', true)
      const onLoadFailed = (_event: Electron.Event, code: number, description: string) => {
        fail(`Carga fallida: ${code} ${description}`, true)
      }

      printWin.once('closed', onRendererDestroyed)
      printWin.webContents.once('render-process-gone', onRendererGone)
      printWin.webContents.once('did-fail-load', onLoadFailed)
      printWin.webContents
        .executeJavaScript(
          `new Promise((resolve) => {
            document.open();
            document.write(${JSON.stringify(opts.html)});
            document.close();
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)));
          })`,
          true
        )
        .then(() => {
          if (settled) return
          printStarted = true
          clearTimeout(renderTimer)
          try {
            printWin.webContents.print(
              {
                silent: Boolean(opts.silent),
                printBackground: true,
                deviceName: opts.deviceName || undefined,
                usePrinterDefaultPageSize: true,
                margins: { marginType: 'none' },
              },
              (success, failureReason) => {
                // Electron confirms handoff to the print subsystem, not paper output.
                if (success) finish({ ok: true })
                else finish({ ok: false, error: String(failureReason || 'Error de impresión') })
              }
            )
          } catch (error) {
            fail(error instanceof Error ? error.message : String(error), true)
          }
        })
        .catch((error) => {
          if (!printStarted) fail(error instanceof Error ? error.message : String(error), true)
        })
    })
  })
}

function focusMainWindowForTextInput(): boolean {
  const win = mainWindow
  if (!win || win.isDestroyed()) return false

  if (win.isMinimized()) win.restore()
  win.setAlwaysOnTop(true)
  win.show()
  win.focus()
  win.webContents.focus()
  win.setAlwaysOnTop(false)
  return win.isFocused() || win.webContents.isFocused()
}

/** Una sola instancia: evita iconos duplicados en la barra de tareas (Windows) y re-enfoca la ventana. */
const gotTheLock = app.requestSingleInstanceLock()
if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    focusMainWindowForTextInput()
  })
}

/** Debe coincidir con `build.appId` en package.json (atajos NSIS + barra de tareas Windows). */
const WINDOWS_APP_USER_MODEL_ID = 'com.edwin.cloudix'

/** Antes de `ready`: el shell de Windows asocia mejor el icono del botón de la barra de tareas. */
if (gotTheLock && process.platform === 'win32') {
  app.setAppUserModelId(WINDOWS_APP_USER_MODEL_ID)
}

/**
 * RelaunchIconResource: el shell usa el icono embebido en el .exe.
 * - Instalado: Cloudix.exe (afterPack + rcedit).
 * - Dev: electron.exe parcheado en postinstall con scripts/patch-dev-electron-icon.cjs.
 */
function windowsTaskbarRelaunchIcon(): { appIconPath: string; appIconIndex: number } {
  return { appIconPath: process.execPath, appIconIndex: 0 }
}

function applyWindowsTaskbarIdentity(win: BrowserWindow) {
  if (process.platform !== 'win32') return
  const { appIconPath, appIconIndex } = windowsTaskbarRelaunchIcon()
  try {
    win.setAppDetails({
      appId: WINDOWS_APP_USER_MODEL_ID,
      appIconPath,
      appIconIndex,
      relaunchCommand: process.execPath,
      relaunchDisplayName: 'Cloudix',
    })
  } catch (e) {
    console.warn('setAppDetails failed:', e)
  }
}

function loadWindowIconImage(): NativeImage | undefined {
  const raw = resolveWindowIconPath()
  const abs = path.resolve(raw)
  if (!fs.existsSync(abs)) return undefined
  const img = nativeImage.createFromPath(abs)
  return img.isEmpty() ? undefined : img
}

/**
 * Windows/macOS: ruta fija a icon.ico (comportamiento alineado con b112a4a; evita fallos de icono en
 * acceso directo / barra de tareas por comprobar exists y caer en PNG dentro del asar).
 * Linux: PNG empaquetado o en dev si existe.
 */
function resolveWindowIconPath(): string {
  if (process.platform === 'linux') {
    const pngPackaged = path.join(process.resourcesPath, 'icon.png')
    const pngDev = path.join(__dirname, '../assets/icons/icon.png')
    if (app.isPackaged && fs.existsSync(pngPackaged)) return pngPackaged
    if (!app.isPackaged && fs.existsSync(pngDev)) return pngDev
  }

  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'icon.ico')
  }
  const fromAppRoot = path.join(app.getAppPath(), 'icon.ico')
  if (fs.existsSync(fromAppRoot)) return fromAppRoot
  return path.join(__dirname, '../icon.ico')
}

function createWindow() {
  const iconImage = loadWindowIconImage()

  mainWindow = new BrowserWindow({
    width: 800,
    height: 600,
    frame: false,
    titleBarStyle: 'hidden',
    ...(iconImage ? { icon: iconImage } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: dataMode === 'online' ? [DATA_MODE_ARGUMENT] : [],
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true
    }
  })

  applyWindowsTaskbarIdentity(mainWindow)

  let focusTimer: NodeJS.Timeout | null = null;
  // Forzar foco en webContents y forzar que Windows redibuje el contexto del caret
  mainWindow.on('focus', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      mainWindow.setAlwaysOnTop(true);
    } catch {}
    if (focusTimer) clearTimeout(focusTimer);
    focusTimer = setTimeout(() => {
      focusTimer = null;
      if (!mainWindow || mainWindow.isDestroyed()) return;
      try {
        mainWindow.setAlwaysOnTop(false);
        if (!mainWindow.webContents.isDestroyed()) {
          mainWindow.webContents.focus();
        }
      } catch {}
    }, 50);
  });

  mainWindow.on('closed', () => {
    if (focusTimer) {
      clearTimeout(focusTimer);
      focusTimer = null;
    }
    mainWindow = null;
    discardThermalPrintWindow()
  });

  // Load from Vite dev server in development, or from files in production
  // VITE_DEV_SERVER_URL is set by vite-plugin-electron during development
  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    const indexPath = path.join(__dirname, '../dist/index.html')
    mainWindow.loadFile(indexPath).catch((err) => {
      console.error('loadFile failed:', indexPath, err)
    })
    mainWindow.webContents.on('did-fail-load', (_e, code, desc, url) => {
      console.error('did-fail-load:', { code, desc, url })
    })
  }

  mainWindow.once('ready-to-show', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    applyWindowsTaskbarIdentity(mainWindow)
    const img = loadWindowIconImage()
    if (img) mainWindow.setIcon(img)
    focusMainWindowForTextInput()
  })

  // Maximize window on startup
  mainWindow.maximize()

  // Notify renderer when window is maximized/unmaximized
  mainWindow.on('maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    try {
      mainWindow.webContents.send('window-maximized', true)
    } catch {}
  })

  mainWindow.on('unmaximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    try {
      mainWindow.webContents.send('window-maximized', false)
    } catch {}
  })
}

if (gotTheLock) {
  ipcMain.handle('window:ensure-input-focus', () => focusMainWindowForTextInput())

  ipcMain.handle('printers:list', async () => {
    const w = mainWindow || BrowserWindow.getAllWindows()[0]
    if (!w) return []
    try {
      const list = await w.webContents.getPrintersAsync()
      return list.map((p) => ({
        name: p.name,
        displayName: p.displayName || p.name,
        description: p.description || '',
        isDefault: Boolean((p as { isDefault?: boolean }).isDefault),
      }))
    } catch (e) {
      console.error('printers:list', e)
      return []
    }
  })

  ipcMain.handle(
    'print:thermal',
    async (_event, opts: PrintThermalOptions): Promise<PrintThermalResponse> => {
      return printHtmlToThermal(opts)
    }
  )

  ipcMain.handle('pdf:from-html', async (_event, opts: unknown): Promise<HtmlToPdfResponse> => {
    if (!isHtmlToPdfPayload(opts)) return { ok: false, error: 'Datos inválidos para generar el PDF' }
    return renderHtmlToPdf(opts)
  })

  ipcMain.handle(
    'cash-drawer:open',
    async (_event, opts: { deviceName?: string; paperWidthMm?: number } = {}): Promise<PrintThermalResponse> => {
      const paperWidthMm = Number.isFinite(opts.paperWidthMm) ? opts.paperWidthMm : 58
      return printHtmlToThermal({
        deviceName: opts.deviceName || undefined,
        silent: true,
        paperWidthMm,
        html: `<!doctype html><html><head><meta charset="utf-8"><style>
          @page { size: ${paperWidthMm}mm 1mm; margin: 0; }
          html, body { width: ${paperWidthMm}mm; height: 1mm; margin: 0; padding: 0; overflow: hidden; background: white; }
        </style></head><body></body></html>`,
      })
    }
  )

  ipcMain.handle('rnc:lookup', (_event, rnc: unknown) => lookupBusinessRnc(rnc))
  ipcMain.handle('external:open-portal', () => shell.openExternal(CERTIFICATION_PORTAL_URL))

  // Window controls handlers (solo instancia principal)
  ipcMain.on('window-minimize', () => {
    console.log('main: window-minimize received')
    if (mainWindow) {
      mainWindow.minimize()
      console.log('main: window minimized')
    }
  })

  ipcMain.on('window-maximize', () => {
    console.log('main: window-maximize received')
    if (mainWindow) {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize()
        console.log('main: window unmaximized')
      } else {
        mainWindow.maximize()
        console.log('main: window maximized')
      }
    }
  })

  ipcMain.on('window-close', () => {
    console.log('main: window-close received')
    if (mainWindow) {
      mainWindow.close()
      console.log('main: window closed')
    }
  })

  app.whenReady().then(async () => {
    dataMode = resolveStartupDataMode(app.getPath('userData'))
    tenantStoreController = new TenantStoreController(app.getPath('userData'))
    tenantStoreController.payrollSync.onPullApplied = (payload) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('local-data-updated', payload);
      }
    };
    tenantStoreController.payrollSync.onGhostCyclesClosed = (closed) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('ghost-cycles-closed', closed);
      }
    };
    deviceAccountDirectory = DeviceAccountDirectory.open(app.getPath('userData'))
    autoLaunchManager = new AutoLaunchManager({
      userDataDir: app.getPath('userData'),
    })
    registerAutoLaunchIpc(ipcMain, autoLaunchManager)
    try {
      // Never let a registry/preferences failure block app startup.
      autoLaunchManager.init()
    } catch (error) {
      console.error('[autoLaunch] init failed', error)
    }
    try {
      // LAN clients work from their own local copy, so they would bypass the server in online mode.
      if (dataMode === 'local') {
        lanEdgeServer = await startLanEdgeServer({
          dataDir: app.getPath('userData'),
          distDir: path.join(__dirname, '../dist'),
        })
      }
    } catch (error) {
      console.error('[Cloudix LAN Edge] no pudo iniciar:', error)
    }

    createWindow()
    void getThermalPrintWindow().catch((error) => {
      console.warn('thermal print renderer prewarm failed:', error)
    })

    if (app.isPackaged) {
      setupAutoUpdater(() => mainWindow)
    } else {
      // En dev `setupAutoUpdater` no corre; el renderer igual llama `getUpdateState()` → IPC sin handler.
      ipcMain.removeHandler('get-update-state')
      ipcMain.handle('get-update-state', () => ({
        phase: 'unsupported' as const,
        remoteVersion: null,
        downloadedVersion: null,
        percent: 0,
        error: '',
      }))
    }

    app.on('activate', () => {
      if (!mainWindow || mainWindow.isDestroyed()) {
        createWindow()
      } else {
        focusMainWindowForTextInput()
      }
    })

    const isTrustedSender = (event: { senderId?: number; sender?: { id: number } }) => {
      const senderId = event.senderId ?? event.sender?.id;
      return Boolean(mainWindow && !mainWindow.isDestroyed() && senderId === mainWindow.webContents.id);
    };

    const restartApp = () => {
      // Let the IPC answer reach the page before closing.
      setTimeout(() => {
        app.relaunch()
        app.quit()
      }, 500)
    }
    ipcMain.handle(DATA_MODE_STATUS_CHANNEL, (event) => {
      if (!isTrustedSender(event)) throw new Error('Untrusted IPC sender')
      return {
        savedMode: readSavedDataMode(app.getPath('userData')),
        pending: dataMode === 'online' ? [] : listPendingUploads(app.getPath('userData')),
      }
    })
    ipcMain.handle(DATA_MODE_SET_CHANNEL, async (event, mode: unknown) => {
      if (!isTrustedSender(event)) throw new Error('Untrusted IPC sender')
      if (mode === 'online') {
        return switchToOnline({
          dataRoot: app.getPath('userData'),
          triggerSync: async () => { await tenantStoreController?.payrollSync.triggerSync() },
          closeStore: () => tenantStoreController?.close(),
          restart: restartApp,
        })
      }
      if (mode !== 'local') throw new Error('Unknown data mode')
      saveDataMode(app.getPath('userData'), 'local')
      restartApp()
      return { ok: true, restarting: true }
    })

    const getStore = (targetTenantId?: string) => {
      let store = tenantStoreController?.getActiveStore();
      const desiredTenantId = targetTenantId || payrollAuthorizationContext?.tenantId;
      if (desiredTenantId && (!store || store.getTenantId() !== desiredTenantId)) {
        store = tenantStoreController?.activate(desiredTenantId) ?? null;
      }
      return store;
    };

    registerTenantStoreIpc({
      ipcMain,
      isTrustedSender,
      getStatus: () => tenantStoreController?.getStatus() ?? ({ tenantId: null, isOpen: false }),
      activateTenant: (tenantId: string) => {
        if (!tenantStoreController) throw new Error('Tenant store is unavailable');
        tenantStoreController.activate(tenantId);
      },
    });

    registerDesktopRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore();
        if (!store) throw new Error('Tenant store is unavailable');
        return new DesktopRepository({ store, branchId: 'main-process-default' });
      },
    });

    ipcMain.handle(SYNC_DIAGNOSTICS_REPORT_CHANNEL, async (event, tenantId?: string) => {
      if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
      return { ok: true, data: tenantStoreController?.getSyncDiagnosticReport(tenantId) ?? null };
    });

    ipcMain.handle(SYNC_TRIGGER_CHANNEL, async (event) => {
      if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
      await tenantStoreController?.payrollSync.triggerSync();
      return { ok: true };
    });

    ipcMain.handle(SYNC_ROW_VERSIONS_CHANNEL, async (event, tenantId: string | undefined, table: string) => {
      if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
      return { ok: true, data: tenantStoreController?.listRowVersions(tenantId, table) ?? [] };
    });

    ipcMain.handle(SYNC_OPEN_LOGS_CHANNEL, async (event) => {
      if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
      const logPath = log.transports.file.getFile().path;
      shell.showItemInFolder(logPath);
      return { ok: true, path: logPath };
    });

    ipcMain.handle(SYNC_RETRY_ERRORS_CHANNEL, async (event, tenantId?: string) => {
      if (!isTrustedSender(event)) throw new Error("Untrusted IPC sender");
      const count = tenantStoreController?.retryFailedOutboxOperations(tenantId) ?? 0;
      return { ok: true, data: { count } };
    });
    registerSavedAccountIpc({
      ipcMain,
      isTrustedSender,
      getDirectory: () => {
        if (!deviceAccountDirectory) throw new Error('Saved account directory is unavailable')
        return deviceAccountDirectory
      },
      isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
      encrypt: (password) => safeStorage.encryptString(password),
      decrypt: (ciphertext) => safeStorage.decryptString(Buffer.from(ciphertext)),
    })

    const triggerSyncAfterLocalWrite = () => {
      tenantStoreController?.payrollSync.triggerSync().catch(console.error);
    };

    registerCatalogRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore()
        if (!store) throw new Error('Tenant store is unavailable')
        const repo = new CatalogRepository({ store, branchId: 'main-process-default' })
        return {
          execute: (command) => {
            const res = repo.execute(command)
            triggerSyncAfterLocalWrite()
            return res
          }
        }
      },
      listCatalog: () => getStore()?.listCatalog() ?? { platos: [], menuCategories: [], sucursales: [], tenant: null, modifierGroups: [], modifierOptions: [], platoModifierGroups: [], modifierOptionRecipes: [] },
      mergeTenantSettings: (tenantId, patch) => getStore()?.mergeLocalTenantSettings(tenantId, patch) ?? false,
      syncCloudPlatos: (platos) => {
        getStore()?.syncCloudPlatos(platos)
      },
    })
    registerOrdersRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore()
        if (!store) throw new Error('Tenant store is unavailable')
        const repo = new OrdersRepository({ store, branchId: 'main-process-default' })
        return {
          execute: (command) => {
            const res = repo.execute(command)
            triggerSyncAfterLocalWrite()
            return res
          }
        }
      },
      listCierres: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listCierres(filter)
      },
      reconcileGhostCycles: async () => {
        return tenantStoreController.payrollSync.reconcileGhostCyclesNow();
      },
      getCycleSyncStatus: (cycleId: string) => {
        return tenantStoreController.getCycleSyncStatus(cycleId);
      },
      listMesasEstado: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listMesasEstado(filter?.sucursalId)
      },
      saveMesaEstado: (payload) => {
        const store = getStore((payload as { tenant_id?: string })?.tenant_id)
        if (!store) throw new Error('Tenant store is unavailable')
        store.saveMesaEstado(payload)
        triggerSyncAfterLocalWrite()
      },
      listCocinaEstado: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listCocinaEstado(filter?.sucursalId)
      },
      listComandas: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listComandas(filter)
      },
      saveComanda: (payload) => {
        const store = getStore((payload as { tenant_id?: string })?.tenant_id)
        if (!store) throw new Error('Tenant store is unavailable')
        store.saveComanda(payload)
        triggerSyncAfterLocalWrite()
      },
      deleteComanda: (req) => {
        const store = getStore(req.tenantId)
        if (!store) throw new Error('Tenant store is unavailable')
        store.deleteComanda(req.comandaId)
        triggerSyncAfterLocalWrite()
      },
      listConsumos: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listConsumos(filter)
      },
      saveConsumo: (payload) => {
        const store = getStore((payload as { tenant_id?: string })?.tenant_id)
        if (!store) throw new Error('Tenant store is unavailable')
        store.saveConsumo(payload)
        triggerSyncAfterLocalWrite()
      },
      deleteConsumo: (req) => {
        const store = getStore(req.tenantId)
        if (!store) throw new Error('Tenant store is unavailable')
        store.deleteConsumo(req.consumoId)
        triggerSyncAfterLocalWrite()
      },
      commitCheckout: (command) => {
        const store = getStore(command.tenantId)
        if (!store) throw new Error('Tenant store is unavailable')
        const result = store.commitCheckout(command)
        triggerSyncAfterLocalWrite()
        return result
      },
    })
    registerSalesFiscalRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore()
        if (!store) throw new Error('Tenant store is unavailable')
        const repo = new SalesFiscalRepository({ store, branchId: 'main-process-default' })
        return {
          execute: (command) => {
            const res = repo.execute(command)
            triggerSyncAfterLocalWrite()
            return res
          }
        }
      },
      listInvoices: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listInvoices(filter)
      },
      reserveInvoiceNumbers: (request) => {
        const store = getStore(request.tenantId)
        if (!store) throw new Error('Tenant store is unavailable')
        return store.reserveInvoiceNumbers(request.count)
      },
      getInvoiceNumberFloor: (request) => {
        const store = getStore(request.tenantId)
        if (!store) throw new Error('Tenant store is unavailable')
        return store.getInvoiceNumberFloor()
      },
      deleteInvoiceLocal: (request) => {
        const store = getStore(request.tenantId)
        if (!store) throw new Error('Tenant store is unavailable')
        store.deleteInvoiceAndTraces(request.invoiceId)
        triggerSyncAfterLocalWrite()
      },
      saveInvoiceLocal: (invoice) => {
        const store = getStore((invoice as { tenant_id?: string })?.tenant_id)
        if (!store) throw new Error('Tenant store is unavailable')
        store.saveInvoice(invoice)
        triggerSyncAfterLocalWrite()
      },
      updateInvoiceHeaderLocal: (request) => {
        const store = getStore(request.tenantId)
        if (!store) throw new Error('Tenant store is unavailable')
        const result = store.updateInvoiceHeader(request.invoiceId, request.changes)
        if (result.ok && result.changed) triggerSyncAfterLocalWrite()
        return result
      },
    })
    registerCashPurchaseRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore()
        if (!store) throw new Error('Tenant store is unavailable')
        const repo = new CashPurchaseRepository({ store, branchId: 'main-process-default' })
        return {
          execute: (command) => {
            const res = repo.execute(command)
            triggerSyncAfterLocalWrite()
            return res
          }
        }
      },
      listCompras: (filter) => {
        const store = tenantStoreController?.getActiveStore()
        if (!store) return []
        return store.listCompras(filter)
      }
    })
    registerReceivablesRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore()
        if (!store) throw new Error('Tenant store is unavailable')
        const repo = new ReceivablesRepository({ store, branchId: 'main-process-default' })
        return {
          execute: (command) => {
            const res = repo.execute(command)
            triggerSyncAfterLocalWrite()
            return res
          }
        }
      },
      listCuentasCobrar: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listCuentasCobrar(filter)
      },
      listCxcPagos: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listCxcPagos(filter)
      },
    })
    registerPayablesRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore()
        if (!store) throw new Error('Tenant store is unavailable')
        const repo = new PayablesRepository({ store, branchId: 'main-process-default' })
        return {
          execute: (command) => {
            const res = repo.execute(command)
            triggerSyncAfterLocalWrite()
            return res
          }
        }
      },
      listCuentasPagar: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listCuentasPagar(filter)
      },
      listCxpPagos: (filter) => {
        const store = getStore((filter as { tenantId?: string })?.tenantId)
        if (!store) return []
        return store.listCxpPagos(filter)
      },
    })
    registerExpenseRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore()
        if (!store) throw new Error('Tenant store is unavailable')
        const repo = new ExpenseRepository({ store, branchId: 'main-process-default' })
        return {
          execute: (command) => {
            const res = repo.execute(command)
            triggerSyncAfterLocalWrite()
            return res
          }
        }
      },
      listExpenses: (filter) => {
        const store = getStore((filter as any)?.tenantId)
        if (!store) return []
        return store.listExpenses(filter)
      },
      listCategories: () => {
        const store = getStore()
        if (!store) return []
        return store.listExpenseCategories()
      },
      syncCloudExpenses: (expenses, branchId) => {
        getStore()?.syncCloudExpenses(expenses, branchId)
      },
      syncCloudExpenseCategories: (categories) => {
        getStore()?.syncCloudExpenseCategories(categories)
      },
    })
    registerCustomerRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getRepository: () => {
        const store = getStore()
        if (!store) throw new Error('Tenant store is unavailable')
        const repo = new CustomerRepository({ store, branchId: 'main-process-default' })
        return {
          execute: (command) => {
            const res = repo.execute(command)
            triggerSyncAfterLocalWrite()
            return res
          }
        }
      },
      listCustomers: () => {
        const store = getStore()
        if (!store) return []
        return store.listCustomers()
      },
      syncCloudCustomers: (customers) => {
        getStore()?.syncCloudCustomers(customers)
      },
    })
    registerPayrollRepositoryIpc({
      ipcMain,
      isTrustedSender,
      getAuthorizationContext: (commandTenantId?: string) => {
        if (payrollAuthorizationContext && (!commandTenantId || payrollAuthorizationContext.tenantId === commandTenantId)) {
          return payrollAuthorizationContext
        }
        if (commandTenantId && tenantStoreController) {
          try {
            const store = tenantStoreController.getActiveStore()?.getTenantId() === commandTenantId
              ? tenantStoreController.getActiveStore()!
              : tenantStoreController.activate(commandTenantId)
            const branches = (store.getDatabase().prepare(
              "SELECT id FROM sucursales WHERE tenant_id = ?"
            ).all(commandTenantId) as Array<{ id: string }>).map(b => b.id)
            if (branches.length > 0) {
              return {
                tenantId: commandTenantId,
                allowedBranchIds: branches,
              }
            }
          } catch {
            // fallback
          }
        }
        return payrollAuthorizationContext
      },
      executeCommand: async (command: PayrollCommand) => {
        if (!tenantStoreController) throw new Error('Tenant store is unavailable')
        let store = tenantStoreController.getActiveStore()
        if (!store || store.getTenantId() !== command.tenantId) {
          store = tenantStoreController.activate(command.tenantId)
        }
        const repo = new PayrollRepository(store.getDatabase())
        
        switch (command.type) {
          case 'payroll.getEmployees': {
            return { type: 'payroll.employees', employees: repo.getEmployees(command.tenantId, command.sucursalId) }
          }
          case 'payroll.getPayments': {
            return { type: 'payroll.payments', payments: repo.getPayments(command.tenantId, command.sucursalId, command.employeeId) }
          }
          case 'payroll.upsertEmployee': {
            const result = { type: 'payroll.employeeSaved', id: repo.upsertEmployee(command.tenantId, command.sucursalId, command.employee) } as const;
            tenantStoreController?.payrollSync.triggerSync().catch(console.error);
            return result;
          }
          case 'payroll.disableEmployee':
            repo.disableEmployee(command.tenantId, command.sucursalId, command.employeeId)
            tenantStoreController?.payrollSync.triggerSync().catch(console.error);
            return { type: 'payroll.success' }
          case 'payroll.getPaymentContext': {
            return { type: 'payroll.paymentContext', context: repo.getPaymentContext(command.tenantId, command.sucursalId, command.payload) }
          }
          case 'payroll.createPayment': {
            const result = repo.createPayment(command.tenantId, command.sucursalId, command.payload)
            tenantStoreController?.payrollSync.triggerSync().catch(console.error);
            return { type: 'payroll.paymentCommitted', ...result }
          }
          case 'payroll.deletePayment': {
            repo.deletePayment(command.tenantId, command.sucursalId, command.paymentId)
            tenantStoreController?.payrollSync.triggerSync().catch(console.error);
            return { type: 'payroll.paymentDeleted', paymentId: command.paymentId }
          }
          default:
            throw new Error(`Unknown payroll command: ${(command as any).type}`)
        }
      }
    })
    registerPayrollSyncAccessTokenIpc({
      ipcMain,
      isTrustedSender,
      setAccessToken: async (accessToken) => {
        payrollAuthorizationContext = null
        tenantStoreController?.payrollSync.setAccessToken(accessToken)
        if (!accessToken) return

        payrollAuthorizationContext = await new PayrollSyncClient(undefined, accessToken).resolveAuthorizationContext()
        if (payrollAuthorizationContext?.tenantId && tenantStoreController) {
          try {
            tenantStoreController.activate(payrollAuthorizationContext.tenantId)
          } catch (e) {
            console.error('Failed to activate tenant from session context:', e)
          }
        }
        tenantStoreController?.payrollSync.triggerSync().catch(console.error)
      },
    })
  })

  app.on('before-quit', () => {
    discardThermalPrintWindow()
    tenantStoreController?.close()
    tenantStoreController = null
    payrollAuthorizationContext = null
    deviceAccountDirectory?.close()
    deviceAccountDirectory = null
    void lanEdgeServer?.close()
    lanEdgeServer = null
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit()
    }
  })
}
