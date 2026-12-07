import type { DesktopCommand, DesktopRepositoryResult } from "../../src/shared/lib/desktopRepository";
import type { CatalogCommand, CatalogRepositoryResult } from "../../src/shared/lib/catalogContracts";
import type { OrdersCommand, OrdersRepositoryResult } from "../../src/shared/lib/ordersContracts";
import {
  PAYROLL_ADJUSTMENT_KINDS,
  PAYROLL_ADJUSTMENT_SCOPES,
  PAYROLL_FREQUENCIES,
  type PayrollCommand,
} from "../../src/shared/lib/payrollContracts";
import type { SalesFiscalCommand, SalesFiscalRepositoryResult } from "./salesFiscalRepository";
import type { PurchaseCommand, CashPurchaseCommand, CashPurchaseRepositoryResult, PurchaseRepositoryResult } from "./cashPurchaseRepository";
import type { ReceivablesCommand, ReceivablesRepositoryResult } from "./receivablesRepository";
import type { PayablesCommand, PayablesRepositoryResult } from "./payablesRepository";
import type { ExpenseCommand, ExpenseRepositoryResult } from "./expenseRepository";
import type { CustomerCommand, CustomerRepositoryResult } from "./customerRepository";
import type { DesktopCheckoutCommand, DesktopCheckoutResult } from "../../src/shared/lib/checkoutContracts";
import type { GhostCycleClosedItem, ReconcileGhostCyclesNowResult } from "./ghostCycleReconcile";

export type InvoiceHeaderUpdateResult =
  | { ok: true; changed: boolean }
  | { ok: false; reason: "not_found" }
  | { ok: false; reason: "ncf_duplicate"; numeroFactura: number | null };

export const TENANT_STORE_STATUS_CHANNEL = "tenant-store:status";
export const TENANT_STORE_ACTIVATE_CHANNEL = "tenant-store:activate";
export const DESKTOP_REPOSITORY_EXECUTE_CHANNEL = "desktop-repository:execute";
export const CATALOG_REPOSITORY_EXECUTE_CHANNEL = "catalog-repository:execute";
export const CATALOG_LIST_CHANNEL = "catalog:list";
export const CATALOG_SYNC_CLOUD_PLATOS_CHANNEL = "catalog:sync-cloud-platos";
export const TENANT_SETTINGS_MERGE_CHANNEL = "tenant-settings:merge";
export const ORDERS_REPOSITORY_EXECUTE_CHANNEL = "orders-repository:execute";
export const CIERRES_LIST_CHANNEL = "cierres:list";
export const CIERRES_RECONCILE_GHOST_CYCLES_CHANNEL = "cierres:reconcile-ghost-cycles";
export const CIERRES_CYCLE_SYNC_STATUS_CHANNEL = "cierres:cycle-sync-status";
export const GHOST_CYCLES_CLOSED_CHANNEL = "ghost-cycles-closed";
export const MESAS_LIST_CHANNEL = "mesas:list";
export const MESAS_SAVE_CHANNEL = "mesas:save";
export const COCINA_STATUS_CHANNEL = "cocina:status";
export const COMANDAS_LIST_CHANNEL = "comandas:list";
export const COMANDAS_SAVE_CHANNEL = "comandas:save";
export const COMANDAS_DELETE_CHANNEL = "comandas:delete";
export const CONSUMOS_LIST_CHANNEL = "consumos:list";
export const CONSUMOS_SAVE_CHANNEL = "consumos:save";
export const CONSUMOS_DELETE_CHANNEL = "consumos:delete";
export const CHECKOUT_COMMIT_CHANNEL = "checkout:commit";
export const FISCAL_SALES_REPOSITORY_EXECUTE_CHANNEL = "sales-fiscal-repository:execute";
export const FACTURAS_LIST_CHANNEL = "facturas:list";
export const FACTURAS_RESERVE_NUMBERS_CHANNEL = "facturas:reserve-numbers";
export const FACTURAS_NUMBER_FLOOR_CHANNEL = "facturas:number-floor";
export const FACTURAS_DELETE_LOCAL_CHANNEL = "facturas:delete-local";
export const FACTURAS_SAVE_LOCAL_CHANNEL = "facturas:save-local";
export const FACTURAS_UPDATE_HEADER_CHANNEL = "facturas:update-header";
export const CASH_PURCHASE_REPOSITORY_EXECUTE_CHANNEL = "cash-purchase-repository:execute";
export const PURCHASE_REPOSITORY_EXECUTE_CHANNEL = "purchase-repository:execute";
export const COMPRAS_LIST_CHANNEL = "compras:list";
export const PAYROLL_REPOSITORY_EXECUTE_CHANNEL = "payroll-repository:execute";
export const PAYROLL_SYNC_ACCESS_TOKEN_CHANNEL = "payroll-sync:set-access-token";
export const RECEIVABLES_REPOSITORY_EXECUTE_CHANNEL = "receivables-repository:execute";
export const RECEIVABLES_LIST_CHANNEL = "receivables:list";
export const CXC_PAGOS_LIST_CHANNEL = "cxc-pagos:list";
export const PAYABLES_REPOSITORY_EXECUTE_CHANNEL = "payables-repository:execute";
export const PAYABLES_LIST_CHANNEL = "payables:list";
export const CXP_PAGOS_LIST_CHANNEL = "cxp-pagos:list";
export const EXPENSE_REPOSITORY_EXECUTE_CHANNEL = "expense-repository:execute";
export const EXPENSES_LIST_CHANNEL = "expenses:list";
export const EXPENSES_SYNC_CLOUD_CHANNEL = "expenses:sync-cloud";
export const EXPENSE_CATEGORIES_LIST_CHANNEL = "expense-categories:list";
export const EXPENSE_CATEGORIES_SYNC_CLOUD_CHANNEL = "expense-categories:sync-cloud";
export const CUSTOMER_REPOSITORY_EXECUTE_CHANNEL = "customer-repository:execute";
export const CUSTOMERS_LIST_CHANNEL = "customers:list";
export const CUSTOMERS_SYNC_CLOUD_CHANNEL = "customers:sync-cloud";
export const SYNC_DIAGNOSTICS_REPORT_CHANNEL = "sync:get-diagnostic-report";
export const SYNC_TRIGGER_CHANNEL = "sync:trigger";
export const SYNC_RETRY_ERRORS_CHANNEL = "sync:retry-errors";
export const SYNC_ROW_VERSIONS_CHANNEL = "sync:get-local-row-versions";
export const SYNC_OPEN_LOGS_CHANNEL = "sync:open-logs-folder";
export const SAVED_ACCOUNTS_LIST_CHANNEL = "saved-accounts:list";
export const SAVED_ACCOUNTS_SAVE_CHANNEL = "saved-accounts:save";
export const SAVED_ACCOUNTS_CREDENTIAL_CHANNEL = "saved-accounts:credential";
export const SAVED_ACCOUNTS_DELETE_CHANNEL = "saved-accounts:delete";
export const DEVICE_SESSION_PREFERENCE_SAVE_CHANNEL = "device-session:save-preference";
export const DEVICE_SESSION_PREFERENCE_READ_CHANNEL = "device-session:read-preference";

export interface ReceivablesRepositoryIpcMain { handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void; removeHandler(channel: string): void; }
export interface PayablesRepositoryIpcMain { handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void; removeHandler(channel: string): void; }
export interface ExpenseRepositoryIpcMain { handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void; removeHandler(channel: string): void; }
export interface CustomerRepositoryIpcMain { handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void; removeHandler(channel: string): void; }

