'use strict'

const { contextBridge, ipcRenderer } = require('electron')

function isPrintThermalPayload(v) {
  if (v === null || typeof v !== 'object') return false
  if (typeof v.html !== 'string' || v.html.length === 0) return false
  if (v.html.length > 5_000_000) return false
  if (v.deviceName !== undefined && typeof v.deviceName !== 'string') return false
  if (v.silent !== undefined && typeof v.silent !== 'boolean') return false
  if (
    v.paperWidthMm !== undefined &&
    (typeof v.paperWidthMm !== 'number' || !Number.isFinite(v.paperWidthMm))
  ) {
    return false
  }
  return true
}

function isOpenCashDrawerPayload(v) {
  if (v === undefined) return true
  if (v === null || typeof v !== 'object') return false
  if (v.deviceName !== undefined && typeof v.deviceName !== 'string') return false
  if (
    v.paperWidthMm !== undefined &&
    (typeof v.paperWidthMm !== 'number' || !Number.isFinite(v.paperWidthMm))
  ) {
    return false
  }
  return true
}

const onlineMode = process.argv.includes('--cloudix-data-mode=online')

/**
 * The only bridges the page receives in online mode. It is an allowlist on purpose: a data bridge
 * that slipped through would show this computer's old local rows instead of the server's.
 */
const ONLINE_MODE_BRIDGES = new Set([
  'minimize', 'maximize', 'close', 'onWindowMaximized', 'ensureInputFocus', 'getVersions', 'getOpenAtLogin', 'setOpenAtLogin',
  'listSavedAccounts', 'saveSavedAccount', 'getSavedAccountCredential', 'deleteSavedAccount', 'saveDeviceSessionPreference', 'getDeviceSessionPreference',
  'listPrinters', 'printThermal', 'htmlToPdf', 'openCashDrawer', 'lookupBusinessRnc', 'openCertificationPortal', 'openLogsFolder',
  'checkForUpdates', 'downloadUpdate', 'installUpdate', 'getUpdateState', 'onUpdateEvents', 'getDataModeStatus', 'setDataMode',
])

