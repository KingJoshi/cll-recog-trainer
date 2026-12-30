import { test, expect } from "@playwright/test";
import { boot, disableInspection, openQuickSettings, start } from "./helpers.js";

// Opens the app on a puzzle, with every event and the Free Face Turns panel.
async function openOn(page, puzzle, settings = {}) {
  await page.addInitScript(value => {
    if (!localStorage.cllTrainerSettings) localStorage.cllTrainerSettings = JSON.stringify(value);
  }, {
    experimentalFeatures: { extraPuzzles: true },
    visibleEvents: ["222", "333", "333oh", "444", "555", "666", "777", "fto", "pyram", "skewb", "minx", "sq1", "clock"],
    showFreeFaceTurns: true,
    freeMovesOpen: true,
    ...settings
  });
  await boot(page);
  if (puzzle === "333") return;
  await page.selectOption("#puzzleSelect", puzzle);
  await page.reload();
  await expect(page.locator("#puzzleSelect")).toHaveValue(puzzle);
  await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
}

const PUZZLE_IDS = {
  222: "2x2x2", 333: "3x3x3", "333oh": "3x3x3", 444: "4x4x4", 555: "5x5x5", 666: "6x6x6", 777: "7x7x7",
  fto: "fto", pyram: "pyraminx", skewb: "skewb", minx: "megaminx"
};

// Reads the pixels that each shown puzzle draws. A pixel that is not opaque and not
// at an outline shows what is behind the puzzle. The body must be visible as black.
async function inspectBodies(page, scope, { latitude = null, midTurn = null } = {}) {
  return page.locator(`${scope} scramble-display`).evaluateAll(async (all, { latitude, midTurn }) => {
    const wait = ms => new Promise(done => setTimeout(done, ms));
    const results = [];
    for (const el of all.filter(e => e.getClientRects().length)) {
      el.scrollIntoView({ block: "center" });
      const player = el.player;
      const model = player.experimentalModel;
      let vantage;
      for (let i = 0; i < 100 && !vantage; i++) {
        [vantage] = await player.experimentalCurrentVantages();
        const shown = await Promise.race([vantage?.scene?.experimentalTwisty3DPuzzleWrapper(), wait(50)]);
        if (shown?.puzzleLoader.id !== (await model.puzzleLoader.get()).id) { vantage = null; await wait(50); }
        else await shown.twisty3DPuzzle();
      }
      if (latitude !== null) player.cameraLatitude = latitude;
      if (midTurn) {
        el.scramble = midTurn;
        player.timestamp = 400;
      }
      await wait(250);
      const { canvas } = await vantage.canvasInfo();
      const copy = document.createElement("canvas");
      const w = copy.width = canvas.width;
      const h = copy.height = canvas.height;
      const ctx = copy.getContext("2d", { willReadFrequently: true });
      await vantage.render();
      ctx.drawImage(canvas, 0, 0);
      const px = ctx.getImageData(0, 0, w, h).data;
      let inside = 0, seeThrough = 0, black = 0;
      for (let y = 2; y < h - 2; y++) {
        for (let x = 2; x < w - 2; x++) {
          let outline = false;
          for (let k = 0; k < 25 && !outline; k++) outline = px[((y + (k % 5) - 2) * w + x + Math.floor(k / 5) - 2) * 4 + 3] === 0;
          if (outline) continue;
          const i = (y * w + x) * 4;
          inside++;
          if (px[i + 3] < 250) seeThrough++;
          else if (px[i] < 12 && px[i + 1] < 12 && px[i + 2] < 12) black++;
        }
      }
      results.push({ puzzle: el.event, inside, seeThrough: seeThrough / inside, black: black / inside });
    }
    return results;
  }, { latitude, midTurn });
}

async function expectOpaque(page, scope, options) {
  await expect(page.locator(`${scope} scramble-display`).first()).toBeVisible();
  const bodies = await inspectBodies(page, scope, options);
  for (const body of bodies) {
    const label = JSON.stringify({ scope, ...options, ...body });
    expect(body.inside, label).toBeGreaterThan(1000);
    expect(body.seeThrough, label).toBeLessThan(0.01);
    expect(body.black, label).toBeGreaterThan(0.1);
  }
}