export interface TenantStoreIpcMain {
  handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void;
  removeHandler(channel: string): void;
}

export interface DesktopRepositoryIpcMain {
  handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void;
  removeHandler(channel: string): void;
}

export interface CatalogRepositoryIpcMain {
  handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void;
  removeHandler(channel: string): void;
}
export interface OrdersRepositoryIpcMain {
  handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void;
  removeHandler(channel: string): void;
}
export interface SalesFiscalRepositoryIpcMain {
  handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void;
  removeHandler(channel: string): void;
}
export interface CashPurchaseRepositoryIpcMain { handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void; removeHandler(channel: string): void; }
export interface PayrollRepositoryIpcMain { handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void; removeHandler(channel: string): void; }

export interface PayrollAuthorizationContext {
  tenantId: string;
  allowedBranchIds: readonly string[];
}

export interface SavedAccountIpcMain { handle(channel: string, handler: (event: { senderId: number }, payload?: unknown) => unknown): void; removeHandler(channel: string): void; }

type SavedAccountDirectory = {
  listAccounts(): Array<{ id: string; email: string; hasPassword: boolean }>;
  saveAccount(input: { email: string; passwordCiphertext: Uint8Array | null }): { id: string; email: string; hasPassword: boolean };
  getPasswordCiphertext(id: string): Uint8Array | null;
  deleteAccount(id: string): void;
  saveSessionPreference(input: { tenantId: string; userId: string; allowedBranchIds: string[]; defaultBranchId: string | null }): { tenantId: string; userId: string; allowedBranchIds: string[]; defaultBranchId: string | null };
  readSessionPreference(tenantId: string, userId: string): { tenantId: string; userId: string; allowedBranchIds: string[]; defaultBranchId: string | null } | null;
};

export function registerSavedAccountIpc(input: {
  ipcMain: SavedAccountIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getDirectory: () => SavedAccountDirectory;
  isEncryptionAvailable: () => boolean;
  encrypt: (password: string) => Uint8Array;
  decrypt: (ciphertext: Uint8Array) => string;
}): void {
  const trusted = (event: { senderId: number }) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
  };
  input.ipcMain.removeHandler(SAVED_ACCOUNTS_LIST_CHANNEL);
  input.ipcMain.handle(SAVED_ACCOUNTS_LIST_CHANNEL, async (event) => {
    trusted(event);
    return { ok: true, data: { encryptionAvailable: input.isEncryptionAvailable(), accounts: input.getDirectory().listAccounts() } };
  });
  input.ipcMain.removeHandler(SAVED_ACCOUNTS_SAVE_CHANNEL);
  input.ipcMain.handle(SAVED_ACCOUNTS_SAVE_CHANNEL, async (event, payload) => {
    trusted(event);
    const account = parseSavedAccount(payload);
    if (!account) throw new Error("Invalid saved account payload");
    const ciphertext = account.password && input.isEncryptionAvailable() ? input.encrypt(account.password) : null;
    return { ok: true, data: input.getDirectory().saveAccount({ email: account.email, passwordCiphertext: ciphertext }) };
  });
  input.ipcMain.removeHandler(SAVED_ACCOUNTS_CREDENTIAL_CHANNEL);
  input.ipcMain.handle(SAVED_ACCOUNTS_CREDENTIAL_CHANNEL, async (event, payload) => {
    trusted(event);
    const id = parseId(payload);
    if (!id || !input.isEncryptionAvailable()) return { ok: true, data: null };
    const ciphertext = input.getDirectory().getPasswordCiphertext(id);
    return { ok: true, data: ciphertext ? { password: input.decrypt(ciphertext) } : null };
  });
  input.ipcMain.removeHandler(SAVED_ACCOUNTS_DELETE_CHANNEL);
  input.ipcMain.handle(SAVED_ACCOUNTS_DELETE_CHANNEL, async (event, payload) => {
    trusted(event);
    const id = parseId(payload);
    if (!id) throw new Error("Invalid saved account id");
    input.getDirectory().deleteAccount(id);
    return { ok: true };
  });
  input.ipcMain.removeHandler(DEVICE_SESSION_PREFERENCE_SAVE_CHANNEL);
  input.ipcMain.handle(DEVICE_SESSION_PREFERENCE_SAVE_CHANNEL, async (event, payload) => {
    trusted(event);
    const preference = parseSessionPreference(payload);
    if (!preference) throw new Error("Invalid device session preference");
    return { ok: true, data: input.getDirectory().saveSessionPreference(preference) };
  });
  input.ipcMain.removeHandler(DEVICE_SESSION_PREFERENCE_READ_CHANNEL);
  input.ipcMain.handle(DEVICE_SESSION_PREFERENCE_READ_CHANNEL, async (event, payload) => {
    trusted(event);
    const identity = parseSessionIdentity(payload);
    if (!identity) throw new Error("Invalid device session identity");
    return { ok: true, data: input.getDirectory().readSessionPreference(identity.tenantId, identity.userId) };
  });
}

export function registerReceivablesRepositoryIpc(input: {
  ipcMain: ReceivablesRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: ReceivablesCommand): ReceivablesRepositoryResult };
  listCuentasCobrar?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number }) => Array<Record<string, unknown>>;
  listCxcPagos?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number }) => Array<Record<string, unknown>>;
}): void {
  input.ipcMain.removeHandler(RECEIVABLES_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(RECEIVABLES_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parseReceivablesCommand(payload);
    if (!command) throw new Error("Invalid receivables command");
    return { ok: true, data: input.getRepository().execute(command) };
  });

  input.ipcMain.removeHandler(RECEIVABLES_LIST_CHANNEL);
  input.ipcMain.handle(RECEIVABLES_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCuentasCobrar?.(filter as { tenantId?: string; sucursalId?: string; limit?: number }) ?? [] };
  });

  input.ipcMain.removeHandler(CXC_PAGOS_LIST_CHANNEL);
  input.ipcMain.handle(CXC_PAGOS_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCxcPagos?.(filter as { tenantId?: string; sucursalId?: string; limit?: number }) ?? [] };
  });
}

export function registerPayablesRepositoryIpc(input: {
  ipcMain: PayablesRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: PayablesCommand): PayablesRepositoryResult };
  listCuentasPagar?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number }) => Array<Record<string, unknown>>;
  listCxpPagos?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number }) => Array<Record<string, unknown>>;
}): void {
  input.ipcMain.removeHandler(PAYABLES_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(PAYABLES_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parsePayablesCommand(payload);
    if (!command) throw new Error("Invalid payables command");
    return { ok: true, data: input.getRepository().execute(command) };
  });

  input.ipcMain.removeHandler(PAYABLES_LIST_CHANNEL);
  input.ipcMain.handle(PAYABLES_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCuentasPagar?.(filter as { tenantId?: string; sucursalId?: string; limit?: number }) ?? [] };
  });

  input.ipcMain.removeHandler(CXP_PAGOS_LIST_CHANNEL);
  input.ipcMain.handle(CXP_PAGOS_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCxpPagos?.(filter as { tenantId?: string; sucursalId?: string; limit?: number }) ?? [] };
  });
}

