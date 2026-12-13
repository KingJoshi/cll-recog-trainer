import { test, expect } from "@playwright/test";
import { boot, disableInspection, start, storedSolves } from "./helpers.js";

test("solve and open settings after reload", async ({ page }) => {
  await boot(page);
  await disableInspection(page);
  await start(page);
  await page.keyboard.press("Space");
  await expect.poll(async () => (await storedSolves(page)).length).toBe(1);
  await page.reload();
  await expect(page.locator("#solveSessionSelect option:checked")).toContainText("(1)");
  await page.click("#settingsBtn");
  await expect(page.locator("#settingsModal")).toBeVisible();
});

test("Cloud Sync initializes Google sign-in on demand without manual setup", async ({ page }) => {
  await page.addInitScript(() => {
    const initTokenClient = ({ client_id }) => {
      window.initializedGoogleClientId = client_id;
      return {};
    };
    window.google = { accounts: { oauth2: { initTokenClient } } };
  });
  await boot(page);
  const clientId = () => page.evaluate(() => window.initializedGoogleClientId);
  expect(await clientId()).toBeUndefined();
  await page.click("#cloudSyncBtn");
  await expect(page.locator("#cloudSyncSignInBtn")).toBeEnabled();
  await expect(page.locator("#cloudSyncSetupDetails")).toHaveJSProperty("open", false);
  await expect.poll(clientId).toBeTruthy();
});
