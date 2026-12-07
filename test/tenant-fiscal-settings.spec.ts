import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { mainWindow } from "./support/electronMainWindow";
import { dismissPaymentAlertIfPresent } from "./helpers/appAlerts";
import { settleLoginOrShell } from "./support/authSettle";

const TEST_EMAIL_ENV = 'CYBERBISTRO_TEST_EMAIL';
const TEST_PASSWORD_ENV = 'CYBERBISTRO_TEST_PASSWORD';

interface BrowserDiagnostics {
  consoleMessages: string[];
  pageErrors: string[];
}

function attachDiagnostics(page: Page): BrowserDiagnostics {
  const diagnostics: BrowserDiagnostics = { consoleMessages: [], pageErrors: [] };
  page.on('console', (message) => {
    if (['error', 'warning', 'info'].includes(message.type())) {
      diagnostics.consoleMessages.push(`[${message.type()}] ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => {
    diagnostics.pageErrors.push(error.stack || error.message);
  });
  return diagnostics;
}

async function attachDiagnosticsOnFailure(diagnostics: BrowserDiagnostics[]): Promise<void> {
  const output = diagnostics
    .flatMap((entry, index) => [
      `# Window ${index + 1}`,
      '## Page errors',
      ...(entry.pageErrors.length ? entry.pageErrors : ['<none>']),
      '## Console',
      ...(entry.consoleMessages.length ? entry.consoleMessages : ['<none>']),
    ])
    .join('\n');

  await test.info().attach('electron-browser-diagnostics.txt', {
    body: output,
    contentType: 'text/plain',
  });
}

async function launchApp(diagnostics: BrowserDiagnostics[]): Promise<{ app: ElectronApplication; window: Page }> {
  const app = await electron.launch({ args: ['.'] });
  const window = await mainWindow(app);
  diagnostics.push(attachDiagnostics(window));
  await loginIfNeeded(window);
  await waitForAppShell(window);
  return { app, window };
}

async function revealSidebar(page: Page): Promise<void> {
  // Best-effort: if the collapsed-sidebar toggle is currently showing, open it.
  // Safe to call before login (the toggle simply is not there yet → no-op).
  const showSidebar = page.getByRole('button', { name: 'Mostrar barra lateral' });
  if (await showSidebar.isVisible().catch(() => false)) {
    await showSidebar.click();
  }
}

async function waitForAppShell(page: Page): Promise<void> {
  // Wait for the shell to mount (sidebar toggle or the Mesas nav), then reveal
  // the sidebar if collapsed, then confirm the nav is reachable.
  const showSidebar = page.getByRole('button', { name: 'Mostrar barra lateral' });
  const mesas = page.locator('aside').getByRole('button', { name: /^Mesas$/ });
  await expect(showSidebar.or(mesas).first()).toBeVisible({ timeout: 20_000 });
  await dismissPaymentAlertIfPresent(page);
  await revealSidebar(page);
  await expect(mesas).toBeVisible({ timeout: 20_000 });
}

async function loginIfNeeded(page: Page): Promise<void> {
  const shell = page.locator('aside').getByRole('button', { name: /^Mesas$/ })
    .or(page.getByRole('button', { name: 'Mostrar barra lateral' }))
    .or(page.locator('button:has-text("Cerrar Sesión")'));

  if ((await settleLoginOrShell(page, shell)) === 'shell') {
    await dismissPaymentAlertIfPresent(page);
    return;
  }

  const emailInput = page.locator('input[type="email"]').first();
  if (!(await emailInput.isVisible().catch(() => false))) {
    return;
  }

  const passwordInput = page.locator('input[type="password"], input[autocomplete="current-password"]').first();
  const email = process.env[TEST_EMAIL_ENV] || 'test@test.com';
  const password = process.env[TEST_PASSWORD_ENV] || 'lia2026';

  try {
    if (await emailInput.isVisible()) await emailInput.fill(email, { timeout: 2000 });
    if (await passwordInput.isVisible()) await passwordInput.fill(password, { timeout: 2000 });
  } catch (e) {
    // Ignore fill errors if it disappeared
  }

  await revealSidebar(page);
  if (await page.locator('aside').getByRole('button', { name: /^Mesas$/ }).isVisible().catch(() => false)) {
    return;
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await revealSidebar(page);
    if (await page.locator('aside').getByRole('button', { name: /^Mesas$/ }).isVisible().catch(() => false)) {
      break;
    }

    const loginButton = page.getByRole('button', { name: /Iniciar Sesión/i }).first();
    await loginButton.click({ timeout: 5_000 }).catch(async (error: unknown) => {
      if (attempt === 3) throw error;
    });

    await revealSidebar(page);
    if (await page.locator('aside').getByRole('button', { name: /^Mesas$/ }).isVisible().catch(() => false)) {
      break;
    }
  }

  await waitForAppShell(page);
}

async function openAjustesModule(page: Page): Promise<void> {
  const ajustesNav = page.locator('aside').getByRole('button', { name: /^Ajustes$/ }).first();
  
  if (await ajustesNav.isVisible().catch(() => false)) {
    await ajustesNav.click();
  } else {
    await page.evaluate(() => { window.location.hash = '/ajustes'; });
  }

  const facturacionTab = page.getByRole('tab', { name: 'Facturación', exact: true });
  await expect(facturacionTab).toBeVisible({ timeout: 20_000 });
  await facturacionTab.click();

  await expect(page.getByRole('heading', { name: /Configuración Fiscal/i })).toBeVisible({ timeout: 20_000 });
}
// The fiscal mode and e-CF sequences are no longer editable here (NCF Tradicional and the B
// sequences were removed in dd1a595f; e-CF counters are managed by the fiscal worker). The
// "Sin comprobante por defecto" checkbox is the fiscal setting every tenant can still change,
// so it carries the save -> full reload -> persisted round trip.
function sinComprobanteCheckbox(page: Page) {
  return page
    .locator('label', { hasText: 'Sin comprobante por defecto' })
    .locator('input[type="checkbox"]');
}

async function saveFiscalSettings(page: Page): Promise<void> {
  const guardarBtn = page.getByRole('button', { name: /Guardar Cambios/i });
  await expect(guardarBtn).toBeEnabled();
  await guardarBtn.click();
  await page.waitForTimeout(2000);
}

test('tenant fiscal settings can be saved and persisted after navigation', async () => {
  test.setTimeout(180_000);

  let electronApp: ElectronApplication | undefined;
  let window: Page | undefined;
  let originalSinComprobante: boolean | undefined;
  const diagnostics: BrowserDiagnostics[] = [];

  try {
    ({ app: electronApp, window } = await launchApp(diagnostics));

    await openAjustesModule(window);

    const checkbox = sinComprobanteCheckbox(window);
    await expect(checkbox).toBeVisible({ timeout: 15_000 });
    originalSinComprobante = await checkbox.isChecked();
    const testValue = !originalSinComprobante;

    await checkbox.setChecked(testValue);
    await saveFiscalSettings(window);

    // Real full reload instead of just navigating away
    await window.reload();
    await loginIfNeeded(window);
    await openAjustesModule(window);

    const reloaded = sinComprobanteCheckbox(window);
    await expect(reloaded).toBeVisible({ timeout: 15_000 });
    if (testValue) {
      await expect(reloaded).toBeChecked({ timeout: 15_000 });
    } else {
      await expect(reloaded).not.toBeChecked({ timeout: 15_000 });
    }

    // Restore the original value
    await reloaded.setChecked(originalSinComprobante);
    await saveFiscalSettings(window);
    originalSinComprobante = undefined;

    const pageErrors = diagnostics.flatMap((entry) => entry.pageErrors);
    expect(pageErrors, `Unexpected Electron page errors:\n${pageErrors.join('\n')}`).toEqual([]);
  } catch (error) {
    await attachDiagnosticsOnFailure(diagnostics);
    throw error;
  } finally {
    if (electronApp) {
      window = await mainWindow(electronApp).catch(() => window);
      if (window && originalSinComprobante !== undefined) {
        try {
          await openAjustesModule(window);
          const checkbox = sinComprobanteCheckbox(window);
          if ((await checkbox.isChecked()) !== originalSinComprobante) {
            await checkbox.setChecked(originalSinComprobante);
            await saveFiscalSettings(window);
          }
        } catch (restoreError) {
          await attachDiagnosticsOnFailure(diagnostics);
          console.error('Failed to restore settings:', restoreError);
        }
      }
      await electronApp.close();
    }
  }
});