export function registerExpenseRepositoryIpc(input: {
  ipcMain: ExpenseRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: ExpenseCommand): ExpenseRepositoryResult };
  listExpenses?: (filter?: { sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) => Array<Record<string, unknown>>;
  listCategories?: () => Array<Record<string, unknown>>;
  syncCloudExpenses?: (expenses: Array<Record<string, unknown>>, branchId?: string) => void;
  syncCloudExpenseCategories?: (categories: Array<Record<string, unknown>>) => void;
}): void {
  input.ipcMain.removeHandler(EXPENSE_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(EXPENSE_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parseExpenseCommand(payload);
    if (!command) throw new Error("Invalid expense command");
    return { ok: true, data: input.getRepository().execute(command) };
  });

  input.ipcMain.removeHandler(EXPENSES_LIST_CHANNEL);
  input.ipcMain.handle(EXPENSES_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listExpenses?.(filter as any) ?? [] };
  });

  input.ipcMain.removeHandler(EXPENSES_SYNC_CLOUD_CHANNEL);
  input.ipcMain.handle(EXPENSES_SYNC_CLOUD_CHANNEL, async (event, payload, branchId) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (Array.isArray(payload)) {
      input.syncCloudExpenses?.(payload, typeof branchId === "string" ? branchId : undefined);
    }
    return { ok: true };
  });

  input.ipcMain.removeHandler(EXPENSE_CATEGORIES_LIST_CHANNEL);
  input.ipcMain.handle(EXPENSE_CATEGORIES_LIST_CHANNEL, async (event) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCategories?.() ?? [] };
  });

  input.ipcMain.removeHandler(EXPENSE_CATEGORIES_SYNC_CLOUD_CHANNEL);
  input.ipcMain.handle(EXPENSE_CATEGORIES_SYNC_CLOUD_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (Array.isArray(payload)) {
      input.syncCloudExpenseCategories?.(payload);
    }
    return { ok: true };
  });
}

export function registerCustomerRepositoryIpc(input: {
  ipcMain: CustomerRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: CustomerCommand): CustomerRepositoryResult };
  listCustomers?: () => Array<Record<string, unknown>>;
  syncCloudCustomers?: (customers: Array<Record<string, unknown>>) => void;
}): void {
  input.ipcMain.removeHandler(CUSTOMER_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(CUSTOMER_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parseCustomerCommand(payload);
    if (!command) throw new Error("Invalid customer command");
    return { ok: true, data: input.getRepository().execute(command) };
  });

  input.ipcMain.removeHandler(CUSTOMERS_LIST_CHANNEL);
  input.ipcMain.handle(CUSTOMERS_LIST_CHANNEL, async (event) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCustomers?.() ?? [] };
  });

  input.ipcMain.removeHandler(CUSTOMERS_SYNC_CLOUD_CHANNEL);
  input.ipcMain.handle(CUSTOMERS_SYNC_CLOUD_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (Array.isArray(payload)) {
      input.syncCloudCustomers?.(payload);
    }
    return { ok: true };
  });
}

export function registerPayrollRepositoryIpc(input: {
  ipcMain: PayrollRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getAuthorizationContext: (tenantId?: string) => PayrollAuthorizationContext | null;
  executeCommand: (command: PayrollCommand) => Promise<unknown>;
}): void {
  input.ipcMain.removeHandler(PAYROLL_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(PAYROLL_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parsePayrollCommand(payload);
    if (!command) throw new Error("Invalid payroll command");
    authorizePayrollCommand(input.getAuthorizationContext(command.tenantId), command);
    return { ok: true, data: await input.executeCommand(command) };
  });
}

function authorizePayrollCommand(context: PayrollAuthorizationContext | null, command: PayrollCommand): void {
  if (!context) throw new Error("Payroll authorization context is unavailable");
  if (command.tenantId !== context.tenantId) throw new Error("Payroll tenant mismatch");
  if (!context.allowedBranchIds.includes(command.sucursalId)) throw new Error("Payroll branch access denied");
}

export function registerPayrollSyncAccessTokenIpc(input: {
  ipcMain: PayrollRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  setAccessToken: (accessToken: string | null) => Promise<void> | void;
}): void {
  input.ipcMain.removeHandler(PAYROLL_SYNC_ACCESS_TOKEN_CHANNEL);
  input.ipcMain.handle(PAYROLL_SYNC_ACCESS_TOKEN_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const accessToken = parsePayrollSyncAccessToken(payload);
    if (accessToken === undefined) throw new Error("Invalid payroll sync access token");
    await input.setAccessToken(accessToken);
    return { ok: true };
  });
}

export function registerCashPurchaseRepositoryIpc(input: {
  ipcMain: CashPurchaseRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: PurchaseCommand): PurchaseRepositoryResult };
  listCompras?: (filter?: { sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) => Array<Record<string, unknown>>;
}): void {
  const handlePurchase = async (event: { senderId: number }, payload: unknown) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parsePurchaseCommand(payload);
    if (!command) throw new Error("Invalid cash purchase command");
    return { ok: true, data: input.getRepository().execute(command) };
  };

  input.ipcMain.removeHandler(CASH_PURCHASE_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(CASH_PURCHASE_REPOSITORY_EXECUTE_CHANNEL, handlePurchase);

  input.ipcMain.removeHandler(PURCHASE_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(PURCHASE_REPOSITORY_EXECUTE_CHANNEL, handlePurchase);

  input.ipcMain.removeHandler(COMPRAS_LIST_CHANNEL);
  input.ipcMain.handle(COMPRAS_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCompras?.(filter as any) ?? [] };
  });
}

export function registerSalesFiscalRepositoryIpc(input: {
  ipcMain: SalesFiscalRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: SalesFiscalCommand): SalesFiscalRepositoryResult };
  listInvoices?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) => Array<Record<string, unknown>>;
  reserveInvoiceNumbers?: (input: { tenantId?: string; count: number }) => number[];
  getInvoiceNumberFloor?: (input: { tenantId?: string }) => number;
  deleteInvoiceLocal?: (input: { tenantId?: string; invoiceId: string }) => void;
  saveInvoiceLocal?: (invoice: Record<string, unknown>) => void;
  updateInvoiceHeaderLocal?: (input: { tenantId?: string; invoiceId: string; changes: Record<string, unknown> }) => InvoiceHeaderUpdateResult;
}): void {
  input.ipcMain.removeHandler(FISCAL_SALES_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(FISCAL_SALES_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parseSalesFiscalCommand(payload);
    if (!command) throw new Error("Invalid sales fiscal command");
    return { ok: true, data: input.getRepository().execute(command) };
  });

  input.ipcMain.removeHandler(FACTURAS_LIST_CHANNEL);
  input.ipcMain.handle(FACTURAS_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listInvoices?.(filter as { tenantId?: string; sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) ?? [] };
  });

  input.ipcMain.removeHandler(FACTURAS_RESERVE_NUMBERS_CHANNEL);
  input.ipcMain.handle(FACTURAS_RESERVE_NUMBERS_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const request = payload as { tenantId?: unknown; count?: unknown } | null;
    if (!request || (request.tenantId !== undefined && typeof request.tenantId !== "string") || !Number.isSafeInteger(request.count) || Number(request.count) < 1 || Number(request.count) > 100) {
      throw new Error("Invalid invoice number reservation request");
    }
    if (!input.reserveInvoiceNumbers) throw new Error("Invoice number reservation is unavailable");
    return { ok: true, data: input.reserveInvoiceNumbers({ tenantId: request.tenantId as string | undefined, count: Number(request.count) }) };
  });

  input.ipcMain.removeHandler(FACTURAS_DELETE_LOCAL_CHANNEL);
  input.ipcMain.handle(FACTURAS_DELETE_LOCAL_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const request = payload as { tenantId?: unknown; invoiceId?: unknown } | null;
    if (!request || (request.tenantId !== undefined && typeof request.tenantId !== "string") || typeof request.invoiceId !== "string" || request.invoiceId.length === 0) {
      throw new Error("Invalid local invoice deletion request");
    }
    if (!input.deleteInvoiceLocal) throw new Error("Local invoice deletion is unavailable");
    input.deleteInvoiceLocal({ tenantId: request.tenantId as string | undefined, invoiceId: request.invoiceId });
    return { ok: true };
  });

  input.ipcMain.removeHandler(FACTURAS_NUMBER_FLOOR_CHANNEL);
  input.ipcMain.handle(FACTURAS_NUMBER_FLOOR_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const request = payload as { tenantId?: unknown } | null;
    if (!request || (request.tenantId !== undefined && typeof request.tenantId !== "string")) {
      throw new Error("Invalid invoice number floor request");
    }
    if (!input.getInvoiceNumberFloor) throw new Error("Invoice number floor is unavailable");
    return { ok: true, data: input.getInvoiceNumberFloor({ tenantId: request.tenantId as string | undefined }) };
  });

  input.ipcMain.removeHandler(FACTURAS_SAVE_LOCAL_CHANNEL);
  input.ipcMain.handle(FACTURAS_SAVE_LOCAL_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (!payload || typeof payload !== "object" || !(payload as Record<string, unknown>).id) {
      throw new Error("Invalid local invoice payload");
    }
    if (!input.saveInvoiceLocal) throw new Error("Local invoice saving is unavailable");
    input.saveInvoiceLocal(payload as Record<string, unknown>);
    return { ok: true };
  });

  input.ipcMain.removeHandler(FACTURAS_UPDATE_HEADER_CHANNEL);
  input.ipcMain.handle(FACTURAS_UPDATE_HEADER_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const request = payload as { tenantId?: unknown; invoiceId?: unknown; changes?: unknown } | null;
    if (
      !request ||
      (request.tenantId !== undefined && typeof request.tenantId !== "string") ||
      typeof request.invoiceId !== "string" || request.invoiceId.length === 0 ||
      !request.changes || typeof request.changes !== "object" || Array.isArray(request.changes)
    ) {
      throw new Error("Invalid invoice header update request");
    }
    if (!input.updateInvoiceHeaderLocal) throw new Error("Local invoice header update is unavailable");
    return input.updateInvoiceHeaderLocal({
      tenantId: request.tenantId as string | undefined,
      invoiceId: request.invoiceId,
      changes: request.changes as Record<string, unknown>,
    });
  });
}

