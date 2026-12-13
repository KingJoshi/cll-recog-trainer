import { test, expect } from "@playwright/test";
import { boot, disableInspection, openQuickSettings, storedSolves } from "./helpers.js";

async function learnCLL(page) {
  await boot(page);
  await page.selectOption("#puzzleSelect", "222");
  await page.locator('[data-mode="study"]').first().click();
  await page.click('[data-track="cll"]');
}

test("filtered Learn pool stays temporary until explicitly saved", async ({ page }) => {
  await learnCLL(page);
  await page.click('[data-group="H-Group"]');
  const drill = page.getByRole("button", { name: "Practise these 4", exact: true });
  await drill.click();
  await expect(page.locator("[data-pool-jump]")).toHaveCount(4);
  await expect(page.locator("#selectionCount")).toContainText("40 / 40");
  await page.click('[data-train-submode="recog"]');
  await page.click('[data-train-submode="alg-drill"]');
  await expect(page.locator("[data-pool-jump]")).toHaveCount(40);
  await page.click('[data-mode="study"]');
  if (!await drill.isVisible()) await page.click('[data-group="H-Group"]');
  await drill.click();
  await page.click("#saveDrillPool");
  await expect(page.locator("#selectionCount")).toContainText("4 / 40");
  await page.reload();
  await expect(page.locator("#selectionCount")).toContainText("4 / 40");
});

test("a case detail launches a one-case drill without replacing Active Cases", async ({ page }) => {
  await learnCLL(page);
  await page.click('[data-view="hybrid"]');
  const id = await page.locator("#studyPracticeThisBtn").getAttribute("data-case-id");
  await page.click("#studyPracticeThisBtn");
  await expect(page.locator("[data-pool-jump]")).toHaveCount(1);
  await expect(page.locator("[data-pool-jump]")).toContainText(id);
  await expect(page.locator("#selectionCount")).toContainText("40 / 40");
});

test("CLL remains selected in timed drills", async ({ page }) => {
  await learnCLL(page);
  await page.click('[data-mode="practice"]');
  await page.click('[data-train-submode="timed-drill"]');
  await expect(page.locator('[data-solve-target="cll"]')).toHaveAttribute("aria-pressed", "true");
});

