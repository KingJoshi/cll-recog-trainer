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

test("Solve layout preserves the session, supports Zen and remembers Performance", async ({ page }) => {
  await boot(page);
  const layout = page.getByLabel("Solve layout", { exact: true });
  const session = page.locator("#solveSessionSelect");
  const originalSession = await session.inputValue();
  const scramble = await page.locator("#solveScrambleText").textContent();
  await expect(layout).toHaveValue("balanced");
  await expect(page.locator("#sessionMetrics strong").first()).toHaveText("0");
  await layout.selectOption("performance");
  await layout.selectOption("zen");
  await expect(page.locator(".app-header")).toBeHidden();
  await expect(page.locator(".cube-card")).toBeHidden();
  await expect(page.locator("#solveTimerPad")).toBeInViewport();
  await page.keyboard.press("Shift+z");
  await expect(layout).toHaveValue("performance");
  await expect(page.locator(".app-header")).toBeVisible();
  await expect(session).toHaveValue(originalSession);
  await expect(page.locator("#solveScrambleText")).toHaveText(scramble);
  await page.reload();
  await expect(layout).toHaveValue("performance");
  await layout.selectOption("balanced");
  await expect(page.locator(".stage")).toHaveAttribute("data-layout", "balanced");
});

test("the wide screen cube can be moved below the timer", async ({ page }) => {
  await boot(page);
  const cube = page.locator(".cube-card");
  const timer = page.locator("#solveSurface");
  const timerBox = await timer.boundingBox();
  expect((await cube.boundingBox()).x).toBeGreaterThanOrEqual(timerBox.x + timerBox.width);
  await page.click("#settingsBtn");
  await page.uncheck("#settingsDesktopMultiPane");
  await page.click("#settingsModalCloseBtn");
  const stackedTimer = await timer.boundingBox();
  expect((await cube.boundingBox()).y).toBeGreaterThanOrEqual(stackedTimer.y + stackedTimer.height);
});

test.describe("mobile Solve controls", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("puzzle, layout and session selectors have full-height tap targets", async ({ page }) => {
    await boot(page);
    for (const id of ["puzzleSelect", "solveLayout", "solveSessionSelect"]) {
      const select = page.locator("#" + id);
      await expect(select).toBeInViewport({ ratio: 1 });
      expect((await select.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
  });
});
