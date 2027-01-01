import { expect, test, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mainWindow } from "./support/electronMainWindow";

const UNLINKED_E2E_EMAIL = process.env.CYBERBISTRO_UNLINKED_E2E_EMAIL;
const UNLINKED_E2E_PASSWORD = process.env.CYBERBISTRO_UNLINKED_E2E_PASSWORD;
const hasUnlinkedE2ECredentials = Boolean(UNLINKED_E2E_EMAIL && UNLINKED_E2E_PASSWORD);

async function launchLoggedOutApp(): Promise<{
  app: ElectronApplication;
  page: Page;
  userDataDirectory: string;
}> {
  const userDataDirectory = await mkdtemp(join(tmpdir(), "cloudix-playwright-"));
  const app = await electron.launch({
    args: [".", `--user-data-dir=${userDataDirectory}`],
  });

  return { app, page: await mainWindow(app), userDataDirectory };
}

async function closeApp(app: ElectronApplication, userDataDirectory: string): Promise<void> {
  await app.close();
  await rm(userDataDirectory, { recursive: true, force: true });
}

test("exposes the local-first login controls through semantic selectors", async () => {
  const { app, page, userDataDirectory } = await launchLoggedOutApp();

  try {
    await expect(page.getByLabel("Correo")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByLabel("Contraseña")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: /recordar/i })).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Iniciar Sesión" })).toBeEnabled();

    const rememberMe = page.getByRole("checkbox", { name: /recordar/i });
    // Disabled until the main process reports secure storage; a key press before that is ignored.
    await expect(rememberMe).toBeEnabled({ timeout: 15_000 });
    // An unfocused window (usual on CI runners) makes useElectronInputFocusRecovery ask the main
    // process to refocus it whenever an input gains focus; that async blur/refocus can drop the key.
    // Focus the window first, then focus-and-press in one action.
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible());
      win?.focus();
    });
    await expect.poll(() => page.evaluate(() => document.hasFocus())).toBe(true);
    // The refocus can still land between the focus and the key, so press again only if it was lost.
    await expect(async () => {
      if (!(await rememberMe.isChecked())) await rememberMe.press("Space");
      await expect(rememberMe).toBeChecked({ timeout: 1_000 });
    }).toPass({ timeout: 15_000 });

    await page.getByRole("button", { name: "Registrar Nueva Unidad" }).click();
    await expect(page).toHaveURL(/#\/register$/);
  } finally {
    await closeApp(app, userDataDirectory);
  }
});

test("shows the unlinked-membership alert only for the dedicated E2E account", async () => {
  test.skip(
    !hasUnlinkedE2ECredentials,
    "CYBERBISTRO_UNLINKED_E2E_EMAIL and CYBERBISTRO_UNLINKED_E2E_PASSWORD are required; no fallback account is used.",
  );

  const { app, page, userDataDirectory } = await launchLoggedOutApp();

  try {
    await page.getByLabel("Correo").fill(UNLINKED_E2E_EMAIL!);
    await page.getByLabel("Contraseña").fill(UNLINKED_E2E_PASSWORD!);
    await page.getByRole("button", { name: "Iniciar Sesión" }).click();

    await expect(page.getByRole("alert")).toHaveText(
      "Esta cuenta no está vinculada a ningún negocio. El administrador debe darte acceso desde Soporte.",
    );
  } finally {
    await closeApp(app, userDataDirectory);
  }
});
