import test from "node:test";
import assert from "node:assert/strict";

import {
  computeTwoByTwoAverages as statsComputeAvg,
  computeCllCaseStats as statsComputeCll,
  computeFirstLayerStats as statsComputeLayer
} from "../src/twoByTwoStats.js";
import {
  computeTwoByTwoAverages,
  computeCllCaseStats,
  computeFirstLayerStats
} from "../src/twoByTwoAnalyzer.js";
import {
  COLOR_CONFIG,
  COLOR_PRESETS,
  createSettingsColorTab
} from "../src/features/modals/settingsColorTab.js";
import {
  renderSessionsManagerListHtml as sessionsRenderList,
  createSettingsSessionsTab
} from "../src/features/modals/settingsSessionsTab.js";
import {
  renderSessionsManagerListHtml,
  createSettingsModalController
} from "../src/features/modals/settingsModal.js";

test("twoByTwoAnalyzer re-exports exact compute functions from twoByTwoStats", () => {
  assert.equal(computeTwoByTwoAverages, statsComputeAvg);
  assert.equal(computeCllCaseStats, statsComputeCll);
  assert.equal(computeFirstLayerStats, statsComputeLayer);

  const avg = statsComputeAvg([
    { ms: 3000, cubeMs: 2600, puzzle: "222" },
    { ms: 3400, cubeMs: 3000, puzzle: "222" },
    { ms: 5000, cubeMs: 4600, puzzle: "222" }
  ]);
  assert.equal(avg.count, 3);
  assert.equal(avg.median.totalMs, 3400);

  const flEmpty = statsComputeLayer([]);
  assert.equal(flEmpty.totalSolves, 0);
  assert.deepEqual(flEmpty.byColor, []);
});

test("settingsModal re-exports renderSessionsManagerListHtml and delegates cleanly in SSR/non-DOM mode", () => {
  assert.equal(renderSessionsManagerListHtml, sessionsRenderList);
  assert.equal(COLOR_CONFIG.length, 7);
  assert.ok(COLOR_PRESETS.bright && COLOR_PRESETS.fluro && COLOR_PRESETS.matte);

  const html = renderSessionsManagerListHtml({
    sessions: [
      { id: "s1", name: "Main 2x2", puzzle: "222", target: "full", solves: [{ ms: 2100, at: 100 }] },
      { id: "s2", name: "CLL Practice", puzzle: "222", target: "cll", solves: [], hiddenFromDropdown: true }
    ],
    activeSessionId: "s1",
    puzzleFilter: "222"
  });
  assert.ok(html.includes("Main 2x2"));
  assert.ok(html.includes("CLL Practice"));
  assert.ok(html.includes("Active"));
  assert.ok(html.includes("Hidden"));

  const colorTab = createSettingsColorTab({
    appStore: { state: { darkMode: true } },
    isModalOpen: () => false,
    setPickingColor: () => {},
    scheduleSaveSettings: () => {},
    flushSaveSettings: () => {},
    refreshActiveViews: () => {},
    scheduleRefreshActiveViews: () => {},
    renderToggles: () => {}
  });
  assert.equal(colorTab.getActiveColorSubtab(), "dark");
  colorTab.setActiveColorSubtab("cube");
  assert.equal(colorTab.getActiveColorSubtab(), "cube");

  let dirtyFlag = false;
  const colorTabDirty = createSettingsColorTab({
    appStore: { state: {} },
    isModalOpen: () => false,
    onDirtyChange: (v) => { dirtyFlag = v; }
  });
  colorTabDirty.renderColorPickers();
  assert.equal(dirtyFlag, true);

  const sessionsTab = createSettingsSessionsTab({
    appStore: { state: { currentPuzzle: "222", sessions: [] } },
    modalManager: {},
    renderToggles: () => {}
  });
  assert.equal(sessionsTab.hasSessionFilterValue(), false);
  sessionsTab.resetOnOpen();
  assert.equal(sessionsTab.hasSessionFilterValue(), true);

  const ctrl = createSettingsModalController({
    appStore: { state: { sessions: [] } },
    modalManager: {},
    cubeStage: {},
    solverWidgets: {}
  });
  assert.equal(typeof ctrl.open, "function");
  assert.equal(typeof ctrl.renderToggles, "function");
  assert.equal(typeof ctrl.refreshStorageStatus, "function");
});