export function registerOrdersRepositoryIpc(input: {
  ipcMain: OrdersRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: OrdersCommand): OrdersRepositoryResult };
  listCierres?: (filter?: { tenantId?: string; sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) => Array<Record<string, unknown>>;
  reconcileGhostCycles?: () => Promise<ReconcileGhostCyclesNowResult>;
  getCycleSyncStatus?: (cycleId: string) => { openPushConflict: boolean };
  listMesasEstado?: (filter?: { tenantId?: string; sucursalId?: string }) => Array<Record<string, unknown>>;
  saveMesaEstado?: (payload: Record<string, unknown>) => void;
  listCocinaEstado?: (filter?: { tenantId?: string; sucursalId?: string }) => Array<Record<string, unknown>>;
  listComandas?: (filter?: { tenantId?: string; sucursalId?: string; activeOnly?: boolean }) => Array<Record<string, unknown>>;
  saveComanda?: (payload: Record<string, unknown>) => void;
  deleteComanda?: (payload: { tenantId?: string; comandaId: string }) => void;
  listConsumos?: (filter?: { tenantId?: string; sucursalId?: string; comandaId?: string; mesaNumero?: number; unpaidOnly?: boolean }) => Array<Record<string, unknown>>;
  saveConsumo?: (payload: Record<string, unknown>) => void;
  deleteConsumo?: (payload: { tenantId?: string; consumoId: string }) => void;
  commitCheckout?: (command: DesktopCheckoutCommand) => DesktopCheckoutResult;
}): void {
  input.ipcMain.removeHandler(CHECKOUT_COMMIT_CHANNEL);
  input.ipcMain.handle(CHECKOUT_COMMIT_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = payload as DesktopCheckoutCommand | null;
    if (!command || typeof command.tenantId !== "string" || !command.tenantId || !Array.isArray(command.writes)) {
      throw new Error("Invalid checkout commit command");
    }
    if (command.writes.some((write) => !write || write.tenantId !== command.tenantId || typeof write.tableName !== "string" || typeof write.rowId !== "string" || typeof write.op !== "string")) {
      throw new Error("Invalid checkout write");
    }
    if (!input.commitCheckout) throw new Error("Checkout commit is unavailable");
    return { ok: true, data: input.commitCheckout(command) };
  });

  input.ipcMain.removeHandler(ORDERS_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(ORDERS_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parseOrdersCommand(payload);
    if (!command) throw new Error("Invalid orders command");
    return { ok: true, data: input.getRepository().execute(command) };
  });

  input.ipcMain.removeHandler(CIERRES_LIST_CHANNEL);
  input.ipcMain.handle(CIERRES_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCierres?.(filter as { tenantId?: string; sucursalId?: string; limit?: number; dateFrom?: string; dateTo?: string }) ?? [] };
  });

  const handleReconcile = async (event: { senderId: number }): Promise<ReconcileGhostCyclesNowResult> => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    try {
      if (!input.reconcileGhostCycles) {
        return { ok: false, reason: "unavailable" };
      }
      return await input.reconcileGhostCycles();
    } catch {
      return { ok: false, reason: "error" };
    }
  };
  input.ipcMain.removeHandler(CIERRES_RECONCILE_GHOST_CYCLES_CHANNEL);
  input.ipcMain.handle(CIERRES_RECONCILE_GHOST_CYCLES_CHANNEL, handleReconcile);

  const handleCycleSyncStatus = async (event: { senderId: number }, cycleId?: unknown) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (typeof cycleId !== "string" || !cycleId) {
      return { openPushConflict: false };
    }
    return input.getCycleSyncStatus?.(cycleId) ?? { openPushConflict: false };
  };
  input.ipcMain.removeHandler(CIERRES_CYCLE_SYNC_STATUS_CHANNEL);
  input.ipcMain.handle(CIERRES_CYCLE_SYNC_STATUS_CHANNEL, handleCycleSyncStatus);

  input.ipcMain.removeHandler(MESAS_LIST_CHANNEL);
  input.ipcMain.handle(MESAS_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listMesasEstado?.(filter as { tenantId?: string; sucursalId?: string }) ?? [] };
  });

  input.ipcMain.removeHandler(MESAS_SAVE_CHANNEL);
  input.ipcMain.handle(MESAS_SAVE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (!payload || typeof payload !== "object" || !(payload as Record<string, unknown>).id) {
      throw new Error("Invalid mesa estado payload");
    }
    input.saveMesaEstado?.(payload as Record<string, unknown>);
    return { ok: true };
  });

  input.ipcMain.removeHandler(COCINA_STATUS_CHANNEL);
  input.ipcMain.handle(COCINA_STATUS_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listCocinaEstado?.(filter as { tenantId?: string; sucursalId?: string }) ?? [] };
  });

  input.ipcMain.removeHandler(COMANDAS_LIST_CHANNEL);
  input.ipcMain.handle(COMANDAS_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listComandas?.(filter as { tenantId?: string; sucursalId?: string; activeOnly?: boolean }) ?? [] };
  });

  input.ipcMain.removeHandler(COMANDAS_SAVE_CHANNEL);
  input.ipcMain.handle(COMANDAS_SAVE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (!payload || typeof payload !== "object" || !(payload as Record<string, unknown>).id) {
      throw new Error("Invalid comanda payload");
    }
    input.saveComanda?.(payload as Record<string, unknown>);
    return { ok: true };
  });

  input.ipcMain.removeHandler(COMANDAS_DELETE_CHANNEL);
  input.ipcMain.handle(COMANDAS_DELETE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const req = payload as { tenantId?: string; comandaId?: string } | null;
    if (!req?.comandaId) throw new Error("Invalid comanda deletion request");
    input.deleteComanda?.(req as { tenantId?: string; comandaId: string });
    return { ok: true };
  });

  input.ipcMain.removeHandler(CONSUMOS_LIST_CHANNEL);
  input.ipcMain.handle(CONSUMOS_LIST_CHANNEL, async (event, filter) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return { ok: true, data: input.listConsumos?.(filter as { tenantId?: string; sucursalId?: string; comandaId?: string; mesaNumero?: number; unpaidOnly?: boolean }) ?? [] };
  });

  input.ipcMain.removeHandler(CONSUMOS_SAVE_CHANNEL);
  input.ipcMain.handle(CONSUMOS_SAVE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (!payload || typeof payload !== "object" || !(payload as Record<string, unknown>).id) {
      throw new Error("Invalid consumo payload");
    }
    input.saveConsumo?.(payload as Record<string, unknown>);
    return { ok: true };
  });

  input.ipcMain.removeHandler(CONSUMOS_DELETE_CHANNEL);
  input.ipcMain.handle(CONSUMOS_DELETE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const req = payload as { tenantId?: string; consumoId?: string } | null;
    if (!req?.consumoId) throw new Error("Invalid consumo deletion request");
    input.deleteConsumo?.(req as { tenantId?: string; consumoId: string });
    return { ok: true };
  });
}

