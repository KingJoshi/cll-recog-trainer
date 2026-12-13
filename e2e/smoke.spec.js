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

test("Solve layout preserves the session, supports Zen and remembers Stats", async ({ page }) => {
  await boot(page);
  const layout = page.getByLabel("Solve layout", { exact: true });
  const session = page.locator("#solveSessionSelect");
  const originalSession = await session.inputValue();
  const scramble = await page.locator("#solveScrambleText").textContent();
  await expect(layout).toHaveValue("balanced");
  await expect(page.locator("#sessionMetrics strong").first()).toHaveText("0");
  await layout.selectOption({ label: "Stats" });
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
  await expect(layout.locator("option:checked")).toHaveText("Stats");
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

test("the header remembers the event and the side panel stays clear of the cube", async ({ page }) => {
  await boot(page);
  const picker = page.getByRole("banner").getByRole("combobox", { name: "Puzzle or event" });
  await picker.selectOption("222");
  await expect(page.locator(".stage")).toHaveAttribute("data-puzzle", "222");
  await page.reload();
  await expect(picker).toHaveValue("222");
  const panel = page.locator("#quickTogglesDock");
  await expect(panel).toBeVisible();
  const cube = await page.locator(".cube-card").boundingBox();
  expect((await panel.boundingBox()).x).toBeGreaterThanOrEqual(cube.x + cube.width);
  await expect(page.locator("#quickToggleSolutionsBtn")).toHaveText(/1st (Face|Layer) Solutions/);
});

test.describe("mobile Solve controls", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("side panel explains its controls and dismisses after use", async ({ page }) => {
    await boot(page);
    const trigger = page.locator("#quickTogglesCollapseBtn");
    const panel = page.locator("#quickTogglesList");
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    const header = await page.locator(".app-header").boundingBox();
    const opener = await trigger.boundingBox();
    expect(opener.y + opener.height).toBeLessThanOrEqual(header.y + header.height);
    expect(opener.width).toBeGreaterThanOrEqual(44);
    await trigger.tap();
    await expect(panel.getByText("Stats & History")).toBeVisible();
    await panel.getByText("Hidden faces").tap();
    await expect(page.locator("#quickToggleReflectionBtn")).toHaveAttribute("aria-pressed", "false");
    await expect(panel).toBeHidden();
    await trigger.tap();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.tap();
    await page.locator(".header-brand").tap();
    await expect(panel).toBeHidden();
  });

  test("puzzle, layout and session selectors have full-height tap targets", async ({ page }) => {
    await boot(page);
    for (const id of ["puzzleSelect", "solveLayout", "solveSessionSelect"]) {
      const select = page.locator("#" + id);
      await expect(select).toBeInViewport({ ratio: 1 });
      expect((await select.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await page.locator("#solveLayout").selectOption({ label: "Stats" });
    await expect(page.locator(".stage")).toHaveAttribute("data-layout", "performance");
  });
});