const electronBridges = {
  getDataModeStatus: () => ipcRenderer.invoke('data-mode:status'),
  setDataMode: (mode) => ipcRenderer.invoke('data-mode:set', mode),
  minimize: () => {
    console.log('preload: minimize called')
    ipcRenderer.send('window-minimize')
  },
  maximize: () => {
    console.log('preload: maximize called')
    ipcRenderer.send('window-maximize')
  },
  ensureInputFocus: () => ipcRenderer.invoke('window:ensure-input-focus'),
  getOpenAtLogin: () => ipcRenderer.invoke('app:get-open-at-login'),
  setOpenAtLogin: (enabled) => ipcRenderer.invoke('app:set-open-at-login', enabled),
  getTenantStoreStatus: () => ipcRenderer.invoke('tenant-store:status'),
  activateTenant: (tenantId) => ipcRenderer.invoke('tenant-store:activate', tenantId),
  listSavedAccounts: () => ipcRenderer.invoke('saved-accounts:list'),
  saveSavedAccount: (account) => ipcRenderer.invoke('saved-accounts:save', account),
  getSavedAccountCredential: (id) => ipcRenderer.invoke('saved-accounts:credential', { id }),
  deleteSavedAccount: (id) => ipcRenderer.invoke('saved-accounts:delete', { id }),
  saveDeviceSessionPreference: (preference) => ipcRenderer.invoke('device-session:save-preference', preference),
  getDeviceSessionPreference: (identity) => ipcRenderer.invoke('device-session:read-preference', identity),
  executeCatalogCommand: (command) => ipcRenderer.invoke('catalog-repository:execute', command),
  listCatalog: () => ipcRenderer.invoke('catalog:list'),
  syncCloudPlatos: (platos) => ipcRenderer.invoke('catalog:sync-cloud-platos', platos),
  mergeTenantSettings: (tenantId, patch) => ipcRenderer.invoke('tenant-settings:merge', { tenantId, patch }),
  executeOrdersCommand: (command) => ipcRenderer.invoke('orders-repository:execute', command),
  executeSalesFiscalCommand: (command) => ipcRenderer.invoke('sales-fiscal-repository:execute', command),
  executeCashPurchaseCommand: (command) => ipcRenderer.invoke('cash-purchase-repository:execute', command),
  executePurchaseCommand: (command) => ipcRenderer.invoke('cash-purchase-repository:execute', command),
  listCompras: (filter) => ipcRenderer.invoke('compras:list', filter),
  executePayrollCommand: (command) => ipcRenderer.invoke('payroll-repository:execute', command),
  setPayrollSyncAccessToken: (accessToken) => ipcRenderer.invoke('payroll-sync:set-access-token', accessToken === null ? null : { accessToken }),
  executeReceivablesCommand: (command) => ipcRenderer.invoke('receivables-repository:execute', command),
  executePayablesCommand: (command) => ipcRenderer.invoke('payables-repository:execute', command),
  executeExpenseCommand: (command) => ipcRenderer.invoke('expense-repository:execute', command),
  listExpenses: (filter) => ipcRenderer.invoke('expenses:list', filter),
  listInvoices: (filter) => ipcRenderer.invoke('facturas:list', filter),
  reserveInvoiceNumbers: (request) => ipcRenderer.invoke('facturas:reserve-numbers', request),
  getInvoiceNumberFloor: (request) => ipcRenderer.invoke('facturas:number-floor', request),
  deleteInvoiceLocal: (request) => ipcRenderer.invoke('facturas:delete-local', request),
  saveInvoiceLocal: (invoice) => ipcRenderer.invoke('facturas:save-local', invoice),
  updateInvoiceHeaderLocal: (request) => ipcRenderer.invoke('facturas:update-header', request),
  commitCheckout: (command) => ipcRenderer.invoke('checkout:commit', command),
  listCierres: (filter) => ipcRenderer.invoke('cierres:list', filter),
  reconcileGhostCycles: () => ipcRenderer.invoke('cierres:reconcile-ghost-cycles'),
  cycleSyncStatus: (cycleId) => ipcRenderer.invoke('cierres:cycle-sync-status', cycleId),
  listMesasEstado: (filter) => ipcRenderer.invoke('mesas:list', filter),
  saveMesaEstado: (payload) => ipcRenderer.invoke('mesas:save', payload),
  listCocinaEstado: (filter) => ipcRenderer.invoke('cocina:status', filter),
  listComandas: (filter) => ipcRenderer.invoke('comandas:list', filter),
  saveComanda: (payload) => ipcRenderer.invoke('comandas:save', payload),
  deleteComanda: (payload) => ipcRenderer.invoke('comandas:delete', payload),
  listConsumos: (filter) => ipcRenderer.invoke('consumos:list', filter),
  saveConsumo: (payload) => ipcRenderer.invoke('consumos:save', payload),
  deleteConsumo: (payload) => ipcRenderer.invoke('consumos:delete', payload),
  listCuentasCobrar: (filter) => ipcRenderer.invoke('receivables:list', filter),
  listCxcPagos: (filter) => ipcRenderer.invoke('cxc-pagos:list', filter),
  listCuentasPagar: (filter) => ipcRenderer.invoke('payables:list', filter),
  listCxpPagos: (filter) => ipcRenderer.invoke('cxp-pagos:list', filter),
  listExpenseCategories: () => ipcRenderer.invoke('expense-categories:list'),
  syncCloudExpenses: (expenses, defaultBranchId) => ipcRenderer.invoke('expenses:sync-cloud', expenses, defaultBranchId),
  syncCloudExpenseCategories: (categories) => ipcRenderer.invoke('expense-categories:sync-cloud', categories),
  executeCustomerCommand: (command) => ipcRenderer.invoke('customer-repository:execute', command),
  listCustomers: () => ipcRenderer.invoke('customers:list'),
  syncCloudCustomers: (customers) => ipcRenderer.invoke('customers:sync-cloud', customers),
  getSyncDiagnosticReport: (tenantId) => ipcRenderer.invoke('sync:get-diagnostic-report', tenantId),
  triggerSync: () => ipcRenderer.invoke('sync:trigger'),
  getLocalRowVersions: (tenantId, table) => ipcRenderer.invoke('sync:get-local-row-versions', tenantId, table),
  openLogsFolder: () => ipcRenderer.invoke('sync:open-logs-folder'),
  onLocalDataUpdated: (callback) => {
    const listener = (_, tenantId) => callback(tenantId);
    ipcRenderer.on('local-data-updated', listener);
    return () => ipcRenderer.removeListener('local-data-updated', listener);
  },
  onGhostCyclesClosed: (callback) => {
    const listener = (_, payload) => callback(payload);
    ipcRenderer.on('ghost-cycles-closed', listener);
    return () => ipcRenderer.removeListener('ghost-cycles-closed', listener);
  },
  retryFailedSyncErrors: (tenantId) => ipcRenderer.invoke('sync:retry-errors', tenantId),
  close: () => {
    console.log('preload: close called')
    ipcRenderer.send('window-close')
  },
  getVersions: () => process.versions,
  onWindowMaximized: (callback) => {
    const listener = (_, isMaximized) => callback(isMaximized)
    ipcRenderer.on('window-maximized', listener)
    return () => {
      ipcRenderer.removeListener('window-maximized', listener)
    }
  },
  listPrinters: () => ipcRenderer.invoke('printers:list'),
  printThermal: (opts) => {
    if (!isPrintThermalPayload(opts)) {
      return Promise.resolve({ ok: false, error: 'Payload de impresión inválido' })
    }
    return ipcRenderer.invoke('print:thermal', opts)
  },
  htmlToPdf: (opts) => ipcRenderer.invoke('pdf:from-html', opts),
  openCashDrawer: (opts) => {
    if (!isOpenCashDrawerPayload(opts)) {
      return Promise.resolve({ ok: false, error: 'Payload de caja inválido' })
    }
    return ipcRenderer.invoke('cash-drawer:open', opts ?? {})
  },
  lookupBusinessRnc: (rnc) => {
    if (typeof rnc !== 'string' || rnc.length > 32) {
      return Promise.resolve({ data: null, error: 'RNC inválido.' })
    }
    return ipcRenderer.invoke('rnc:lookup', rnc)
  },
  openCertificationPortal: () => ipcRenderer.invoke('external:open-portal'),
  checkForUpdates: () => {
    ipcRenderer.send('check-for-updates')
  },
  downloadUpdate: () => {
    ipcRenderer.send('download-update')
  },
  installUpdate: () => {
    ipcRenderer.send('install-update')
  },
  getUpdateState: () => ipcRenderer.invoke('get-update-state'),
  onUpdateEvents(handlers) {
    const onChecking = () => handlers.onChecking?.()
    const onAvailable = (_e, info) => handlers.onUpdateAvailable?.(info)
    const onNotAvailable = () => handlers.onUpdateNotAvailable?.()
    const onProgress = (_e, progress) => handlers.onDownloadProgress?.(progress)
    const onDownloaded = (_e, info) => handlers.onUpdateDownloaded?.(info)
    const onError = (_e, payload) => handlers.onUpdateError?.(payload)

    if (handlers.onChecking) ipcRenderer.on('checking-for-update', onChecking)
    if (handlers.onUpdateAvailable) ipcRenderer.on('update-available', onAvailable)
    if (handlers.onUpdateNotAvailable) ipcRenderer.on('update-not-available', onNotAvailable)
    if (handlers.onDownloadProgress) ipcRenderer.on('download-progress', onProgress)
    if (handlers.onUpdateDownloaded) ipcRenderer.on('update-downloaded', onDownloaded)
    if (handlers.onUpdateError) ipcRenderer.on('update-error', onError)

    return () => {
      if (handlers.onChecking) ipcRenderer.removeListener('checking-for-update', onChecking)
      if (handlers.onUpdateAvailable) ipcRenderer.removeListener('update-available', onAvailable)
      if (handlers.onUpdateNotAvailable) ipcRenderer.removeListener('update-not-available', onNotAvailable)
      if (handlers.onDownloadProgress) ipcRenderer.removeListener('download-progress', onProgress)
      if (handlers.onUpdateDownloaded) ipcRenderer.removeListener('update-downloaded', onDownloaded)
      if (handlers.onUpdateError) ipcRenderer.removeListener('update-error', onError)
    }
  },
}

contextBridge.exposeInMainWorld('electronAPI', {
  onlineMode,
  ...Object.fromEntries(
    Object.entries(electronBridges).filter(([name]) => !onlineMode || ONLINE_MODE_BRIDGES.has(name)),
  ),
})

window.addEventListener('DOMContentLoaded', () => {
  const replaceText = (selector, text) => {
    const element = document.getElementById(selector)
    if (element) element.textContent = text
  }
  for (const type of ['chrome', 'node', 'electron']) {
    replaceText(`${type}-version`, process.versions[type])
  }
})