export function registerCatalogRepositoryIpc(input: {
  ipcMain: CatalogRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: CatalogCommand): CatalogRepositoryResult };
  listCatalog?: () => {
    platos: Array<Record<string, unknown>>;
    menuCategories: Array<Record<string, unknown>>;
    sucursales?: Array<Record<string, unknown>>;
    tenant?: Record<string, unknown> | null;
    modifierGroups?: Array<Record<string, unknown>>;
    modifierOptions?: Array<Record<string, unknown>>;
    platoModifierGroups?: Array<Record<string, unknown>>;
    modifierOptionRecipes?: Array<Record<string, unknown>>;
  };
  mergeTenantSettings?: (tenantId: string, patch: Record<string, unknown>) => boolean;
  syncCloudPlatos?: (platos: Array<Record<string, unknown>>) => void;
}): void {
  input.ipcMain.removeHandler(CATALOG_SYNC_CLOUD_PLATOS_CHANNEL);
  input.ipcMain.handle(CATALOG_SYNC_CLOUD_PLATOS_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    if (Array.isArray(payload)) {
      input.syncCloudPlatos?.(payload);
    }
    return { ok: true };
  });

  input.ipcMain.removeHandler(CATALOG_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(CATALOG_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parseCatalogCommand(payload);
    if (!command) throw new Error("Invalid catalog command");
    return { ok: true, data: input.getRepository().execute(command) };
  });

  input.ipcMain.removeHandler(CATALOG_LIST_CHANNEL);
  input.ipcMain.handle(CATALOG_LIST_CHANNEL, async (event) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    return {
      ok: true,
      data: input.listCatalog?.() ?? {
        platos: [],
        menuCategories: [],
        sucursales: [],
        tenant: null,
        modifierGroups: [],
        modifierOptions: [],
        platoModifierGroups: [],
        modifierOptionRecipes: [],
      },
    };
  });

  input.ipcMain.removeHandler(TENANT_SETTINGS_MERGE_CHANNEL);
  input.ipcMain.handle(TENANT_SETTINGS_MERGE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const request = payload as { tenantId?: unknown; patch?: unknown } | null;
    const patch = request?.patch;
    if (
      typeof request?.tenantId !== "string" || !request.tenantId
      || !patch || typeof patch !== "object" || Array.isArray(patch)
    ) {
      throw new Error("Invalid tenant settings merge");
    }
    return { ok: true, data: { merged: input.mergeTenantSettings?.(request.tenantId, patch as Record<string, unknown>) ?? false } };
  });
}

export function registerDesktopRepositoryIpc(input: {
  ipcMain: DesktopRepositoryIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getRepository: () => { execute(command: DesktopCommand): DesktopRepositoryResult };
}): void {
  input.ipcMain.removeHandler(DESKTOP_REPOSITORY_EXECUTE_CHANNEL);
  input.ipcMain.handle(DESKTOP_REPOSITORY_EXECUTE_CHANNEL, async (event, payload) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const command = parseDesktopCommand(payload);
    if (!command) throw new Error("Invalid desktop repository command");
    return { ok: true, data: input.getRepository().execute(command) };
  });
}

export function registerTenantStoreIpc(input: {
  ipcMain: TenantStoreIpcMain;
  isTrustedSender: (event: { senderId: number }) => boolean;
  getStatus: () => { tenantId: string | null; isOpen: boolean };
  activateTenant?: (tenantId: string) => void;
}): void {
  input.ipcMain.removeHandler(TENANT_STORE_STATUS_CHANNEL);
  input.ipcMain.handle(TENANT_STORE_STATUS_CHANNEL, async (event) => {
    if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
    const status = input.getStatus();
    return { ok: true, data: { isOpen: status.isOpen } };
  });

  if (input.activateTenant) {
    input.ipcMain.removeHandler(TENANT_STORE_ACTIVATE_CHANNEL);
    input.ipcMain.handle(TENANT_STORE_ACTIVATE_CHANNEL, async (event, payload) => {
      if (!input.isTrustedSender(event)) throw new Error("Untrusted IPC sender");
      const tenantId = parseTenantIdentity(payload);
      if (!tenantId) throw new Error("Invalid tenant identity");
      input.activateTenant(tenantId);
      return { ok: true, data: { tenantId } };
    });
  }
}

function parseTenantIdentity(payload: unknown): string | null {
  if (typeof payload === "string" && /^[a-zA-Z0-9-]{1,128}$/.test(payload)) return payload;
  if (payload && typeof payload === "object" && typeof (payload as any).tenantId === "string" && /^[a-zA-Z0-9-]{1,128}$/.test((payload as any).tenantId)) {
    return (payload as any).tenantId;
  }
  return null;
}

function parseDesktopCommand(payload: unknown): DesktopCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>;
  const keys = Object.keys(command);
  if (keys.length !== 3 || !keys.every((key) => key === "type" || key === "id" || key === "value")) return null;
  if (command.type !== "foundation.record.write" || typeof command.id !== "string" || typeof command.value !== "string") return null;
  if (command.id.length === 0 || command.id.length > 128 || command.value.length > 1_000_000) return null;
  return { type: command.type, id: command.id, value: command.value };
}