const STAGE = "#display-container";
const rotation = (page, scope) => page.locator(`${scope} scramble-display`).first().evaluate(async el => {
  const p = await el.player.experimentalCurrentThreeJSPuzzleObject();
  return p.quaternion.toArray().map(v => Math.round(v * 1000) / 1000 + 0);
});

test.describe("the puzzle body is solid black", () => {
  test("on the main stage after a change of puzzle, scramble and hidden faces", async ({ page }) => {
    // Start on another puzzle: a 3x3 that is first drawn after a change was see-through.
    await openOn(page, "222");
    await expectOpaque(page, STAGE);
    await page.selectOption("#puzzleSelect", "333");
    await expectOpaque(page, STAGE);
    await page.click("#solveNewScrambleBtn");
    await expectOpaque(page, STAGE);
    await page.click("#quickToggleReflectionBtn");
    await expectOpaque(page, STAGE, { latitude: -35 });
    await expectOpaque(page, STAGE, { midTurn: "R U" });
    await page.selectOption("#puzzleSelect", "333oh");
    await expectOpaque(page, STAGE);
  });

  test("for every 3D puzzle, also from below and during a turn", async ({ page }) => {
    await openOn(page, "fto", { showReflection: false });
    for (const puzzle of Object.keys(PUZZLE_IDS)) {
      await page.selectOption("#puzzleSelect", puzzle);
      await expect.poll(() => page.locator(`${STAGE} scramble-display`).evaluate(el => el.player.experimentalModel.puzzleID.get()))
        .toBe(PUZZLE_IDS[puzzle]);
      await expectOpaque(page, STAGE, { latitude: -30, midTurn: puzzle === "fto" ? "BL R" : "R U" });
      // View resets and colors go to the puzzle on screen, not to an earlier one.
      expect(await page.locator(`${STAGE} scramble-display`).evaluate(async el => {
        const [vantage] = await el.player.experimentalCurrentVantages();
        const shown = await (await vantage.scene.experimentalTwisty3DPuzzleWrapper()).twisty3DPuzzle();
        return shown === await el.player.experimentalCurrentThreeJSPuzzleObject();
      })).toBe(true);
    }
  });

  test("in Learn, Train and the notation guide", async ({ page }) => {
    await openOn(page, "222");
    await page.click('.mode-btn[data-mode="study"]');
    await page.selectOption("#puzzleSelect", "333");
    await page.click('#trackBar [data-track="pll"]');
    await page.click('[data-view="hybrid"]');
    await expectOpaque(page, "#studyDetail3dWrap");
    await page.click("#studySimulateThisBtn");
    await expectOpaque(page, "#quickSimModal");
    await page.keyboard.press("Escape");
    await page.click('[data-view="twosided"]');
    await expectOpaque(page, "#studyViewContainer");
    await page.click('#trackBar [data-track="tutorial"]');
    await page.locator('[data-tut-tab="walkthrough"]').first().click();
    await expectOpaque(page, "#studyViewContainer");
    await page.click('.mode-btn[data-mode="practice"]');
    await page.click('[data-train-submode="simulate"]');
    await expectOpaque(page, STAGE);
    await page.click("#onboardingBtn");
    await expectOpaque(page, "#notSandboxCubeHost");
  });
});

