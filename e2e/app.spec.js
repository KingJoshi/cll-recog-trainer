import { test, expect } from "@playwright/test";

function trackRuntimeErrors(page) {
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
    if (url.startsWith("http://127.0.0.1:4173") || url.startsWith("http://localhost:4173")) {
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

    await page.click('.puzzle-btn[data-puzzle="222"]');
    await expect(page.locator('.puzzle-btn[data-puzzle="222"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#studyViewContainer")).not.toBeEmpty();

    await page.click('.puzzle-btn[data-puzzle="333"]');
    await expect(page.locator('.puzzle-btn[data-puzzle="333"]')).toHaveAttribute("aria-pressed", "true");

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
});