function parseCatalogCommand(payload: unknown): CatalogCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>;
  const isString = (key: string) => typeof command[key] === "string" && (command[key] as string).length > 0 && (command[key] as string).length <= 256;
  const hasOnly = (...keys: string[]) => Object.keys(command).length === keys.length && Object.keys(command).every((key) => keys.includes(key));
  if (["catalog.branch.upsert", "catalog.customer.upsert", "catalog.supplier.upsert"].includes(String(command.type)) && hasOnly("type", "id", "name") && isString("id") && isString("name")) return command as CatalogCommand;
  if (
    command.type === "catalog.category.upsert" &&
    hasOnly("type", "id", "nombre", "color", "sortOrder", "sucursalId") &&
    isString("id") && isString("nombre") && isString("color") && isString("sucursalId") &&
    Number.isInteger(command.sortOrder) && (command.sortOrder as number) >= 0
  ) return command as CatalogCommand;
  if (command.type === "catalog.category.delete" && hasOnly("type", "id") && isString("id")) return command as CatalogCommand;
  if (
    command.type === "catalog.product.upsert" &&
    Object.keys(command).every((key) => ["type", "id", "tenantId", "sucursalId", "nombre", "precio", "categoria", "disponible", "va_a_cocina", "is_extra", "isExtra"].includes(key)) &&
    isString("id") && isString("sucursalId") && isString("nombre") && isString("categoria") &&
    (command.tenantId === undefined || isString("tenantId")) &&
    typeof command.precio === "number" && Number.isFinite(command.precio) && command.precio >= 0 &&
    typeof command.disponible === "boolean" && typeof command.va_a_cocina === "boolean" &&
    (command.is_extra === undefined || typeof command.is_extra === "boolean") &&
    (command.isExtra === undefined || typeof command.isExtra === "boolean")
  ) return command as CatalogCommand;
  if (command.type === "catalog.product.delete" && hasOnly("type", "id") && isString("id")) return command as CatalogCommand;
  if (command.type === "catalog.inventory-product.upsert" && hasOnly("type", "id", "name", "unit") && isString("id") && isString("name") && isString("unit")) return command as CatalogCommand;
  if (command.type === "catalog.recipe.upsert" && hasOnly("type", "id", "platoId", "inventoryProductId", "quantity") && isString("id") && isString("platoId") && isString("inventoryProductId") && typeof command.quantity === "number" && Number.isFinite(command.quantity) && command.quantity > 0) return command as CatalogCommand;
  if (
    command.type === "catalog.modifier-group.upsert" &&
    hasOnly("type", "id", "nombre", "obligatorio", "min_select", "max_select", "sort_order", "activo") &&
    isString("id") && isString("nombre") &&
    typeof command.obligatorio === "boolean" &&
    Number.isInteger(command.min_select) && (command.min_select as number) >= 0 &&
    Number.isInteger(command.max_select) && (command.max_select as number) >= 1 && (command.max_select as number) >= (command.min_select as number) &&
    Number.isInteger(command.sort_order) &&
    typeof command.activo === "boolean"
  ) return command as CatalogCommand;
  if (command.type === "catalog.modifier-group.delete" && hasOnly("type", "id") && isString("id")) return command as CatalogCommand;
  if (
    command.type === "catalog.modifier-option.upsert" &&
    hasOnly("type", "id", "group_id", "nombre", "precio_extra", "max_cantidad", "disponible", "sort_order") &&
    isString("id") && isString("group_id") && isString("nombre") &&
    typeof command.precio_extra === "number" && Number.isFinite(command.precio_extra) && command.precio_extra >= 0 &&
    Number.isInteger(command.max_cantidad) && (command.max_cantidad as number) >= 1 &&
    typeof command.disponible === "boolean" &&
    Number.isInteger(command.sort_order)
  ) return command as CatalogCommand;
  if (command.type === "catalog.modifier-option.delete" && hasOnly("type", "id") && isString("id")) return command as CatalogCommand;
  if (
    command.type === "catalog.plato-modifier-group.upsert" &&
    hasOnly("type", "id", "plato_id", "group_id", "sort_order") &&
    isString("id") && isString("group_id") &&
    (isString("plato_id") || (typeof command.plato_id === "number" && Number.isInteger(command.plato_id))) &&
    Number.isInteger(command.sort_order)
  ) return command as CatalogCommand;
  if (command.type === "catalog.plato-modifier-group.delete" && hasOnly("type", "id") && isString("id")) return command as CatalogCommand;
  if (
    command.type === "catalog.modifier-option-receta.upsert" &&
    Object.keys(command).every((key) => ["type", "id", "option_id", "insumo_id", "cantidad", "unidad"].includes(key)) &&
    isString("id") && isString("option_id") && isString("insumo_id") &&
    typeof command.cantidad === "number" && Number.isFinite(command.cantidad) && command.cantidad > 0 &&
    (command.unidad === undefined || command.unidad === null || (typeof command.unidad === "string" && command.unidad.length <= 64))
  ) return command as CatalogCommand;
  if (command.type === "catalog.modifier-option-receta.delete" && hasOnly("type", "id") && isString("id")) return command as CatalogCommand;
  return null;
}

function parseOrdersCommand(payload: unknown): OrdersCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>;
  const text = (key: string) => typeof command[key] === "string" && command[key].length > 0 && command[key].length <= 256;
  const only = (...keys: string[]) => Object.keys(command).length === keys.length && Object.keys(command).every((key) => keys.includes(key));
  const money = (key: string) => typeof command[key] === "number" && Number.isFinite(command[key]) && command[key] >= 0;
  if (command.type === "orders.table.set-state" && only("type", "tableId", "tableNumber", "state") && text("tableId") && Number.isInteger(command.tableNumber) && (command.tableNumber as number) > 0 && ["free", "occupied"].includes(String(command.state))) return command as OrdersCommand;
  if (command.type === "orders.kitchen.set-open" && only("type", "id", "isOpen") && text("id") && typeof command.isOpen === "boolean") return command as OrdersCommand;
  if (command.type === "orders.kitchen.advance" && only("type", "orderId", "nextState") && text("orderId") && ["preparing", "ready", "delivered"].includes(String(command.nextState))) return command as OrdersCommand;
  if (
    command.type === "orders.cycle.open" &&
    (only("type", "id", "businessDay", "openingCash", "cycleNumber", "openedAt") ||
      only("type", "id", "businessDay", "openingCash", "cycleNumber", "openedAt", "sucursalId")) &&
    text("id") &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(command.businessDay)) &&
    money("openingCash") &&
    Number.isInteger(command.cycleNumber) &&
    (command.cycleNumber as number) > 0 &&
    text("openedAt") &&
    (command.sucursalId === undefined || command.sucursalId === null || text("sucursalId"))
  ) return command as OrdersCommand;
  if (command.type === "orders.cycle.close" && only("type", "id", "closedAt") && text("id") && text("closedAt")) return command as OrdersCommand;
  if (command.type === "orders.cycle.mark-printed" && only("type", "id", "printedAt") && text("id") && text("printedAt")) return command as OrdersCommand;
  if (command.type === "orders.cycle.discard" && only("type", "id") && text("id")) return command as OrdersCommand;
  if (command.type !== "orders.order-to-kitchen" || !only("type", "orderId", "tableId", "tableNumber", "items") || !text("orderId") || !text("tableId") || !Number.isInteger(command.tableNumber) || (command.tableNumber as number) < 1 || !Array.isArray(command.items) || command.items.length === 0 || command.items.length > 100) return null;
  return command.items.every((item) => item && typeof item === "object" && Object.keys(item as object).length === 5 && ["id", "productId", "name"].every((key) => typeof (item as Record<string, unknown>)[key] === "string" && ((item as Record<string, string>)[key]).length > 0) && Number.isInteger((item as Record<string, unknown>).quantity) && Number((item as Record<string, unknown>).quantity) > 0 && typeof (item as Record<string, unknown>).unitPrice === "number" && Number.isFinite((item as Record<string, number>).unitPrice) && (item as Record<string, number>).unitPrice >= 0) ? command as OrdersCommand : null;
}

