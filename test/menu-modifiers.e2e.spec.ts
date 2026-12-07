import { expect, test, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dismissPaymentAlertIfPresent } from "./helpers/appAlerts";
import { mainWindow } from "./support/electronMainWindow";

/**
 * Real end-to-end modifier groups journey:
 *   1. Login (Profesional+ test tenant).
 *   2. Navigate via sidebar "Menú" -> Opciones tab: create required group
 *      "Elige tu carne" with options "Pollo" (+0) and "Res" (+75).
 *   3. Link "Elige tu carne" to a dish in Menú -> dish Opciones tab.
 *   4. Navigate via sidebar "Venta" -> tap dish -> ModifierPickerDialog opens.
 *   5. Verify "Agregar a la orden" is disabled until a meat is chosen.
 *   6. Choose "Res" -> confirm button updates to base + 75 -> add to order.
 *   7. Verify order line in POS cart displays "Res (+75)".
 *   8. Clean up the created group in finally.
 *
 * Skips gracefully when CYBERBISTRO_E2E_EMAIL / CYBERBISTRO_E2E_PASSWORD are unset.
 */

const EMAIL = process.env.CYBERBISTRO_E2E_EMAIL;
const PASSWORD = process.env.CYBERBISTRO_E2E_PASSWORD;
const PRODUCT = process.env.CYBERBISTRO_E2E_PRODUCT;
const hasJourneyConfig = Boolean(EMAIL && PASSWORD);

// Unique per run: a run that fails before cleanup leaves its group in the shared E2E account,
// and a fixed name would then match several groups in the next run.
const GROUP_NAME = `Elige tu carne ${Date.now().toString(36)}`;

async function launchApp(): Promise<{
  app: ElectronApplication;
  page: Page;
  userDataDirectory: string;
}> {
  const userDataDirectory = await mkdtemp(join(tmpdir(), "cloudix-modifiers-e2e-"));
  const app = await electron.launch({
    args: [".", `--user-data-dir=${userDataDirectory}`],
  });
  const page = await mainWindow(app);
  await page.setViewportSize({ width: 1280, height: 800 });
  return { app, page, userDataDirectory };
}

// Fall back to process-tree kill on Windows if a native dialog or child process blocks graceful close.
async function closeApp(app: ElectronApplication, userDataDirectory?: string): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<"timeout">((resolve) => {
    timer = setTimeout(() => resolve("timeout"), 10_000);
  });
  const closing = app.close().then(() => "closed" as const, () => "closed" as const);
  const result = await Promise.race([closing, timedOut]);
  clearTimeout(timer);
  if (result !== "closed") {
    const child = app.process();
    if (child.pid !== undefined && child.exitCode === null) {
      const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      if (process.platform === "win32") {
        await new Promise<void>((resolve) => {
          execFile("taskkill", ["/pid", String(child.pid), "/T", "/F"], () => resolve());
        });
      } else {
        child.kill("SIGKILL");
      }
      await exited;
    }
  }
  if (userDataDirectory) {
    await rm(userDataDirectory, { recursive: true, force: true }).catch(() => {});
  }
}

