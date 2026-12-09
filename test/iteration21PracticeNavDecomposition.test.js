import test from "node:test";
import assert from "node:assert/strict";

import { getTrack } from "../src/data/algRegistry.js";
import { PracticeView } from "../src/practiceView.js";
import {
  getCllKeypadMeta,
  renderKeypadForTrack,
  renderInspectionDrill,
  renderTimedInspectionDrill,
  renderSprintSetup,
  renderSprintSummary
} from "../src/features/practice/practiceViewRenderers.js";
import {
  TIMER_DRILL_PRESETS as orchPresets,
  resolveTimerDrillPreset as orchResolvePreset,
  createNavScrambleOrchestrator
} from "../src/ui/navScrambleOrchestrator.js";
import {
  TIMER_DRILL_PRESETS,
  resolveTimerDrillPreset,
  createNavController
} from "../src/ui/navController.js";

test("practiceViewRenderers renders keypads across tracks and delegates through PracticeView", () => {
  const tracks = [
    ["222", "cll", "Which case is it?"],
    ["333", "pll", "Which PLL is it?"],
    ["333", "oll", "Which OLL case is it?"],
    ["333", "f2l", "Which F2L case is it?"],
    ["222", "ortega", "Select the Ortega case:"],
    ["444", "parity", "Which 4x4 Parity is it?"]
  ];

  for (const [puzzleId, trackId, expectedHeading] of tracks) {
    const track = getTrack(puzzleId, trackId);
    assert.ok(track, `Expected track ${puzzleId}:${trackId}`);
    const html = renderKeypadForTrack(track, { currentPuzzle: puzzleId, guessGroup: null, guessCase: null });
    assert.ok(html.includes(expectedHeading), `Missing heading for ${puzzleId}:${trackId}`);
  }

  const cllTrack = getTrack("222", "cll");
  const meta = getCllKeypadMeta(cllTrack);
  assert.deepEqual(meta.groups, ["H", "P", "U", "T", "L", "S", "A"]);
  assert.ok(meta.numbers.length >= 6);

  const pv = new PracticeView({ container: null });
  pv.currentPuzzle = "333";
  pv.currentTrackId = "cross";
  pv.inspectionScramble = "R U R' U'";
  pv.inspectionSeconds = 12;

  assert.equal(pv.renderInspectionDrill(), renderInspectionDrill(pv));
  assert.equal(pv.renderTimedInspectionDrill(), renderTimedInspectionDrill(pv));
  assert.equal(pv.renderSprintSetup(), renderSprintSetup(pv.sprintMinutes));

  pv.sprintSummary = {
    attempts: 10,
    correct: 8,
    wrong: 2,
    elapsedMs: 30000,
    durationMs: 60000,
    perGroup: { H: { correct: 4, attempts: 5 } }
  };
  const summaryHtml = pv.renderSprintSummary();
  assert.equal(summaryHtml, renderSprintSummary(pv.sprintSummary, ms => pv.formatTime(ms)));
  assert.ok(summaryHtml.includes("80%"));
});

test("navController re-exports presets identically and navScrambleOrchestrator handles timer-drill & stale tokens", () => {
  assert.strictEqual(TIMER_DRILL_PRESETS, orchPresets);
  assert.strictEqual(resolveTimerDrillPreset, orchResolvePreset);
  assert.equal(resolveTimerDrillPreset("lefty-inv").id, "lefty");
  assert.equal(resolveTimerDrillPreset("unknown").id, "righty");

  const fakeState = {
    currentPuzzle: "333",
    currentTrackId: "pll",
    mode: "practice",
    trainSubMode: "timed-drill",
    solveTarget: "timer-drill",
    timerDrillPreset: "sledge",
    selectedCases: new Set(["T"]),
    stats: {},
    caseTags: {},
    caseAppearances: {},
    trainingBottomFaces: ["white"],
    alwaysWhiteBottom: true,
    allowAUF: true
  };

  let appliedDisplay = null;
  let updatedSolveText = null;
  let orientLabel = null;
  let statsUpdated = false;

  const orch = createNavScrambleOrchestrator({
    appStore: {
      state: fakeState,
      getSolves: () => [],
      loadTrackSelection: () => {},
      saveCaseAppearances: () => {}
    },
    cubeStage: {
      applyScrambleToDisplay: (s) => { appliedDisplay = s; },
      resetCubeOrientation: () => {}
    },
    casePickerCtrl: {},
    solveScrambleSubtext: { hidden: true, textContent: "" },
    getSolvePanelView: () => ({
      updateSolveScrambleDisplay: (s) => { updatedSolveText = s; },
      renderTimerDrillBanner: () => {}
    }),
    getSolverWidgets: () => ({}),
    getStatsCtrl: () => ({ updateStatsTable: () => { statsUpdated = true; } }),
    updateSolveOrientationLabel: (lbl) => { orientLabel = lbl; }
  });

  const tok1 = orch.invalidateScrambleGeneration();
  const tok2 = orch.invalidateScrambleGeneration();
  assert.equal(tok2, tok1 + 1);

  orch.regenerateScramble();
  assert.equal(appliedDisplay, TIMER_DRILL_PRESETS.sledge.scramble);
  assert.equal(updatedSolveText, TIMER_DRILL_PRESETS.sledge.scramble);
  assert.equal(fakeState.currentCaseScramble, TIMER_DRILL_PRESETS.sledge.solution);
  assert.equal(orientLabel, "(4-move scramble → reverse to solve)");
  assert.equal(statsUpdated, true);

  const navCtrl = createNavController({
    appStore: { state: fakeState, getSolves: () => [], loadTrackSelection: () => {}, saveCaseAppearances: () => {}, setSelection: () => {} },
    cubeStage: { applyScrambleToDisplay: () => {}, resetCubeOrientation: () => {} }
  });
  assert.equal(typeof navCtrl.regenerateScramble, "function");
  assert.equal(typeof navCtrl.generatePracticeScramble, "function");
  assert.equal(typeof navCtrl.startAlgDrill, "function");
});
