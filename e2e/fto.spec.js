import { test, expect } from "@playwright/test";

async function openFto(page, query, settings = {}) {
  await page.addInitScript(value => {
    if (!localStorage.cllTrainerSettings) localStorage.cllTrainerSettings = JSON.stringify(value);
  }, { experimentalFeatures: { extraPuzzles: true }, visibleEvents: ["333", "fto"], ...settings });
  await page.goto(`/?puzzle=fto&${query}`);
  await expect(page.locator("#puzzleSelect")).toHaveValue("fto");
}

const camera = (page, scope) => page.locator(`${scope} scramble-display`).first().evaluate(async el => {
  const { latitude, longitude } = await el.player.experimentalModel.twistySceneModel.orbitCoordinates.get();
  return [Math.round(latitude), Math.round(longitude)];
});

test("the Cuboss guide shows each example in its hold and plays it", async ({ page }) => {
  await openFto(page, "mode=study&track=cuboss-guide");
  await expect(page.locator(".fto-hold")).toHaveCount(2);
  const card = page.locator(".tut-3d-card", { has: page.locator('[data-cube-hold="edge"]') }).first();
  await card.scrollIntoViewIfNeeded();
  const cube = '.tut-3d-wrap[data-cube-hold="edge"]';
  await expect(page.locator(`${cube} scramble-display`).first()).toBeVisible();
  await expect.poll(() => camera(page, cube).then(c => c[0])).toBe(24);
  await card.locator('button[title*="Play"], button[aria-label*="Play"]').first().click();
  await expect(card.locator(".tut-3d-status")).toHaveText(/^(\d+)\/\1$/, { timeout: 20000 });
});

test("every example on a big screen shows its 3D view, also after scrolling back", async ({ page }) => {
  await page.setViewportSize({ width: 1560, height: 1250 });
  await openFto(page, "mode=study&track=cuboss-guide");
  const wraps = page.locator(".tut-3d-wrap");
  const onScreen = () => wraps.evaluateAll(els => {
    const seen = els.filter(el => {
      const box = el.getBoundingClientRect();
      return box.bottom > 0 && box.top < innerHeight;
    });
    return { seen: seen.length, blank: seen.filter(el => !el.querySelector("scramble-display")).length };
  });
  const last = await wraps.count() - 1;
  let most = 0;
  for (const index of [0, 9, last, 9, 0]) {
    await wraps.nth(index).evaluate(el => el.scrollIntoView({ block: "center" }));
    await expect.poll(async () => (await onScreen()).blank).toBe(0);
    most = Math.max(most, (await onScreen()).seen);
  }
  expect(most).toBeGreaterThan(6);
});

test("names and notes on the FTO cards are never cut off", async ({ page }) => {
  await openFto(page, "mode=study&track=cuboss");
  for (const width of [1560, 1280, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const track of ["cuboss", "olp", "tcp"]) {
      await page.click(`[data-track="${track}"]`);
      await expect(page.locator(".study-card-visual .case-svg-fto").first()).toBeVisible();
      const cut = await page.locator(".study-card").evaluateAll(cards => cards.flatMap(card => {
        const box = card.getBoundingClientRect();
        return [...card.querySelectorAll(".study-card-id, .study-card-name, .study-card-group, .study-card-alg-note")]
          .filter(el => {
            const text = document.createRange();
            text.selectNodeContents(el);
            const size = text.getBoundingClientRect();
            const clips = getComputedStyle(el).overflowX !== "visible" && el.scrollWidth > el.clientWidth;
            return clips || size.right > box.right || size.bottom > box.bottom;
          })
          .map(el => el.textContent);
      }));
      expect(cut, `${track} at ${width}px`).toEqual([]);
    }
  }
});

test("the walkthrough solves a scramble that is typed in, and says what is wrong with a bad one", async ({ page }) => {
  await openFto(page, "mode=study&track=cuboss-guide");
  await page.click('[data-tut-tab="walkthrough"]');
  await page.fill("#ftoScrambleInput", "R U BL' L D' BR B' F");
  await page.click("#ftoSolveBtn");
  await expect(page.locator(".tut-plan-summary")).toContainText(/\d+ steps/);
  const turns = async () => Number((await page.locator(".tut-plan-summary").innerText()).match(/(\d+) turns/)[1]);
  const beginner = await turns();
  await page.click('[data-fto-style="faster"]');
  await expect(page.locator('[data-fto-style="faster"]')).toHaveAttribute("aria-checked", "true");
  await expect.poll(turns).toBeLessThan(beginner);
  await page.fill("#ftoScrambleInput", "R X2 U");
  await page.click("#ftoSolveBtn");
  await expect(page.locator(".tut-error-card")).toContainText("X2");
});