test("menu modifier groups: create, link to dish, pick in POS, and clean up", async () => {
  test.skip(
    !hasJourneyConfig,
    "Set CYBERBISTRO_E2E_EMAIL and CYBERBISTRO_E2E_PASSWORD (linked Profesional+ test tenant) to run this journey.",
  );
  test.setTimeout(120_000);

  const { app, page, userDataDirectory } = await launchApp();
  page.on("dialog", (dialog) => void dialog.dismiss().catch(() => undefined));
  const consoleLines: string[] = [];
  page.on("console", (msg) => consoleLines.push(`${msg.type()}: ${msg.text()}`));

  let createdGroup = false;

  try {
    // 1. Login
    await page.getByLabel("Correo").fill(EMAIL!);
    await page.getByLabel("Contraseña").fill(PASSWORD!);
    await page.getByRole("button", { name: "Iniciar Sesión" }).click();

    await expect(page.getByRole("button", { name: /Seleccionar mesa|Mesa \d+/ })).toBeVisible({
      timeout: 30_000,
    });
    await dismissPaymentAlertIfPresent(page);

    // 2. Navigate to Menú via sidebar
    await page.getByRole("button", { name: "Menú", exact: true }).click();
    await expect(page).toHaveURL(/#\/menu-links/);
    await expect(page.getByRole("heading", { name: "Menú", exact: true })).toBeVisible({
      timeout: 15_000,
    });

    // Identify target dish name and base price from the Menú tab
    const dishListSection = page.locator('section[aria-label="Platos"]');
    const targetDishButton = PRODUCT
      ? dishListSection.locator("button", { hasText: PRODUCT }).first()
      : dishListSection.locator("button").first();
    await expect(targetDishButton).toBeVisible({ timeout: 15_000 });
    await targetDishButton.click();

    const dishEditor = page.locator('aside[aria-label="Editor del plato"]');
    const dishName = ((await dishEditor.locator("h3").textContent()) ?? "").trim();
    const basePriceInput = dishEditor.locator("#dish-price");
    const basePrice = Number(await basePriceInput.inputValue());
    expect(dishName.length).toBeGreaterThan(0);
    expect(Number.isFinite(basePrice)).toBe(true);

    // 3. Open Opciones tab and create group "Elige tu carne" (required, Pollo +0, Res +75)
    // The dish editor also exposes an "Opciones" tab, so target the workspace tab by id.
    await page.locator("#menu-tab-opciones").click();
    await page.getByRole("button", { name: "+ Grupo" }).click();
    createdGroup = true;

    const groupEditor = page.locator('section[aria-label="Editor del grupo"]');
    await expect(groupEditor).toBeVisible({ timeout: 15_000 });

    const nameInput = groupEditor.getByLabel("Nombre del grupo");
    await nameInput.fill(GROUP_NAME);
    await groupEditor.getByRole("button", { name: "Obligatorio", exact: true }).click();
    await groupEditor.getByLabel("Mínimo").fill("1");
    await groupEditor.getByLabel("Máximo").fill("1");

    const saveGroupBtn = groupEditor.getByRole("button", { name: "Guardar", exact: true });
    await expect(saveGroupBtn).toBeEnabled();
    await saveGroupBtn.click();
    await expect(saveGroupBtn).toBeDisabled({ timeout: 10_000 });

    // Option 1: Pollo (+0)
    await groupEditor.getByRole("button", { name: "Agregar opción" }).click();
    const optionNameInputs = groupEditor.locator('input[aria-label^="Nombre de opción"]');
    await expect(optionNameInputs.nth(0)).toBeVisible({ timeout: 10_000 });
    await optionNameInputs.nth(0).fill("Pollo");
    await optionNameInputs.nth(0).press("Enter");
    await expect(groupEditor.locator('input[aria-label="Precio extra de Pollo"]')).toBeVisible({
      timeout: 10_000,
    });
    await groupEditor.locator('input[aria-label="Precio extra de Pollo"]').fill("0");
    await groupEditor.locator('input[aria-label="Precio extra de Pollo"]').press("Enter");

    // Option 2: Res (+75)
    await groupEditor.getByRole("button", { name: "Agregar opción" }).click();
    await expect(optionNameInputs.nth(1)).toBeVisible({ timeout: 10_000 });
    await optionNameInputs.nth(1).fill("Res");
    await optionNameInputs.nth(1).press("Enter");
    const resPriceInput = groupEditor.locator('input[aria-label="Precio extra de Res"]');
    await expect(resPriceInput).toBeVisible({ timeout: 10_000 });
    await resPriceInput.fill("75");
    await resPriceInput.press("Enter");

    // 4. Link "Elige tu carne" to the target dish
    await page.getByRole("tab", { name: "Menú", exact: true }).click();
    await dishListSection.locator("button", { hasText: dishName }).first().click();
    await dishEditor.getByRole("tab", { name: "Opciones" }).click();
    await dishEditor.getByRole("button", { name: "Usar grupo existente" }).click();
    // TEMP DIAGNOSTIC (not for merge): what does local SQLite hold right before linking?
    {
      const snapshot = await page.evaluate(async (name) => {
        const api = (window as unknown as { electronAPI?: { listCatalog?: () => Promise<{ data?: Record<string, Array<Record<string, unknown>>> }> } }).electronAPI;
        const res = await api?.listCatalog?.();
        const data = res?.data ?? {};
        const platos = (data.platos ?? []).filter((p) => String(p.nombre ?? "").includes(name));
        return JSON.stringify({
          platoCount: (data.platos ?? []).length,
          matchingPlatos: platos.map((p) => ({ id: p.id, nombre: p.nombre, tenant_id: p.tenant_id, deleted_at: p.deleted_at })),
          groups: (data.modifierGroups ?? []).map((g) => ({ id: g.id, nombre: g.nombre, tenant_id: g.tenant_id })),
          links: data.platoModifierGroups ?? [],
          tenant: data.tenant ? { id: (data.tenant as Record<string, unknown>).id } : null,
        });
      }, dishName);
      console.log("[diag sqlite before link] " + snapshot);
      const probe = await page.evaluate(async () => {
        const api = (window as unknown as { electronAPI?: { syncCloudPlatos?: (rows: unknown[]) => Promise<unknown> } }).electronAPI;
        if (!api?.syncCloudPlatos) return "syncCloudPlatos missing from preload";
        try {
          return JSON.stringify(await api.syncCloudPlatos([{ id: 990001, nombre: "diag probe", precio: 1, categoria: "x", disponible: true, va_a_cocina: false }]));
        } catch (error) {
          return "rejected: " + String(error instanceof Error ? error.message : error);
        }
      });
      console.log("[diag seed probe] " + probe);
      const after = await page.evaluate(async () => {
        const api = (window as unknown as { electronAPI?: { listCatalog?: () => Promise<{ data?: Record<string, Array<Record<string, unknown>>> }> } }).electronAPI;
        const res = await api?.listCatalog?.();
        return JSON.stringify((res?.data?.platos ?? []).map((p) => ({ id: p.id, nombre: p.nombre, tenant_id: p.tenant_id })).slice(0, 5));
      });
      console.log("[diag after probe] " + after);
      console.log("[diag renderer console] " + consoleLines.filter((l) => /^(warning|error)/.test(l)).slice(0, 25).join(" | "));
    }
    await dishEditor.getByRole("button", { name: new RegExp(GROUP_NAME) }).click();
    await expect(
      dishEditor.getByRole("button", { name: `Desvincular grupo ${GROUP_NAME}` }),
    ).toBeVisible({ timeout: 10_000 });

    // 5. Go to POS ("Venta") and tap the dish
    await page.getByRole("button", { name: "Venta", exact: true }).click();
    await expect(page.getByRole("button", { name: /Seleccionar mesa|Mesa \d+/ })).toBeVisible({
      timeout: 15_000,
    });

    const dishCard = page.locator("div.cursor-pointer.group", { hasText: dishName }).first();
    await expect(dishCard).toBeVisible({ timeout: 15_000 });
    await dishCard.click();

    // 6. Picker opens; confirm button is disabled until a meat is chosen
    const dialog = page.getByRole("dialog", { name: `Opciones de ${dishName}` });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    const confirmBtn = dialog.getByRole("button", { name: /Agregar a la orden/ });
    await expect(confirmBtn).toBeDisabled();

    // 7. Choose "Res" (+75) -> button enables and reflects base + 75
    const initialConfirmText = (await confirmBtn.textContent()) ?? "";
    await dialog.getByRole("button", { name: /Res/ }).click();
    await expect(confirmBtn).toBeEnabled();
    await expect(confirmBtn).not.toHaveText(initialConfirmText);
    const updatedConfirmText = (await confirmBtn.textContent()) ?? "";
    const numericMatch = updatedConfirmText.match(/[\d,.]+(?=\s*$)/);
    expect(numericMatch).not.toBeNull();
    const parsedPrice = Number(numericMatch![0].replace(/,/g, ""));
    expect(parsedPrice).toBeCloseTo(basePrice + 75, 2);

    // 8. Add to order -> order line shows the chosen option
    await confirmBtn.click();
    await expect(dialog).toBeHidden({ timeout: 5_000 });
    await expect(page.getByText(/Res \(\+75\)/)).toBeVisible({ timeout: 10_000 });
  } finally {
    if (createdGroup) {
      try {
        await page.getByRole("button", { name: "Menú", exact: true }).click();
        await page.locator("#menu-tab-opciones").click();
        const groupBtn = page
          .locator('section[aria-label="Grupos"] button', { hasText: GROUP_NAME })
          .first();
        if (await groupBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
          await groupBtn.click();
          const deleteBtn = page.getByRole("button", { name: `Eliminar grupo ${GROUP_NAME}` });
          if (await deleteBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
            await deleteBtn.click();
            await page.getByRole("button", { name: "Confirmar", exact: true }).click();
            await expect(deleteBtn).toBeHidden({ timeout: 10_000 }).catch(() => {});
            // Push the delete before closing, or the group stays in the cloud account.
            await page
              .evaluate(() => (window as unknown as { electronAPI?: { triggerSync?: () => Promise<unknown> } }).electronAPI?.triggerSync?.())
              .catch(() => undefined);
          }
        }
      } catch {
        // Best-effort cleanup so closeApp always runs
      }
    }
    await closeApp(app, userDataDirectory);
  }
});
