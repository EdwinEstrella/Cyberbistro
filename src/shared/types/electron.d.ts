export interface ThermalPrinterInfo {
  name: string;
  displayName: string;
  description: string;
  isDefault: boolean;
}

export interface PrintThermalOptions {
  html: string;
  deviceName?: string;
  silent?: boolean;
  paperWidthMm?: number;
}

export interface PrintThermalResponse {
  ok: boolean;
  error?: string;
}

export interface OpenCashDrawerOptions {
  deviceName?: string;
  paperWidthMm?: number;
}

export interface RncLookupResponse {
  data: {
    rnc: string;
    legalName: string;
    tradeName: string;
    status: string;
  } | null;
  error: string | null;
}

export interface UpdateInfoPayload {
  version: string;
  releaseDate?: string;
  releaseNotes?: string | null;
}

export interface DownloadProgressPayload {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

export interface UpdateEventHandlers {
  onChecking?: () => void;
  onUpdateAvailable?: (info: UpdateInfoPayload) => void;
  onUpdateNotAvailable?: () => void;
  onDownloadProgress?: (progress: DownloadProgressPayload) => void;
  onUpdateDownloaded?: (info: UpdateInfoPayload) => void;
  onUpdateError?: (payload: unknown) => void;
}

export interface UpdateStatePayload {
  phase: "idle" | "checking" | "available" | "downloading" | "ready" | "error" | "unsupported";
  remoteVersion: string | null;
  downloadedVersion: string | null;
  percent: number;
  error: string;
}

export interface OpenAtLoginStatus {
  supported: boolean;
  enabled: boolean;
}

export interface LocalDataUpdatedPayload {
  tenantId: string;
  tables: string[];
}

export interface GhostCycleClosedItem {
  id: string;
  cycleNumber: number | null;
  closedAt: string;
  supersededByCycleNumber: number;
  supersededBy?: "later_cycle" | "open_cycle";
}

export type ReconcileGhostCyclesResponse =
  | { ok: true; closed: GhostCycleClosedItem[] }
  | { ok: false; reason: "unavailable" | "error" };

export interface CycleSyncStatusResponse {
  openPushConflict: boolean;
}

export interface ElectronAPI {
  /** True when this computer works directly against the server; the local data bridges are then absent. */
  onlineMode?: boolean;
  getDataModeStatus?: () => Promise<{ savedMode: "local" | "online"; pending: import("../../../electron/dataMode").PendingUpload[] }>;
  setDataMode?: (mode: "local" | "online") => Promise<import("../../../electron/dataMode").SetDataModeResult>;
  getOpenAtLogin?: () => Promise<OpenAtLoginStatus>;
  setOpenAtLogin?: (enabled: boolean) => Promise<OpenAtLoginStatus>;
  minimize: () => void;
  maximize: () => void;
  ensureInputFocus?: () => Promise<boolean>;
  getTenantStoreStatus?: () => Promise<{ ok: true; data: { isOpen: boolean } }>;
  activateTenant?: (tenantId: string) => Promise<{ ok: true; data: { tenantId: string } }>;
  listSavedAccounts?: () => Promise<{ ok: true; data: { encryptionAvailable: boolean; accounts: Array<{ id: string; email: string; hasPassword: boolean }> } }>;
  saveSavedAccount?: (account: { email: string; password: string | null }) => Promise<{ ok: true; data: { id: string; email: string; hasPassword: boolean } }>;
  getSavedAccountCredential?: (id: string) => Promise<{ ok: true; data: { password: string } | null }>;
  deleteSavedAccount?: (id: string) => Promise<{ ok: true }>;
  saveDeviceSessionPreference?: (preference: { tenantId: string; userId: string; allowedBranchIds: string[]; defaultBranchId: string | null }) => Promise<{ ok: true; data: { defaultBranchId: string | null } }>;
  getDeviceSessionPreference?: (identity: { tenantId: string; userId: string }) => Promise<{ ok: true; data: { allowedBranchIds: string[]; defaultBranchId: string | null } | null }>;
  executeCatalogCommand?: (command: import("../lib/catalogContracts").CatalogCommand) => Promise<{ ok: true; data: import("../lib/catalogContracts").CatalogRepositoryResult }>;
  listCatalog?: () => Promise<{ ok: true; data: { platos: Array<Record<string, unknown>>; menuCategories: Array<Record<string, unknown>>; sucursales?: Array<Record<string, unknown>>; tenant?: Record<string, unknown> | null; modifierGroups?: Array<Record<string, unknown>>; modifierOptions?: Array<Record<string, unknown>>; platoModifierGroups?: Array<Record<string, unknown>>; modifierOptionRecipes?: Array<Record<string, unknown>> } }>;
  mergeTenantSettings?: (tenantId: string, patch: Record<string, unknown>) => Promise<{ ok: true; data: { merged: boolean } }>;
  executeOrdersCommand?: (command: import("../lib/ordersContracts").OrdersCommand) => Promise<{ ok: true; data: import("../lib/ordersContracts").OrdersRepositoryResult }>;
  executeSalesFiscalCommand?: (command: import("../../../electron/persistence/salesFiscalRepository").SalesFiscalCommand) => Promise<{ ok: true; data: import("../../../electron/persistence/salesFiscalRepository").SalesFiscalRepositoryResult }>;
  executeCashPurchaseCommand?: (command: import("../../../electron/persistence/cashPurchaseRepository").PurchaseCommand) => Promise<{ ok: true; data: import("../../../electron/persistence/cashPurchaseRepository").PurchaseRepositoryResult }>;
  executePurchaseCommand?: (command: import("../../../electron/persistence/cashPurchaseRepository").PurchaseCommand) => Promise<{ ok: true; data: import("../../../electron/persistence/cashPurchaseRepository").PurchaseRepositoryResult }>;
  listCompras?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  executePayrollCommand?: (command: import("../lib/payrollContracts").PayrollCommand) => Promise<{ ok: true; data: import("../lib/payrollContracts").PayrollRepositoryResult }>;
  setPayrollSyncAccessToken?: (accessToken: string | null) => Promise<{ ok: true }>;
  executeReceivablesCommand?: (command: import("../../../electron/persistence/receivablesRepository").ReceivablesCommand) => Promise<{ ok: true; data: import("../../../electron/persistence/receivablesRepository").ReceivablesRepositoryResult }>;
  executePayablesCommand?: (command: import("../../../electron/persistence/payablesRepository").PayablesCommand) => Promise<{ ok: true; data: import("../../../electron/persistence/payablesRepository").PayablesRepositoryResult }>;
  executeExpenseCommand?: (command: import("../../../electron/persistence/expenseRepository").ExpenseCommand) => Promise<{ ok: true; data: import("../../../electron/persistence/expenseRepository").ExpenseRepositoryResult }>;
  listExpenses?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  listInvoices?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  reserveInvoiceNumbers?: (request: { tenantId: string; count: number }) => Promise<{ ok: true; data: number[] }>;
  getInvoiceNumberFloor?: (request: { tenantId: string }) => Promise<{ ok: true; data: number }>;
  deleteInvoiceLocal?: (request: { tenantId: string; invoiceId: string }) => Promise<{ ok: true }>;
  saveInvoiceLocal?: (invoice: Record<string, unknown>) => Promise<{ ok: true }>;
  updateInvoiceHeaderLocal?: (request: { tenantId: string; invoiceId: string; changes: Record<string, unknown> }) => Promise<
    | { ok: true; changed: boolean }
    | { ok: false; reason: "not_found" }
    | { ok: false; reason: "ncf_duplicate"; numeroFactura: number | null }
  >;
  commitCheckout?: (command: import("../lib/checkoutContracts").DesktopCheckoutCommand) => Promise<{ ok: true; data: import("../lib/checkoutContracts").DesktopCheckoutResult }>;
  listCierres?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  reconcileGhostCycles?: () => Promise<ReconcileGhostCyclesResponse>;
  cycleSyncStatus?: (cycleId: string) => Promise<CycleSyncStatusResponse>;
  listMesasEstado?: (filter?: { tenantId?: string; sucursalId?: string }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  saveMesaEstado?: (payload: Record<string, unknown>) => Promise<{ ok: true }>;
  listCocinaEstado?: (filter?: { tenantId?: string; sucursalId?: string }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  listComandas?: (filter?: { tenantId?: string; sucursalId?: string; activeOnly?: boolean }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  saveComanda?: (payload: Record<string, unknown>) => Promise<{ ok: true }>;
  deleteComanda?: (payload: { tenantId?: string; comandaId: string }) => Promise<{ ok: true }>;
  listConsumos?: (filter?: { tenantId?: string; sucursalId?: string; comandaId?: string; mesaNumero?: number; unpaidOnly?: boolean }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  saveConsumo?: (payload: Record<string, unknown>) => Promise<{ ok: true }>;
  deleteConsumo?: (payload: { tenantId?: string; consumoId: string }) => Promise<{ ok: true }>;
  listCuentasCobrar?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  listCxcPagos?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  listCuentasPagar?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  listCxpPagos?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number }) => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  listExpenseCategories?: () => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  syncCloudExpenses?: (expenses: unknown[], defaultBranchId?: string) => Promise<{ ok: true }>;
  syncCloudExpenseCategories?: (categories: unknown[]) => Promise<{ ok: true }>;
  executeCustomerCommand?: (command: import("../../../electron/persistence/customerRepository").CustomerCommand) => Promise<{ ok: true; data: import("../../../electron/persistence/customerRepository").CustomerRepositoryResult }>;
  listCustomers?: () => Promise<{ ok: true; data: Array<Record<string, unknown>> }>;
  syncCloudCustomers?: (customers: unknown[]) => Promise<{ ok: true }>;
  syncCloudPlatos?: (platos: unknown[]) => Promise<{ ok: true }>;
  getSyncDiagnosticReport?: (tenantId?: string) => Promise<{ ok: true; data: any }>;
  triggerSync?: () => Promise<{ ok: true }>;
  getLocalRowVersions?: (tenantId: string | undefined, table: string) => Promise<{ ok: true; data: Array<{ id: string; updatedAt: string | null }> }>;
  openLogsFolder?: () => Promise<{ ok: boolean; path?: string }>;
  onLocalDataUpdated?: (callback: (payload: LocalDataUpdatedPayload) => void) => () => void;
  onGhostCyclesClosed?: (callback: (payload: GhostCycleClosedItem[]) => void) => () => void;
  retryFailedSyncErrors?: (tenantId?: string) => Promise<{ ok: true; data: { count: number } }>;
  close: () => void;
  getVersions: () => NodeJS.ProcessVersions;
  onWindowMaximized?: (callback: (isMaximized: boolean) => void) => void;
  listPrinters?: () => Promise<ThermalPrinterInfo[]>;
  printThermal?: (opts: PrintThermalOptions) => Promise<PrintThermalResponse>;
  htmlToPdf?: (opts: { html: string; paperWidthMm: number }) => Promise<{ ok: true; data: Uint8Array } | { ok: false; error: string }>;
  openCashDrawer?: (opts?: OpenCashDrawerOptions) => Promise<PrintThermalResponse>;
  lookupBusinessRnc?: (rnc: string) => Promise<RncLookupResponse>;
  openCertificationPortal?: () => Promise<void>;
  checkForUpdates?: () => void;
  downloadUpdate?: () => void;
  installUpdate?: () => void;
  getUpdateState?: () => Promise<UpdateStatePayload>;
  onUpdateEvents?: (handlers: UpdateEventHandlers) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