function parseSalesFiscalCommand(payload: unknown): SalesFiscalCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>;
  const keys = ["type", "invoiceId", "fiscalIntentId", "fiscalMode", "documentType", "total"];
  const text = (key: string) => typeof command[key] === "string" && command[key].length > 0 && command[key].length <= 256;
  if (Object.keys(command).length !== keys.length || !Object.keys(command).every((key) => keys.includes(key))) return null;
  if (command.type !== "sales.fiscal.create" || !text("invoiceId") || !text("fiscalIntentId") || !text("documentType") || !["internal_receipt", "ncf_legacy", "dgii_ecf"].includes(String(command.fiscalMode)) || typeof command.total !== "number" || !Number.isFinite(command.total) || command.total < 0) return null;
  return command as SalesFiscalCommand;
}

function parsePurchaseCommand(payload: unknown): PurchaseCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>;
  if (command.type === "purchase.cash.create") {
    return parseCashPurchaseCommand(payload);
  }
  if (command.type === "purchase.create") {
    if (typeof command.id !== "string" || !command.id.trim()) return null;
    if (typeof command.supplierId !== "string" || !command.supplierId.trim()) return null;
    if (typeof command.total !== "number" || !Number.isFinite(command.total) || command.total < 0) return null;
    if (!Array.isArray(command.items)) return null;
    return command as unknown as PurchaseCommand;
  }
  if (command.type === "purchase.delete") {
    if (typeof command.purchaseId !== "string" || !command.purchaseId.trim()) return null;
    return command as unknown as PurchaseCommand;
  }
  if (command.type === "purchase.updateFiscal") {
    if (typeof command.purchaseId !== "string" || !command.purchaseId.trim()) return null;
    if (typeof command.proveedorId !== "string" || !command.proveedorId.trim()) return null;
    if (typeof command.numeroFactura !== "string") return null;
    return command as unknown as PurchaseCommand;
  }
  return null;
}

function parseCashPurchaseCommand(payload: unknown): CashPurchaseCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>, keys = ["type", "purchaseId", "supplierId", "detailId", "inventoryMovementId", "expenseId", "inventoryProductId", "quantity", "unitCost"];
  const text = (key: string) => typeof command[key] === "string" && command[key].length > 0 && command[key].length <= 256;
  if (Object.keys(command).length !== keys.length || !Object.keys(command).every((key) => keys.includes(key)) || command.type !== "purchase.cash.create" || !keys.slice(1, 7).every(text)) return null;
  return typeof command.quantity === "number" && Number.isFinite(command.quantity) && command.quantity > 0 && typeof command.unitCost === "number" && Number.isFinite(command.unitCost) && command.unitCost >= 0 ? command as CashPurchaseCommand : null;
}

function parseReceivablesCommand(payload: unknown): ReceivablesCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>;
  const text = (key: string) => typeof command[key] === "string" && (command[key] as string).trim().length > 0 && (command[key] as string).length <= 256;
  if (command.type === "receivables.create") {
    if (!text("id") || !text("customerId")) return null;
    if (typeof command.totalAmount !== "number" || !Number.isFinite(command.totalAmount) || command.totalAmount < 0) return null;
    return command as ReceivablesCommand;
  }
  if (command.type === "receivables.payment.record") {
    if (!text("paymentId") || !text("receivableId") || !text("paymentMethod")) return null;
    if (typeof command.amount !== "number" || !Number.isFinite(command.amount) || command.amount <= 0) return null;
    return command as ReceivablesCommand;
  }
  if (command.type === "receivables.payment.void") {
    if (!text("paymentId")) return null;
    return { type: command.type, paymentId: command.paymentId as string };
  }
  return null;
}

function parsePayablesCommand(payload: unknown): PayablesCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>;
  const text = (key: string) => typeof command[key] === "string" && (command[key] as string).trim().length > 0 && (command[key] as string).length <= 256;
  if (command.type === "payables.create") {
    if (!text("id") || !text("supplierId")) return null;
    if (typeof command.totalAmount !== "number" || !Number.isFinite(command.totalAmount) || command.totalAmount < 0) return null;
    return command as PayablesCommand;
  }
  if (command.type === "payables.payment.record") {
    if (!text("paymentId") || !text("payableId") || !text("paymentMethod")) return null;
    if (typeof command.amount !== "number" || !Number.isFinite(command.amount) || command.amount <= 0) return null;
    return command as PayablesCommand;
  }
  if (command.type === "payables.payment.void") {
    if (!text("paymentId")) return null;
    return { type: command.type, paymentId: command.paymentId as string };
  }
  return null;
}

function parseExpenseCommand(payload: unknown): ExpenseCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  const text = (val: unknown) => typeof val === "string" && val.trim().length > 0 && val.length <= 512;

  if (p.type === "expense.create") {
    if (!text(p.id) || !text(p.description)) return null;
    if (typeof p.amount !== "number" || !Number.isFinite(p.amount) || p.amount <= 0) return null;
    return {
      type: "expense.create",
      id: String(p.id).trim(),
      branchId: typeof p.branchId === "string" && p.branchId.trim() ? p.branchId.trim() : (typeof p.sucursalId === "string" && p.sucursalId.trim() ? p.sucursalId.trim() : null),
      categoryId: typeof p.categoryId === "string" && p.categoryId.trim() ? p.categoryId.trim() : null,
      cycleId: typeof p.cycleId === "string" && p.cycleId.trim() ? p.cycleId.trim() : null,
      description: String(p.description).trim(),
      supplier: typeof p.supplier === "string" && p.supplier.trim() ? p.supplier.trim() : null,
      amount: p.amount,
      paymentMethod: typeof p.paymentMethod === "string" && p.paymentMethod.trim() ? p.paymentMethod.trim() : "cash",
      expenseDate: typeof p.expenseDate === "string" && p.expenseDate.trim() ? p.expenseDate.trim() : undefined,
      notes: typeof p.notes === "string" && p.notes.trim() ? p.notes.trim() : null,
    };
  }

  if (p.type === "expense.delete") {
    if (!text(p.id)) return null;
    return { type: "expense.delete", id: String(p.id).trim() };
  }

  if (p.type === "expense.category.create") {
    if (!text(p.id) || !text(p.name)) return null;
    return {
      type: "expense.category.create",
      id: String(p.id).trim(),
      name: String(p.name).trim(),
      description: typeof p.description === "string" && p.description.trim() ? p.description.trim() : null,
      color: typeof p.color === "string" && p.color.trim() ? p.color.trim() : "#ff906d",
    };
  }

  if (p.type === "expense.category.delete") {
    if (!text(p.id)) return null;
    return { type: "expense.category.delete", id: String(p.id).trim() };
  }

  return null;
}

function parseCustomerCommand(payload: unknown): CustomerCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const p = payload as Record<string, unknown>;
  const text = (val: unknown) => typeof val === "string" && val.trim().length > 0 && val.length <= 512;

  if (p.type === "customer.upsert") {
    if (!text(p.id) || !text(p.name)) return null;
    return {
      type: "customer.upsert",
      id: String(p.id).trim(),
      name: String(p.name).trim(),
      phone: typeof p.phone === "string" && p.phone.trim() ? p.phone.trim() : null,
      email: typeof p.email === "string" && p.email.trim() ? p.email.trim().toLowerCase() : null,
      documentId: typeof p.documentId === "string" && p.documentId.trim() ? p.documentId.trim() : null,
      address: typeof p.address === "string" && p.address.trim() ? p.address.trim() : null,
      notes: typeof p.notes === "string" && p.notes.trim() ? p.notes.trim() : null,
    };
  }

  if (p.type === "customer.delete") {
    if (!text(p.id)) return null;
    return { type: "customer.delete", id: String(p.id).trim() };
  }

  return null;
}