test.describe("rotations in the side panel", () => {
  const panel = "#rotatePanel";
  const opener = "#quickToggleRotateBtn";
  const chips = page => page.locator("#freeMovesList .free-move-chip").allTextContents();

  test("turn the puzzle of the main stage as free moves", async ({ page }) => {
    await openOn(page, "333");
    const cube = await page.locator(STAGE).boundingBox();
    await page.click(opener);
    await expect(page.locator(".rotate-key")).toHaveText(["x", "x'", "y", "y'", "z", "z'"]);
    expect((await page.locator(panel).boundingBox()).x).toBeGreaterThanOrEqual(cube.x + cube.width);
    await page.click(`${panel} [data-rotate="x"]`);
    await page.click(`${panel} [data-rotate="y'"]`);
    expect(await chips(page)).toEqual(["x", "y'"]);
    expect(await page.locator(`${STAGE} scramble-display`).evaluate(el => el.scramble.toString())).toMatch(/ x y'$/);
    await page.keyboard.press("Backspace");
    expect(await chips(page)).toEqual(["x"]);

    await page.locator(`${panel} [data-rotate="z"]`).focus();
    await page.keyboard.press("Enter");
    expect(await chips(page)).toEqual(["x", "z"]);
    await expect(page.locator(`${panel} [data-rotate="z"]`)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator(panel)).toBeHidden();
    await expect(page.locator(opener)).toBeFocused();
    await expect(page.locator(opener)).toHaveAttribute("aria-expanded", "false");
    await page.keyboard.press("Enter");
    await expect(page.locator(".rotate-key").first()).toBeFocused();
  });

  test("have the keys X, Y and Z, except while solving or typing", async ({ page }) => {
    await openOn(page, "333", { solveInspection: false });
    await disableInspection(page);
    await page.keyboard.press("x");
    await page.keyboard.press("Shift+X");
    await page.keyboard.press("y");
    await page.keyboard.press("z");
    expect(await chips(page)).toEqual(["x", "x'", "y", "z"]);
    const tip = move => page.locator(`#freeMovesKeypad [data-move="${move}"]`).getAttribute("data-tooltip");
    expect(await tip("x'")).toContain("Keyboard: Shift + X");
    expect(await tip("z")).toContain("Keyboard: Z");
    expect(await tip("z'")).not.toContain("Keyboard");
    await page.keyboard.press("Shift+Z");
    await expect(page.locator("body")).toHaveClass(/is-focus-mode/);
    await page.keyboard.press("Shift+Z");
    await expect(page.locator("body")).not.toHaveClass(/is-focus-mode/);
    expect(await chips(page)).toHaveLength(4);
    await start(page);
    // Any key stops the solve. The next scramble starts without free turns: X was not a rotation.
    await page.keyboard.press("x");
    await expect(page.locator("#solveOverlay")).toBeHidden();
    await expect.poll(() => chips(page)).toEqual([]);
  });

  test("turn only the view in Learn, until the view is reset", async ({ page }) => {
    await openOn(page, "333");
    await page.click('.mode-btn[data-mode="study"]');
    await page.click('#trackBar [data-track="pll"]');
    await expect(page.locator(opener)).toBeHidden();
    await page.click('[data-view="hybrid"]');
    const wrap = "#studyDetail3dWrap";
    const alg = () => page.locator(`${wrap} scramble-display`).evaluate(el => el.scramble.toString());
    await expect(page.locator(opener)).toBeVisible();
    const before = [await alg(), await page.locator("#studyMiniStepStatus").textContent()];
    await page.click(opener);
    await page.click(`${panel} [data-rotate="y"]`);
    await page.click(`${panel} [data-rotate="y"]`);
    // Two quick turns add up, on the way to y2.
    await expect.poll(async () => (await rotation(page, wrap)).map(Math.abs)).toEqual([0, 1, 0, 0]);
    expect([await alg(), await page.locator("#studyMiniStepStatus").textContent()]).toEqual(before);
    await page.click("#studyReset3dBtn");
    await expect.poll(() => rotation(page, wrap)).toEqual([0, 0, 0, 1]);
    await page.click('[data-view="grid"]');
    await expect(page.locator(opener)).toBeHidden();
    await expect(page.locator(panel)).toBeHidden();
  });

  test("and the free turns are those of the FTO, and absent without a 3D puzzle", async ({ page }) => {
    await openOn(page, "fto");
    const keys = row => page.locator(`#freeMovesKeypad [data-row="${row}"] button`);
    await expect(keys("cw")).toHaveText(["U", "L", "R", "F", "B", "BL", "BR", "D"]);
    await expect(keys("ccw")).toHaveText(["U'", "L'", "R'", "F'", "B'", "BL'", "BR'", "D'"]);
    await expect(keys("wide-cw")).toHaveText(["Uw", "Lw", "Rw", "Fw", "Bw", "BLw", "BRw", "Dw"]);
    await page.click(opener);
    await expect(page.locator(".rotate-key")).toHaveText(["Uo", "Uo'", "Ro", "Ro'", "Lo", "Lo'", "Fo", "Fo'", "T", "T'"]);
    await page.click('#freeMovesKeypad [data-move="BL"]');
    await page.click('#freeMovesKeypad [data-move="r\'"]');
    await page.click(`${panel} [data-rotate="Uv"]`);
    await page.click(`${panel} [data-rotate="T'"]`);
    // An FTO has no x rotation. It would stop the 3D view.
    await page.keyboard.press("x");
    expect(await chips(page)).toEqual(["BL", "Rw'", "Uo", "T'"]);
    expect(await page.locator(`${STAGE} scramble-display`).evaluate(async el => [
      el.scramble.toString().split(" ").slice(-4).join(" "),
      (await el.player.experimentalModel.puzzleAlg.get()).issues.errors.length
    ])).toEqual(["BL r' Uv T'", 0]);
    await expectOpaque(page, STAGE);
    await page.click("#freeMoveUndoBtn");
    expect(await chips(page)).toEqual(["BL", "Rw'", "Uo"]);

    await page.selectOption("#puzzleSelect", "sq1");
    await expect(page.locator(opener)).toBeHidden();
    await expect(page.locator(panel)).toBeHidden();
    await expect(page.locator("#freeMovesPanel")).toBeHidden();
    await page.selectOption("#puzzleSelect", "444");
    await expect(keys("wide-cw")).toHaveText(["Uw", "Dw", "Lw", "Rw", "Fw", "Bw"]);
    await page.click("#quickToggleCubeBtn");
    await expect(page.locator(opener)).toBeHidden();
  });

  test.describe("on a phone", () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

    test("stay below the puzzle, with keys for a finger", async ({ page }) => {
      await openOn(page, "minx");
      for (const puzzle of ["minx", "fto", "333"]) {
        await page.selectOption("#puzzleSelect", puzzle);
        await expect(page.locator("#solveScrambleText")).not.toHaveText(/Generating|^$/);
        await openQuickSettings(page);
        await page.tap(opener);
        await expect(page.locator("#quickTogglesList")).toBeHidden();
        const box = await page.locator(panel).boundingBox();
        const cube = await page.locator(STAGE).boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
        expect(box.y).toBeGreaterThanOrEqual(cube.y + cube.height);
        for (const key of await page.locator(`${panel} button`).all()) {
          const { width, height } = await key.boundingBox();
          expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
        }
        await page.locator(".rotate-key").first().tap();
        await expect(page.locator(panel)).toBeVisible();
        expect(await chips(page)).toHaveLength(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
        await page.tap("#rotatePanelCloseBtn");
        await expect(page.locator(panel)).toBeHidden();
      }
    });
  });
});

test("the names of the turns fit on their keys", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 });
  await openOn(page, "fto");
  for (const puzzle of ["fto", "minx"]) {
    await page.selectOption("#puzzleSelect", puzzle);
    await expect(page.locator('#freeMovesKeypad [data-move="BL\'"], #freeMovesKeypad [data-move="BR\'"]').first()).toBeVisible();
    const tooWide = await page.locator("#freeMovesKeypad .btn-face-turn").evaluateAll(keys => keys.filter(key => {
      const range = document.createRange();
      range.selectNodeContents(key);
      const name = range.getBoundingClientRect(), box = key.getBoundingClientRect();
      return name.left < box.left + 1 || name.right > box.right - 1;
    }).map(key => key.textContent));
    expect(tooWide, puzzle).toEqual([]);
  }
});