for (const [width, height] of [[360, 740], [390, 844]]) {
  test.describe("touch " + width, () => {
    test.use({ viewport: { width, height }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    test("case drills, timed practice and playback are reachable without scrolling", async ({ page }) => {
      await learnCLL(page);
      const visibleWithoutScrolling = async selector => {
        await expect(page.locator(selector)).toBeInViewport({ ratio: 1 });
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      };
      await page.tap('[data-view="hybrid"]');
      await visibleWithoutScrolling("#studyPracticeThisBtn");
      await page.tap('.mode-btn[data-mode="practice"]');
      await page.tap('[data-train-submode="alg-drill"]');
      await visibleWithoutScrolling("#algDrillManualBtn");
      await page.tap('[data-train-submode="timed-drill"]');
      await visibleWithoutScrolling("#solveTimerPad");
      await page.tap('[data-train-submode="simulate"]');
      // The timeline scrolls after the simulator opens. Check the page once
      // the first solution move has actually come into view within its list.
      await expect(page.locator("#simStepCounter")).toContainText("Case ready");
      await expect.poll(() => page.locator("#simMoveList").evaluate(list => {
        const move = list.querySelector(".is-solution")?.getBoundingClientRect();
        const bounds = list.getBoundingClientRect();
        return !!move && move.top >= bounds.top && move.bottom <= bounds.bottom;
      })).toBe(true);
      await visibleWithoutScrolling("#simBtnPlay");
    });

    test("answers and Verify fit without scrolling and taps leave no hover tooltip", async ({ page }, info) => {
      await learnCLL(page);
      await page.tap('[data-mode="practice"]');
      await expect(page.locator("#verifyRecognitionBtn")).toBeVisible();
      await page.waitForTimeout(450);
      await page.screenshot({ path: info.outputPath("recognition.png") });
      await expect(page.locator("#appTooltip")).toBeHidden();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      const buttons = page.locator("#recognitionKeypad button, #verifyRecognitionBtn, #nextRecognitionScrambleBtn");
      for (const button of await buttons.all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
        expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
      }
      const verify = page.locator("#verifyRecognitionBtn");
      const nextCase = page.locator("#nextRecognitionScrambleBtn");
      await expect(verify).toBeDisabled();
      await expect(nextCase).toHaveText("Skip");
      await nextCase.tap();
      await expect(page.locator("#practiceScoreVal")).toHaveText("0 / 0");
      await page.tap('#recognitionKeypad [data-group="H"]');
      await expect(verify).toBeDisabled();
      await expect(page.locator('#recognitionKeypad [data-case="5"]')).toBeDisabled();
      await page.tap('#recognitionKeypad [data-case="1"]');
      await expect(verify).toBeEnabled();
      const before = await page.locator("#nextRecognitionScrambleBtn").boundingBox();
      await page.tap("#verifyRecognitionBtn");
      await expect(page.locator("#recognitionFeedback")).toBeVisible();
      const after = await page.locator("#nextRecognitionScrambleBtn").boundingBox();
      expect(after.y).toBe(before.y);
      await expect(nextCase).toHaveText("Next case");
      await expect(page.locator("#practiceScoreVal")).toHaveText(/^[01] \/ 1$/);
      await expect(page.locator('#recognitionKeypad [data-group="H"]')).toBeDisabled();
      await expect(page.locator(".recognition-status-bar")).toBeInViewport({ ratio: 1 });
      await nextCase.tap();
      await expect(verify).toBeDisabled();
      await expect(page.locator("#recognitionFeedback")).toBeHidden();
      await expect(page.locator('#recognitionKeypad [aria-pressed="true"]')).toHaveCount(0);
      await page.tap("#trainingOptions");
      await expect(page.locator(".practice-subnav")).toBeVisible();
      await page.tap("#trainingOptions");
      await page.tap('[data-train-submode="alg-drill"]');
      await expect(page.locator("#algPoolChips")).toBeHidden();
      await page.tap("#toggleDrillPool");
      await expect(page.locator("#algPoolChips")).toBeVisible();
    });
  });
}

test.describe("phone timer", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  test("mobile Settings shows the section picker and keeps filters and bulk actions optional", async ({ page }) => {
    await boot(page);
    await expect(page.locator("#settingsModal")).toHaveCount(0);
    await page.tap("#settingsBtn");
    await page.selectOption("#settingsCategory", "sessions");
    await expect(page.locator("#settingsMobileNew")).toBeVisible();
    await expect(page.locator("#settingsSessionsTargetFilter")).toBeHidden();
    await page.tap("#settingsMoreActions");
    await expect(page.locator("#settingsSessionsTargetFilter")).toBeVisible();
    await page.tap("#settingsMobileNew");
    await expect(page.locator("#settingsSessionEditor")).toBeVisible();
    await page.tap("#settingsModalCloseBtn");
    await page.tap("#settingsBtn");
    await expect(page.locator("#settingsModal")).toHaveCount(1);
    await page.selectOption("#settingsCategory", "devices");
    await expect(page.locator("#btConnectBtn")).toBeVisible();
  });

  test("the timer stays accessible and the scramble menu dismisses on selection", async ({ page }) => {
    await boot(page);
    const pad = page.locator("#solveTimerPad");
    await expect(pad).toBeInViewport({ ratio: 1 });
    await page.tap("#scrambleExtras summary");
    await page.tap("#solveCustomScrambleBtn");
    await expect(page.locator("#scrambleExtras")).toHaveJSProperty("open", false);
    await expect(page.locator("#solveCustomInput")).toBeVisible();
    await page.tap("#solveCustomCancelBtn");
    await page.selectOption("#solveLayout", "zen");
    await expect(page.locator("#quickTogglesDock")).toBeHidden();
    await expect.poll(async () => (await pad.boundingBox()).height).toBeGreaterThan(370);
    await page.selectOption("#solveLayout", "balanced");
    await expect(page.locator("#quickTogglesDock")).toBeVisible();
  });

  test("a touch hold saves a manual time", async ({ page, context }, info) => {
    await boot(page);
    await page.screenshot({ path: info.outputPath("mobile-solve.png") });
    await openQuickSettings(page);
    for (const id of ["solveSessionSelect", "solveNewScrambleBtn", "quickToggleInspectionBtn"]) {
      expect((await page.locator("#" + id).boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    await disableInspection(page);
    const pad = page.locator("#solveTimerPad");
    await pad.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await pad.boundingBox();
    const session = await context.newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
    await expect(page.locator("#solveOverlay.armed")).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator("#solveOverlay")).not.toHaveClass(/armed/);
    await page.touchscreen.tap(150, 350);
    await expect.poll(async () => (await storedSolves(page))[0]?.inputSource).toBe("Touch");
    expect((await storedSolves(page))[0].timingMode).toBe("timer");
    await expect(page.locator("#sessionMetrics strong").first()).toHaveText("1");
    await openQuickSettings(page);
    await page.tap("#quickToggleStatsBtn");
    const row = page.locator(".standard-solve-log-table .layer-log-row").first();
    await expect(row).toBeInViewport({ ratio: 1 });
    await expect(row.locator(".btn-del-solve")).toBeInViewport({ ratio: 1 });
    await row.locator(".layer-time-cell").tap();
    for (const id of ["solveModalDeleteBtn", "solveModalReattemptBtn", "solveModalSimBtn", "solveModalDismissBtn"]) {
      await expect(page.locator("#" + id)).toBeInViewport({ ratio: 1 });
    }
    await page.tap("#solveModalDismissBtn");
    await page.tap('.mode-btn[data-mode="solve"]');
    await expect(page.locator("#solveTime")).toBeInViewport({ ratio: 1 });
  });
});