function parsePayrollCommand(payload: unknown): PayrollCommand | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
  const command = payload as Record<string, unknown>;
  if (!isNonEmptyText(command.tenantId) || !isNonEmptyText(command.sucursalId) || !isNonEmptyText(command.type)) return null;

  if (command.type === "payroll.getEmployees") {
    return command as PayrollCommand;
  }

  if (command.type === "payroll.getPayments") {
    return isExactObject(payload, ["type", "tenantId", "sucursalId", "employeeId"])
      ? (command as PayrollCommand)
      : null;
  }

  if (command.type === "payroll.disableEmployee") {
    return isExactObject(payload, ["type", "tenantId", "sucursalId", "employeeId"]) && isNonEmptyText(command.employeeId)
      ? (command as PayrollCommand)
      : null;
  }

  if (command.type === "payroll.upsertEmployee") {
    if (!isExactObject(payload, ["type", "tenantId", "sucursalId", "employee"])) return null;
    return isValidPayrollEmployee(command.employee) ? (command as PayrollCommand) : null;
  }

  if (command.type === "payroll.getPaymentContext") {
    if (!isExactObject(payload, ["type", "tenantId", "sucursalId", "payload"])) return null;
    return isValidPaymentContextPayload(command.payload, false) ? (command as PayrollCommand) : null;
  }

  if (command.type === "payroll.createPayment") {
    if (!isExactObject(payload, ["type", "tenantId", "sucursalId", "payload"])) return null;
    return isValidPaymentContextPayload(command.payload, true) ? (command as PayrollCommand) : null;
  }

  if (command.type === "payroll.deletePayment") {
    if (!isExactObject(payload, ["type", "tenantId", "sucursalId", "paymentId"], false)) return null;
    return isNonEmptyText((payload as Record<string, unknown>).paymentId) ? (command as PayrollCommand) : null;
  }

  return null;
}

function parseSavedAccount(payload: unknown): { email: string; password: string | null } | null {
  if (!isExactObject(payload, ["email", "password"], false)) return null;
  const { email, password } = payload as Record<string, unknown>;
  if (typeof email !== "string" || email.trim().length === 0 || email.length > 320) return null;
  if (password !== null && (typeof password !== "string" || password.length === 0 || password.length > 1024)) return null;
  return { email, password };
}

function parseId(payload: unknown): string | null {
  return isExactObject(payload, ["id"], false) && isNonEmptyText((payload as Record<string, unknown>).id)
    ? (payload as { id: string }).id
    : null;
}

function parseSessionIdentity(payload: unknown): { tenantId: string; userId: string } | null {
  if (!isExactObject(payload, ["tenantId", "userId"], false)) return null;
  const record = payload as Record<string, unknown>;
  return isNonEmptyText(record.tenantId) && isNonEmptyText(record.userId)
    ? { tenantId: record.tenantId, userId: record.userId }
    : null;
}

function parseSessionPreference(payload: unknown): { tenantId: string; userId: string; allowedBranchIds: string[]; defaultBranchId: string | null } | null {
  if (!isExactObject(payload, ["tenantId", "userId", "allowedBranchIds", "defaultBranchId"], false)) return null;
  const record = payload as Record<string, unknown>;
  if (!isNonEmptyText(record.tenantId) || !isNonEmptyText(record.userId) || !Array.isArray(record.allowedBranchIds) || record.allowedBranchIds.length > 100) return null;
  if (!record.allowedBranchIds.every(isNonEmptyText) || (record.defaultBranchId !== null && !isNonEmptyText(record.defaultBranchId))) return null;
  return { tenantId: record.tenantId, userId: record.userId, allowedBranchIds: record.allowedBranchIds, defaultBranchId: record.defaultBranchId as string | null };
}

function parsePayrollSyncAccessToken(payload: unknown): string | null | undefined {
  if (payload === null) return null;
  if (!isExactObject(payload, ["accessToken"], false)) return undefined;
  const accessToken = (payload as Record<string, unknown>).accessToken;
  if (typeof accessToken !== "string" || accessToken.length > 8192) return undefined;

  const parts = accessToken.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { exp?: unknown; sub?: unknown };
    if (typeof claims.sub !== "string" || typeof claims.exp !== "number" || !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return accessToken;
}

function isValidPayrollEmployee(value: unknown): boolean {
  if (!isExactObject(value, ["id", "firstName", "lastName", "role", "baseSalaryCents", "frequency", "isActive"])) return false;
  const employee = value as Record<string, unknown>;
  return (
    (employee.id === undefined || isNonEmptyText(employee.id)) &&
    isNonEmptyText(employee.firstName) &&
    isNonEmptyText(employee.lastName) &&
    isNonEmptyText(employee.role) &&
    isCents(employee.baseSalaryCents) &&
    isPayrollFrequency(employee.frequency) &&
    typeof employee.isActive === "boolean"
  );
}

function isValidPaymentContextPayload(value: unknown, requirePaymentAmount: boolean): boolean {
  const keys = requirePaymentAmount
    ? ["employeeId", "period", "frequency", "paymentAmountCents", "receiptSnapshot", "adjustments", "paymentDate"]
    : ["employeeId", "period", "frequency", "adjustments"];

  if (!isExactObject(value, keys)) return false;
  const payload = value as Record<string, unknown>;

  return (
    isNonEmptyText(payload.employeeId) &&
    isValidPayrollPeriod(payload.period, payload.frequency) &&
    isPayrollFrequency(payload.frequency) &&
    (!requirePaymentAmount || isCents(payload.paymentAmountCents)) &&
    (!requirePaymentAmount || typeof payload.receiptSnapshot === "string") &&
    (payload.paymentDate === undefined || typeof payload.paymentDate === "string") &&
    Array.isArray(payload.adjustments) &&
    payload.adjustments.every(isValidAdjustment)
  );
}

function isValidAdjustment(value: unknown): boolean {
  if (!isExactObject(value, ["kind", "type", "scope", "amountCents", "note"])) return false;
  const adjustment = value as Record<string, unknown>;
  if (!PAYROLL_ADJUSTMENT_KINDS.includes(adjustment.kind as (typeof PAYROLL_ADJUSTMENT_KINDS)[number])) return false;
  if (!PAYROLL_ADJUSTMENT_SCOPES.includes(adjustment.scope as (typeof PAYROLL_ADJUSTMENT_SCOPES)[number])) return false;
  if (!isNonEmptyText(adjustment.type) || !isCents(adjustment.amountCents) || typeof adjustment.note !== "string") return false;
  if (adjustment.kind === "discount" && adjustment.note.trim().length === 0) return false;
  return true;
}

function isExactObject(value: unknown, keys: string[], allowUndefinedKeys = true): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  const valueKeys = Object.keys(record);
  if (!valueKeys.every((key) => keys.includes(key))) return false;
  if (!allowUndefinedKeys && !keys.every((key) => key in record)) return false;
  for (const key of valueKeys) {
    const nestedValue = record[key];
    if (nestedValue && typeof nestedValue === "object" && !Array.isArray(nestedValue) && key !== "employee" && key !== "payload") {
      return false;
    }
  }
  return true;
}

function isNonEmptyText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 256;
}

function isCents(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isPayrollFrequency(value: unknown): boolean {
  return PAYROLL_FREQUENCIES.includes(value as (typeof PAYROLL_FREQUENCIES)[number]);
}

function isValidPayrollPeriod(period: unknown, frequency: unknown): boolean {
  if (typeof period !== "string" || !isPayrollFrequency(frequency)) return false;
  if (frequency === "monthly") return /^\d{4}-\d{2}$/.test(period);
  if (frequency === "biweekly") return /^\d{4}-\d{2}-(1|2)$/.test(period);
  return /^\d{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$/.test(period);
}
