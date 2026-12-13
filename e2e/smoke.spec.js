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