test("every FTO set has a grid with pictures", async ({ page }) => {
  await openFto(page, "mode=study&track=cuboss");
  for (const [track, count] of [["cuboss", 12], ["l2c", 93], ["olp", 10], ["tcp", 21], ["l3t", 179]]) {
    await page.click(`[data-track="${track}"]`);
    await expect(page.locator(".study-card-visual .case-svg-fto")).toHaveCount(count);
  }
});

test("your own FTO algorithm is checked and kept", async ({ page }) => {
  await openFto(page, "mode=study&track=cuboss");
  await page.click('[data-view="hybrid"]');
  await page.click('.study-hybrid-card[data-case-id="fto-cuboss-corner-flip"]');
  const input = page.locator('input[placeholder^="Add your own alg"]');
  await input.fill("R L");
  await page.getByRole("button", { name: "Verify & Add" }).click();
  await expect(page.locator(".study-detail-card")).toContainText("does not solve the case");
  await input.fill("U' U R' L R L'");
  await page.getByRole("button", { name: "Verify & Add" }).click();
  await expect(page.locator(".study-detail-card")).toContainText("(2)");
});

test("recognition asks for a case and accepts the right answer", async ({ page }) => {
  await openFto(page, "mode=practice&track=cuboss", { trainSubMode: "recog", selectedByTrack: { "fto:cuboss": ["fto-cuboss-swap"] } });
  await page.click('.fto-keypad [data-case="fto-cuboss-swap"]');
  await page.getByRole("button", { name: "Verify", exact: true }).click();
  await expect(page.locator("body")).toContainText("1 / 1");
});

test("an FTO rep is timed by hand", async ({ page }) => {
  await openFto(page, "mode=practice&track=tcp", { trainSubMode: "alg-drill" });
  await expect(page.locator(".alg-drill-case-svg .case-svg-fto")).toBeVisible();
  const button = page.locator("#algDrillManualBtn");
  await button.click();
  await page.waitForTimeout(300);
  await button.click();
  await expect(page.locator(".alg-drill-card")).toContainText(/Reps\s*1/);
});

test("the simulator shows the algorithm as it is written, in its hold", async ({ page }) => {
  await openFto(page, "mode=practice&track=cuboss", { trainSubMode: "simulate" });
  await page.selectOption("#simCaseSelect", "fto:cuboss:fto-cuboss-edges-ccw");
  await expect(page.locator("#simStepCounter")).toContainText("Case ready");
  await expect(page.locator("#simSolutionTag")).toContainText("(R U' R' U') (R U' R' U')");
  await expect(page.locator(".sim-move-chip.is-solution")).toHaveText(["R", "U'", "R'", "U'", "R", "U'", "R'", "U'"].map(m => new RegExp(`${m}$`)));
  await expect.poll(() => camera(page, "#display-container")).toEqual([24, 60]);
  await page.click("#simBtnEnd");
  await expect(page.locator("#simStepCounter")).toContainText("Solved!");
  await page.selectOption("#simCaseSelect", "fto:cuboss:fto-cuboss-corner-flip");
  await expect.poll(() => camera(page, "#display-container")).toEqual([35, 0]);
  await page.fill("#simScrambleInput", "R Uw BLs'");
  await page.click("#simLoadBtn");
  await expect(page.locator(".sim-move-chip")).toHaveCount(3);
});

test("a timed drill gives FTO scrambles for the chosen set", async ({ page }) => {
  await openFto(page, "mode=practice&track=l3t", { trainSubMode: "timed-drill" });
  await expect(page.locator('[data-solve-target="l3t"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#solveScrambleText")).toContainText(/[URFLBD]/);
  await expect(page.locator("#solveScrambleText")).not.toContainText(/[xyz]/);
});
