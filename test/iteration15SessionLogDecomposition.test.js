import test from "node:test";
import assert from "node:assert/strict";

import {
  formatPauseSummary,
  getSolveCubeMs,
  computeDisplayTps,
  buildSessionAnalyticsCacheKey,
  renderTwoByTwoLayerCellHtml,
  renderTwoByTwoCllCellHtml,
  renderCollapsedSubwidgetShell,
  renderPhaseDeltaCellHtml,
  renderInlineDeltaHtml,
  renderCfopStatRowHtml,
  renderTwoStatRowHtml
} from "../src/features/stats/sessionLogHelpers.js";
import { createSessionLogView } from "../src/features/stats/sessionLogView.js";

test("sessionLogHelpers format cube time, TPS, pause summary, and analytics keys accurately", () => {
  assert.equal(formatPauseSummary(null, 500), "-");
  assert.equal(formatPauseSummary(2, 1200), "2 (1.20s)");

  assert.equal(getSolveCubeMs(null), null);
  assert.equal(getSolveCubeMs({ cubeMs: 2500 }), 2500);
  assert.equal(getSolveCubeMs({ rawMs: 3100, ms: 5100, moves: [{ move: "R", t: 200 }] }), 3100);

  const tps = computeDisplayTps({
    cubeMs: 2000,
    moves: [
      { move: "R", t: 100 },
      { move: "U", t: 250 },
      { move: "R'", t: 400 },
      { move: "U'", t: 550 }
    ]
  }, { turnMetric: "htm" });
  assert.equal(tps, "2.00");

  const k1 = buildSessionAnalyticsCacheKey({
    sess: { id: "s1" },
    sessPuzzle: "222",
    sessSolves: [{ uid: "u1", ms: 2000, at: 100, twoByTwo: { ok: true } }],
    is2x2Puzzle: true,
    twoByTwoMethod: "cll",
    twoByTwoReady: true
  });
  const k2 = buildSessionAnalyticsCacheKey({
    sess: { id: "s1" },
    sessPuzzle: "222",
    sessSolves: [{ uid: "u1", ms: 2000, at: 100, twoByTwo: { ok: true }, penalty: "+2" }],
    is2x2Puzzle: true,
    twoByTwoMethod: "cll",
    twoByTwoReady: true
  });
  assert.notEqual(k1, k2);
});

test("sessionLogHelpers render 2x2 cells, subwidget shells, deltas, and stat rows", () => {
  const layerHtml = renderTwoByTwoLayerCellHtml({
    method: "cll",
    layerColor: "White",
    splits: { layer: 1250 },
    steps: [{ phase: "layer", moveCount: 4 }]
  }, { target: "full" });
  assert.ok(layerHtml.includes("1.25"));
  assert.ok(layerHtml.includes("White"));
  assert.ok(layerHtml.includes("4m"));

  const cllHtml = renderTwoByTwoCllCellHtml({
    method: "cll",
    splits: { cll: 1450 },
    cllCase: { shortName: "AS-1", name: "Antisune 1", moveCount: 8 }
  }, { target: "full" });
  assert.ok(cllHtml.includes("1.45"));
  assert.ok(cllHtml.includes("AS-1"));

  const shellHtml = renderCollapsedSubwidgetShell({
    widgetKey: "charts",
    cardClass: "charts-stats-card",
    collapseKey: "charts",
    title: "Trends"
  });
  assert.ok(shellHtml.includes('data-stats-widget="charts"'));
  assert.ok(shellHtml.includes('data-stats-collapse="charts"'));

  const deltaCell = renderPhaseDeltaCellHtml(1000, 1200);
  assert.ok(deltaCell.includes("cfop-delta-better"));
  const inlineDelta = renderInlineDeltaHtml(1200, 1000, { label: "Total" });
  assert.ok(inlineDelta.includes("cfop-delta-worse"));

  const cfopRow = renderCfopStatRowHtml("Session", "(5)", { totalMs: 12000, cubeMs: 11000, cross: 1500, f2lTotal: 5000, oll: 2000, pll: 2500 }, 1, 500);
  assert.ok(cfopRow.includes("12.00"));
  const twoRow = renderTwoStatRowHtml("Session", "(5)", { totalMs: 3200, cubeMs: 2800, layer: 1200, cll: 1600, layerMoves: 4, cllMoves: 8 }, 0, 0);
  assert.ok(twoRow.includes("3.20"));
  assert.ok(twoRow.includes("(4m)"));
});

test("createSessionLogView attaches delegated listeners once and switches sort/filter via eventBinder", () => {
  const solves = [
    { at: 1, ms: 4200, scramble: "R U R'", target: "full" },
    { at: 2, ms: 3100, scramble: "U R U'", target: "cll", id: "cll-sune-1" }
  ];
  const state = {
    currentPuzzle: "222",
    currentTrackId: "cll",
    advancedMode: false,
    sessionLogPage: 1,
    sessionLogPageSize: 12,
    sessions: [{ id: "sess1", name: "2x2 Session", puzzle: "222", solves }],
    activeSessionId: "sess1"
  };
  const appStore = {
    state,
    getActiveSession: () => state.sessions[0],
    saveSettings: () => {},
    setSolves: (next) => { state.sessions[0].solves = next; }
  };

  const listeners = new Map();
  let lastHtml = "";
  const container = {
    innerHTML: "",
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    querySelector: () => null,
    querySelectorAll: () => []
  };
  Object.defineProperty(container, "innerHTML", {
    get: () => lastHtml,
    set: (v) => { lastHtml = v; }
  });

  const view = createSessionLogView({ appStore, modalManager: {}, solveReplayViewer: {} });
  view.render(container);
  view.render(container);
  assert.equal(listeners.get("click")?.length, 1, "Delegated click listener should attach only once per container");
  assert.ok(lastHtml.includes("4.20"));
  assert.ok(lastHtml.includes("3.10"));

  const filterBtn = {
    dataset: { logFilter: "target:cll" },
    closest(sel) {
      return sel === ".stats-subfilter-btn" ? this : null;
    }
  };
  listeners.get("click")[0]({ target: filterBtn, stopPropagation() {} });
  assert.equal(lastHtml.includes("4.20"), false);
  assert.equal(lastHtml.includes("3.10"), true);
});
