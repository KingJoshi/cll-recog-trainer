import { test, expect } from "@playwright/test";

function trackRuntimeErrors(page) {
  const origin = new URL(test.info().project.use.baseURL).origin;
  const errors = [];
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err?.stack || err?.message || String(err)}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      // Ignore third-party external network console errors when running offline
      if (/https:\/\/(accounts\.google\.com|www\.googleapis\.com)/i.test(text)) return;
      errors.push(`console.error: ${text}`);
    }
  });
  page.on("requestfailed", (req) => {
    const url = req.url();
    if (new URL(url).origin === origin) {
      errors.push(`requestfailed: ${url} (${req.failure()?.errorText || "failed"})`);
    }
  });
  return errors;
}

test.describe("Cubing.cc production E2E verification", () => {
  test("boots cleanly in Solve mode with 3D cube and scramble generator", async ({ page }) => {
    const errors = trackRuntimeErrors(page);

    await page.goto("/");

    const solveSurface = page.locator("#solveSurface");
    const displayContainer = page.locator("#display-container");
    const scrambleText = page.locator("#solveScrambleText");

    await expect(solveSurface).toBeVisible();
    await expect(page.locator("#solveSessionTimingBadge")).toBeVisible();
    await expect(displayContainer).toBeVisible();
    await expect(displayContainer.locator("scramble-display")).toHaveCount(1);
    await expect(scrambleText).toBeVisible();
    await expect(scrambleText).not.toBeEmpty();
    await expect(scrambleText).not.toHaveText(/Generating scramble/i);

    const firstScramble = (await scrambleText.innerText()).trim();
    await page.click("#solveNewScrambleBtn");
    await expect(scrambleText).not.toHaveText(/Generating scramble/i);
    await expect(scrambleText).not.toBeEmpty();
    // Ensure a scramble remains rendered after clicking New Scramble
    const nextScramble = (await scrambleText.innerText()).trim();
    expect(nextScramble.length).toBeGreaterThan(0);
    expect(typeof firstScramble).toBe("string");

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual([]);
  });

  test("records a Spacebar timed solve and persists it across reload", async ({ page }) => {
    const errors = trackRuntimeErrors(page);

    await page.goto("/");
    await expect(page.locator("#solveSurface")).toBeVisible();

    // Show Stats & History panel so logged solves are observable in DOM
    const statsPanel = page.locator("#statsPanel");
    if (await statsPanel.isHidden()) {
      await page.click("#quickToggleStatsBtn");
      await expect(statsPanel).toBeVisible();
    }

    // Turn off 15s inspection via quick toggle so Space arms directly
    const inspBtn = page.locator("#quickToggleInspectionBtn");
    if ((await inspBtn.getAttribute("aria-pressed")) === "true") {
      await inspBtn.click();
      await expect(inspBtn).toHaveAttribute("aria-pressed", "false");
    }

    // Arm and start timer with Spacebar, wait briefly, then stop with Spacebar
    await page.keyboard.press("Space");
    await expect(page.locator("#solveOverlay")).toBeVisible();
    await page.waitForTimeout(180);
    await page.keyboard.press("Space");

    // Verify at least 1 solve appears in the Stats & History table
    const statsTable = page.locator("#stats-table-container");
    await expect(statsTable).toBeVisible();
    await expect(statsTable).toContainText(/\b1\b/);

    // Reload and confirm persisted session/solve hydrates cleanly without runtime errors
    await page.reload();
    await expect(page.locator("#solveSurface")).toBeVisible();
    await expect(page.locator("#stats-table-container")).toBeVisible();
    await expect(page.locator("#stats-table-container")).not.toBeEmpty();

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual([]);
  });

  test("switches cleanly between Learn, Train submodes, puzzles, and back to Solve", async ({ page }) => {
    const errors = trackRuntimeErrors(page);

    await page.goto("/");
    await expect(page.locator("#solveSurface")).toBeVisible();

    // Learn mode (3x3 -> 2x2)
    await page.click('.mode-btn[data-mode="study"]');
    await expect(page.locator("#studyViewContainer")).toBeVisible();
    await expect(page.locator("#studyViewContainer")).not.toBeEmpty();

    await page.selectOption("#puzzleSelect", "222");
    await expect(page.locator("#puzzleSelect")).toHaveValue("222");
    await expect(page.locator("#studyViewContainer")).not.toBeEmpty();

    await page.selectOption("#puzzleSelect", "333");
    await expect(page.locator("#puzzleSelect")).toHaveValue("333");

    // Train mode: Recognition -> Alg Drill -> Timed Drills -> Simulate
    await page.click('.mode-btn[data-mode="practice"]');
    await expect(page.locator("#practiceViewContainer")).toBeVisible();
    await expect(page.locator("#display-container")).toBeVisible();

    await page.click('#trainSubmodeBar [data-train-submode="alg-drill"]');
    await expect(page.locator("#algDrillContainer")).toBeVisible();
    await expect(page.locator("#algDrillContainer")).not.toBeEmpty();

    await page.click('#trainSubmodeBar [data-train-submode="timed-drill"]');
    await expect(page.locator("#solveSurface")).toBeVisible();

    await page.click('#trainSubmodeBar [data-train-submode="simulate"]');
    await expect(page.locator("#simulatePanel")).toBeVisible();
    await expect(page.locator("#simulatePanel")).not.toBeEmpty();

    // Return to Solve
    await page.click('.mode-btn[data-mode="solve"]');
    await expect(page.locator("#solveSurface")).toBeVisible();
    await expect(page.locator("#solveScrambleText")).toBeVisible();
    await expect(page.locator("#display-container scramble-display")).toHaveCount(1);

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual([]);
  });

  test("opens lazy-loaded Settings tabs and About modal without errors", async ({ page }) => {
    const errors = trackRuntimeErrors(page);

    await page.goto("/");
    await expect(page.locator("#solveSurface")).toBeVisible();

    await page.click("#settingsBtn");
    const settingsModal = page.locator("#settingsModal");
    await expect(settingsModal).toBeVisible();

    await page.click('#settingsModal [data-settings-tab="colors"]');
    await expect(page.locator('#settingsModal [data-settings-panel="colors"]')).toBeVisible();

    await page.click('#settingsModal [data-settings-tab="sessions"]');
    const sessionsPanel = page.locator('#settingsModal [data-settings-panel="sessions"]');
    await expect(sessionsPanel).toBeVisible();
    const targetFilter = page.locator("#settingsSessionsTargetFilter");
    await expect(targetFilter).toBeVisible();
    await expect(targetFilter).toHaveValue("all");
    await targetFilter.selectOption("full");
    await expect(targetFilter).toHaveValue("full");
    await targetFilter.selectOption("all");
    const timingFilter = page.locator("#settingsSessionsTimingFilter");
    await expect(timingFilter).toBeVisible();
    await expect(timingFilter).toHaveValue("all");
    await timingFilter.selectOption("timer");
    await expect(timingFilter).toHaveValue("timer");
    await timingFilter.selectOption("cube");
    await expect(timingFilter).toHaveValue("cube");
    await timingFilter.selectOption("all");
    await expect(page.locator("#settingsSessionsRestructureBtn")).toBeVisible();

    // Verify zero horizontal overflow and distinct action tiers inside Sessions panel
    const sessionsOverflow = await page.evaluate(() => {
      const content = document.querySelector("#settingsModal .settings-content");
      const section = document.querySelector('#settingsModal [data-settings-panel="sessions"] .settings-section');
      if (!content || !section) return null;
      const sectionBox = section.getBoundingClientRect();
      const ids = [
        "settingsNewSessionBtn",
        "settingsSessionsMergeBtn",
        "settingsSessionsRestructureBtn",
        "settingsSessionsTimingFilter",
        "settingsSessionsShowAllBtn",
        "settingsSessionsHideEmptyBtn",
        "settingsSessionsDeleteEmptyBtn"
      ];
      const clipped = [];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) {
          clipped.push({ id, missing: true });
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.right > sectionBox.right + 1 || rect.left < sectionBox.left - 1) {
          clipped.push({ id, left: rect.left, right: rect.right, sectionLeft: sectionBox.left, sectionRight: sectionBox.right });
        }
      }
      const newStyle = getComputedStyle(document.getElementById("settingsNewSessionBtn"));
      const showAllStyle = getComputedStyle(document.getElementById("settingsSessionsShowAllBtn"));
      const delStyle = getComputedStyle(document.getElementById("settingsSessionsDeleteEmptyBtn"));
      return {
        contentOverflow: content.scrollWidth - content.clientWidth,
        sectionOverflow: section.scrollWidth - section.clientWidth,
        clipped,
        newBg: newStyle.backgroundColor,
        showAllBg: showAllStyle.backgroundColor,
        showAllColor: showAllStyle.color,
        delColor: delStyle.color
      };
    });
    expect(sessionsOverflow).not.toBeNull();
    expect(sessionsOverflow.contentOverflow).toBeLessThanOrEqual(1);
    expect(sessionsOverflow.sectionOverflow).toBeLessThanOrEqual(1);
    expect(sessionsOverflow.clipped).toEqual([]);
    expect(sessionsOverflow.newBg).not.toBe("rgba(0, 0, 0, 0)");
    expect(sessionsOverflow.newBg).not.toBe(sessionsOverflow.showAllBg);
    expect(sessionsOverflow.delColor).not.toBe(sessionsOverflow.showAllColor);

    await page.click('#settingsModal [data-settings-tab="sync"]');
    await expect(page.locator('#settingsModal [data-settings-panel="sync"]')).toBeVisible();

    await page.click("#settingsDoneBtn");
    await expect(settingsModal).toBeHidden();

    // Also test About modal lazy interaction + Escape close
    await page.click("#aboutModalBtn");
    const aboutModal = page.locator("#aboutModal");
    await expect(aboutModal).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(aboutModal).toBeHidden();

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual([]);
  });

  test("prevents background page scrolling while wheel scrolling over an open modal", async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await page.setViewportSize({ width: 1280, height: 600 });
    await page.goto("/");
    await expect(page.locator("#solveSurface")).toBeVisible();

    // Expand Stats panel so background document clearly exceeds 600px viewport height
    const statsPanel = page.locator("#statsPanel");
    if (await statsPanel.isHidden()) {
      await page.click("#quickToggleStatsBtn");
      await expect(statsPanel).toBeVisible();
    }

    // Opening History navigates to the log. Return to Solve for the top-of-page test.
    await page.click('.mode-btn[data-mode="solve"]');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);

    // Case 1: Settings modal opened at top of page — wheeling over dialog or backdrop must not scroll background
    await page.click("#settingsBtn");
    const settingsModal = page.locator("#settingsModal");
    await expect(settingsModal).toBeVisible();

    const settingsLockState = await page.evaluate(() => ({
      scrollY: window.scrollY,
      htmlOverflow: document.documentElement.style.overflow,
      bodyOverflow: document.body.style.overflow,
      htmlModalOpen: document.documentElement.classList.contains("modal-open"),
      bodyModalOpen: document.body.classList.contains("modal-open")
    }));
    expect(settingsLockState.htmlOverflow).toBe("hidden");
    expect(settingsLockState.bodyOverflow).toBe("hidden");
    expect(settingsLockState.htmlModalOpen).toBe(true);
    expect(settingsLockState.bodyModalOpen).toBe(true);
    expect(settingsLockState.scrollY).toBe(0);

    const cardBox = await page.locator("#settingsModal .settings-modal-card").boundingBox();
    expect(cardBox).not.toBeNull();
    await page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
    await page.mouse.wheel(0, 900);
    await page.mouse.wheel(0, -900);
    await page.mouse.move(10, 10);
    await page.mouse.wheel(0, 900);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    await page.click("#settingsDoneBtn");
    await expect(settingsModal).toBeHidden();

    // Case 2: Footer About modal opened while scrolled down — preserves scrollY and blocks wheeling up/down
    const before = await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      return {
        scrollY: window.scrollY,
        maxScroll: document.documentElement.scrollHeight - window.innerHeight
      };
    });
    expect(before.maxScroll).toBeGreaterThan(50);
    expect(before.scrollY).toBeGreaterThan(0);

    await page.click("#aboutModalBtn");
    const aboutModal = page.locator("#aboutModal");
    await expect(aboutModal).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(before.scrollY);

    const aboutBox = await page.locator("#aboutModal .about-modal-card").boundingBox();
    expect(aboutBox).not.toBeNull();
    await page.mouse.move(aboutBox.x + aboutBox.width / 2, aboutBox.y + aboutBox.height / 2);
    await page.mouse.wheel(0, -900);
    await page.mouse.wheel(0, 900);
    await page.mouse.move(10, 10);
    await page.mouse.wheel(0, -900);
    expect(await page.evaluate(() => window.scrollY)).toBe(before.scrollY);

    await page.keyboard.press("Escape");
    await expect(aboutModal).toBeHidden();

    const unlocked = await page.evaluate(() => {
      const htmlOverflow = document.documentElement.style.overflow;
      const bodyOverflow = document.body.style.overflow;
      const htmlModalOpen = document.documentElement.classList.contains("modal-open");
      const bodyModalOpen = document.body.classList.contains("modal-open");
      window.scrollTo(0, 0);
      return {
        htmlOverflow,
        bodyOverflow,
        htmlModalOpen,
        bodyModalOpen,
        scrollYAfterUnlock: window.scrollY
      };
    });
    expect(unlocked.htmlOverflow).toBe("");
    expect(unlocked.bodyOverflow).toBe("");
    expect(unlocked.htmlModalOpen).toBe(false);
    expect(unlocked.bodyModalOpen).toBe(false);
    expect(unlocked.scrollYAfterUnlock).toBe(0);

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual([]);
  });

  test("selecting a 1st Layer session from Solve mode switches to Timed Drills and saves solves to that session", async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto("/");
    await expect(page.locator("#solveSurface")).toBeVisible();

    // Switch to 2x2 so 1st Layer Practice target is available
    await page.selectOption("#puzzleSelect", "222");
    await expect(page.locator("#puzzleSelect")).toHaveValue("222");

    const fullSessionId = await page.locator("#solveSessionSelect").inputValue();
    expect(fullSessionId.length).toBeGreaterThan(0);

    // Open Settings -> Sessions and create a dedicated "1st Layer Practice" session
    await page.click("#settingsBtn");
    await page.click('#settingsModal [data-settings-tab="sessions"]');
    await expect(page.locator('#settingsModal [data-settings-panel="sessions"]')).toBeVisible();
    await page.click("#settingsNewSessionBtn");
    await page.fill("#settingsSessionNameInput", "1st Layer Practice");
    await page.selectOption("#settingsSessionTargetSelect", "layer");
    await page.click("#settingsSessionSaveBtn");
    await page.click("#settingsDoneBtn");
    await expect(page.locator("#settingsModal")).toBeHidden();

    // Must switch to Train -> Timed Drills -> 1st Layer automatically
    await expect(page.locator('#trainSubmodeBar [data-train-submode="timed-drill"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('#trackBar [data-solve-target="layer"]')).toHaveAttribute("aria-pressed", "true");
    const layerSessionId = await page.locator("#solveSessionSelect").inputValue();
    expect(layerSessionId).not.toBe(fullSessionId);

    // Switch back to Full Solve session via dropdown -> enters Solve mode
    await page.selectOption("#solveSessionSelect", fullSessionId);
    await expect(page.locator('.mode-btn[data-mode="solve"]')).toHaveAttribute("aria-pressed", "true");

    // Re-select 1st Layer Practice from Solve mode -> must enter Timed Drills -> 1st Layer (NOT stay in Full Solve)
    await page.selectOption("#solveSessionSelect", layerSessionId);
    await expect(page.locator('#trainSubmodeBar [data-train-submode="timed-drill"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('#trackBar [data-solve-target="layer"]')).toHaveAttribute("aria-pressed", "true");

    // Record a Spacebar solve without inspection
    const inspBtn = page.locator("#quickToggleInspectionBtn");
    if ((await inspBtn.getAttribute("aria-pressed")) === "true") {
      await inspBtn.click();
      await expect(inspBtn).toHaveAttribute("aria-pressed", "false");
    }
    await page.keyboard.press("Space");
    await expect(page.locator("#solveOverlay")).toBeVisible();
    await page.waitForTimeout(160);
    await page.keyboard.press("Space");

    // Solve MUST land in "1st Layer Practice" and remain in 1st Layer mode
    await expect(page.locator("#solveSessionSelect")).toHaveValue(layerSessionId);
    await expect(page.locator(`#solveSessionSelect option[value="${layerSessionId}"]`)).toHaveText(/1st Layer Practice \(1\)/);
    await expect(page.locator('#trackBar [data-solve-target="layer"]')).toHaveAttribute("aria-pressed", "true");

    // Reload and verify state stays in Timed Drills -> 1st Layer with "1st Layer Practice (1)"
    await page.reload();
    await expect(page.locator('#trainSubmodeBar [data-train-submode="timed-drill"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('#trackBar [data-solve-target="layer"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#solveSessionSelect")).toHaveValue(layerSessionId);
    await expect(page.locator(`#solveSessionSelect option[value="${layerSessionId}"]`)).toHaveText(/1st Layer Practice \(1\)/);

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual([]);
  });

  test("2x2 Solve Detail Options shows an interactive 3D rotatable cube and previews layer options", async ({ page }) => {
    const errors = trackRuntimeErrors(page);
    await page.goto("/");
    await expect(page.locator("#solveSurface")).toBeVisible();

    // Switch to 2x2 and record a Spacebar solve so the session log has a 2x2 solve with scramble
    await page.selectOption("#puzzleSelect", "222");
    await expect(page.locator("#puzzleSelect")).toHaveValue("222");
    // A random scramble may have no solution within the five-move preview limit.
    // This one supports both optimal and no-F bar solutions on white.
    await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
    const scramble = "R U R' F'";
    await page.click("#scrambleExtras summary");
    await page.click("#solveCustomScrambleBtn");
    await page.fill("#solveCustomInput", scramble);
    await page.click("#solveCustomApplyBtn");
    await expect(page.locator("#solveScrambleText")).toHaveText(scramble);

    const inspBtn = page.locator("#quickToggleInspectionBtn");
    if ((await inspBtn.getAttribute("aria-pressed")) === "true") {
      await inspBtn.click();
      await expect(inspBtn).toHaveAttribute("aria-pressed", "false");
    }

    await page.keyboard.press("Space");
    await expect(page.locator("#solveOverlay")).toBeVisible();
    await page.waitForTimeout(160);
    await page.keyboard.press("Space");

    const statsPanel = page.locator("#statsPanel");
    if (await statsPanel.isHidden()) {
      await page.click("#quickToggleStatsBtn");
      await expect(statsPanel).toBeVisible();
    }

    const row = page.locator('#stats-table-container .layer-log-row[data-index]').first();
    await expect(row).toBeVisible();
    await row.click();

    const solveModal = page.locator("#solveDetailModal");
    await expect(solveModal).toBeVisible();
    await expect(page.locator("#solveModalBetterLayerField")).toBeVisible();

    const cubeWrap = page.locator("#solveModalBetter3dWrap");
    const scrambleDisplay = cubeWrap.locator("scramble-display");
    await expect(scrambleDisplay).toHaveCount(1);
    await expect.poll(async () => {
      return scrambleDisplay.evaluate((el) => ({
        viz: el.visualization,
        width: el.getBoundingClientRect().width,
        height: el.getBoundingClientRect().height
      }));
    }).toMatchObject({ viz: "3D" });
    const cubeBox = await scrambleDisplay.boundingBox();
    expect(cubeBox).not.toBeNull();
    expect(cubeBox.width).toBeGreaterThan(100);
    expect(cubeBox.height).toBeGreaterThan(100);

    // Wait for optimal 1st layer options to populate, then preview the first option in 3D
    const firstOptionRow = page.locator("#solveModalBetterLayerList .solve-better-layer-row").first();
    await expect(firstOptionRow).toBeVisible();
    await firstOptionRow.click();

    await expect(firstOptionRow).toHaveClass(/is-previewing/);
    await expect(page.locator("#solveModalBetterPlayBtn")).toBeVisible();
    await expect(page.locator("#solveModalBetterScrambleBtn")).toBeVisible();

    // Switch to Bar + Triggers style and confirm chunked Bar + Trigger solution previews on the 3D cube
    await page.click("#solveModalBetterStyleBarBtn");
    await expect(page.locator("#solveModalBetterStyleBarBtn")).toHaveAttribute("aria-checked", "true");
    const firstBarRow = page.locator("#solveModalBetterLayerList .solve-better-layer-row").first();
    await expect(firstBarRow).toBeVisible();
    await expect(firstBarRow.locator(".layer-sol-chunks")).toBeVisible();
    await expect(firstBarRow.locator(".layer-chunk-bar")).toBeVisible();
    await firstBarRow.click();
    await expect(firstBarRow).toHaveClass(/is-previewing/);

    // Switch F-Move preference to "No F" in Bar + Triggers mode and confirm zero F moves
    await page.click("#solveModalBetterFMoveNoBtn");
    await expect(page.locator("#solveModalBetterFMoveNoBtn")).toHaveAttribute("aria-checked", "true");
    const firstNoFRow = page.locator("#solveModalBetterLayerList .solve-better-layer-row").first();
    await expect(firstNoFRow).toBeVisible();
    const rawNoFText = (await firstNoFRow.locator(".layer-sol-raw-moves code").textContent()) || "";
    expect(/\bF/.test(rawNoFText)).toBe(false);
    await firstNoFRow.click();
    await expect(firstNoFRow).toHaveClass(/is-previewing/);

    await page.click("#solveModalBetterResetCamBtn");

    // Reset back to Sledge/Hedge + Optimal so sticky setting doesn't surprise other tests/users
    await page.click("#solveModalBetterFMoveSledgeBtn");
    await expect(page.locator("#solveModalBetterFMoveSledgeBtn")).toHaveAttribute("aria-checked", "true");
    await page.click("#solveModalBetterStyleOptBtn");
    await expect(page.locator("#solveModalBetterStyleOptBtn")).toHaveAttribute("aria-checked", "true");

    await page.click("#solveModalDismissBtn");
    await expect(solveModal).toBeHidden();
    await expect(cubeWrap.locator("scramble-display")).toHaveCount(0);

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual([]);
  });
});
