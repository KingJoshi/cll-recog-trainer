import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Alg } from 'cubing/alg';

import {
  DEFAULT_TURN_METRIC,
  DEFAULT_DOUBLE_TURN_DELAY_MS,
  collapseTimedDoubleFlicks,
  countMovesForMetric,
  sanitizeTurnMetric,
  sanitizeDoubleTurnDelayMs
} from '../src/services/solveStats.js';
import { AppStore } from '../src/state/appStore.js';
import { mergeSyncPayloads } from '../src/services/syncMerge.js';
import { initCfopAnalyzer, ensureSolveCfop } from '../src/cfopAnalyzer.js';
import {
  TWO_BY_TWO_ANALYSIS_VERSION,
  initTwoByTwoAnalyzer,
  ensureSolveTwoByTwo,
  computeFirstLayerStats,
  BAD_FIRST_LAYER_LIMIT_OPTIONS,
  collectBadFirstLayerSolves
} from '../src/twoByTwoAnalyzer.js';
import { findLayerSolutions } from '../src/layerSolver.js';
import {
  renderFirstLayerBreakdownHtml,
  renderCllCasesBreakdownHtml,
  renderOllPllCasesBreakdownHtml
} from '../src/features/solve/cfopBreakdownRenderer.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

test('collapseTimedDoubleFlicks & countMovesForMetric respect HTM doubleTurnDelayMs vs QTM', () => {
  const fastAndSlowMoves = [
    { move: 'U', t: 100 },
    { move: 'U', t: 260 }, // dt = 160ms <= 250ms -> merges to U2 in HTM
    { move: 'R', t: 500 },
    { move: 'R', t: 900 }, // dt = 400ms > 250ms -> stays R + R (2 moves)
    { move: 'F2', t: 1100 } // explicit double turn -> 1 in HTM, 2 in QTM
  ];

  const htmMerged = collapseTimedDoubleFlicks(fastAndSlowMoves, { turnMetric: 'htm', doubleTurnDelayMs: 250 });
  assert.deepStrictEqual(htmMerged, ['U2', 'R', 'R', 'F2']);
  assert.strictEqual(countMovesForMetric(fastAndSlowMoves, { turnMetric: 'htm', doubleTurnDelayMs: 250 }), 4);

  // Widening delay to 500ms merges R + R (400ms) too -> 3 HTM moves
  assert.strictEqual(countMovesForMetric(fastAndSlowMoves, { turnMetric: 'htm', doubleTurnDelayMs: 500 }), 3);

  // Narrowing delay to 150ms prevents U + U (160ms) merge -> 5 HTM moves
  assert.strictEqual(countMovesForMetric(fastAndSlowMoves, { turnMetric: 'htm', doubleTurnDelayMs: 150 }), 5);

  // QTM counts every 90-degree quarter turn (F2 -> 2)
  assert.strictEqual(countMovesForMetric(fastAndSlowMoves, { turnMetric: 'qtm', doubleTurnDelayMs: 250 }), 6);

  // Three fast identical quarter turns merge only the first two into U2 and keep the third separate
  const tripleFast = [
    { move: "U'", t: 100 },
    { move: "U'", t: 180 },
    { move: "U'", t: 250 }
  ];
  const tripleHtm = collapseTimedDoubleFlicks(tripleFast, { turnMetric: 'htm', doubleTurnDelayMs: 250 });
  assert.deepStrictEqual(tripleHtm, ['U2', "U'"]);
  assert.strictEqual(countMovesForMetric(tripleFast, { turnMetric: 'htm', doubleTurnDelayMs: 250 }), 2);
  assert.strictEqual(countMovesForMetric(tripleFast, { turnMetric: 'qtm', doubleTurnDelayMs: 250 }), 3);

  // Sanitizers guard invalid inputs
  assert.strictEqual(sanitizeTurnMetric('QTM'), 'qtm');
  assert.strictEqual(sanitizeTurnMetric('bogus'), DEFAULT_TURN_METRIC);
  assert.strictEqual(sanitizeDoubleTurnDelayMs(350), 350);
  assert.strictEqual(sanitizeDoubleTurnDelayMs('bogus'), DEFAULT_DOUBLE_TURN_DELAY_MS);
  assert.strictEqual(sanitizeDoubleTurnDelayMs(9999), 1000);
});

test('AppStore persists turnMetric & doubleTurnDelayMs and syncMerge merges them cleanly', () => {
  const ls = createMemoryStorage();
  const prevStorage = globalThis.localStorage;
  const prevDoc = globalThis.document;
  globalThis.localStorage = ls;
  globalThis.document = {
    cookie: '',
    documentElement: { style: { setProperty() {} }, dataset: {} }
  };
  try {
    const store = new AppStore();
    assert.strictEqual(store.state.turnMetric, 'htm');
    assert.strictEqual(store.state.doubleTurnDelayMs, 250);
    assert.strictEqual(store.state.firstLayerStatsOpen, true);

    store.setTurnMetric('qtm');
    store.setDoubleTurnDelayMs(350);
    const payload = store.getSettingsPayload();
    assert.strictEqual(payload.turnMetric, 'qtm');
    assert.strictEqual(payload.doubleTurnDelayMs, 350);
    assert.strictEqual(payload.firstLayerStatsOpen, true);

    const store2 = new AppStore();
    store2.hydrateFromSync({ settings: { turnMetric: 'htm', doubleTurnDelayMs: 200, firstLayerStatsOpen: false } });
    assert.strictEqual(store2.state.turnMetric, 'htm');
    assert.strictEqual(store2.state.doubleTurnDelayMs, 200);
    assert.strictEqual(store2.state.firstLayerStatsOpen, false);

    const { merged } = mergeSyncPayloads(
      {
        updatedAt: 1000,
        settings: { turnMetric: 'htm', doubleTurnDelayMs: 250, firstLayerStatsOpen: true },
        timestamps: { settings: { turnMetric: 1000, doubleTurnDelayMs: 1000, firstLayerStatsOpen: 1000 } }
      },
      {
        updatedAt: 2000,
        settings: { turnMetric: 'qtm', doubleTurnDelayMs: 350, firstLayerStatsOpen: false },
        timestamps: { settings: { turnMetric: 2000, doubleTurnDelayMs: 500, firstLayerStatsOpen: 2000 } }
      }
    );
    assert.strictEqual(merged.settings.turnMetric, 'qtm');
    assert.strictEqual(merged.settings.doubleTurnDelayMs, 250);
    assert.strictEqual(merged.settings.firstLayerStatsOpen, false);
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('ensureSolveTwoByTwo & ensureSolveCfop invalidate cached analysis on turnMetric or doubleTurnDelayMs changes', async () => {
  await Promise.all([initTwoByTwoAnalyzer(), initCfopAnalyzer()]);

  // Mathematically valid 2x2 CLL solve (1st layer D' R U' R' + fast U U double-flick + T1 CLL + trailing U U)
  const solutionTokens = ["D'", "R", "U'", "R'", "U", "U", "R", "U", "R'", "U'", "R'", "F", "R", "F'", "U", "U"];
  const scramble = new Alg(solutionTokens.join(' ')).invert().toString();
  const times = [150, 310, 470, 630, 1080, 1160, 1320, 1480, 1640, 1800, 1960, 2120, 2280, 2440, 2520, 2590];
  const solve2x2 = {
    puzzle: '222',
    scramble,
    ms: 2590,
    moves: solutionTokens.map((move, i) => ({ move, t: times[i] }))
  };

  const htmRes = ensureSolveTwoByTwo(solve2x2, { twoByTwoMethod: 'cll', turnMetric: 'htm', doubleTurnDelayMs: 250 });
  assert.ok(htmRes && Array.isArray(htmRes.steps));
  const htmMoves = htmRes.steps.reduce((s, st) => s + st.moveCount, 0);

  const qtmRes = ensureSolveTwoByTwo(solve2x2, { twoByTwoMethod: 'cll', turnMetric: 'qtm', doubleTurnDelayMs: 250 });
  const qtmMoves = qtmRes.steps.reduce((s, st) => s + st.moveCount, 0);

  assert.strictEqual(htmRes.turnMetric, 'htm');
  assert.strictEqual(qtmRes.turnMetric, 'qtm');
  assert.ok(qtmMoves > htmMoves, `Expected QTM moves (${qtmMoves}) > HTM moves (${htmMoves})`);

  // Verify CFOP cache invalidates when switching between HTM and QTM
  const cfopTokens = ['U', 'U', "R'", 'F', 'R'];
  const cfopSolve = {
    puzzle: '333',
    scramble: new Alg(cfopTokens.join(' ')).invert().toString(),
    ms: 1200,
    moves: [
      { move: 'U', t: 100 },
      { move: 'U', t: 180 },
      { move: "R'", t: 400 },
      { move: 'F', t: 600 },
      { move: 'R', t: 800 }
    ]
  };
  const cfopHtm = ensureSolveCfop(cfopSolve, { turnMetric: 'htm', doubleTurnDelayMs: 250 });
  const cfopQtm = ensureSolveCfop(cfopSolve, { turnMetric: 'qtm', doubleTurnDelayMs: 250 });
  assert.strictEqual(cfopHtm.turnMetric, 'htm');
  assert.strictEqual(cfopQtm.turnMetric, 'qtm');
});

test('computeFirstLayerStats & renderFirstLayerBreakdownHtml summarize 2x2 1st Layer by color, moves & time', () => {
  const solves = [
    {
      puzzle: '222',
      twoByTwo: {
        version: TWO_BY_TWO_ANALYSIS_VERSION,
        method: 'cll',
        methodPref: 'cll',
        targetFaces: 'UD',
        turnMetric: 'htm',
        doubleTurnDelayMs: 250,
        splits: { layer: 1200, cll: 1600, totalCubeMs: 2800 },
        layerColor: 'White',
        steps: [
          { phase: 'layer', label: '1st Layer', caseId: 'White', ms: 1200, moveCount: 7 },
          { phase: 'cll', label: 'CLL', caseId: 'H1', ms: 1600, recogMs: 400, execMs: 1200, moveCount: 8 }
        ]
      }
    },
    {
      puzzle: '222',
      twoByTwo: {
        version: TWO_BY_TWO_ANALYSIS_VERSION,
        method: 'cll',
        methodPref: 'cll',
        targetFaces: 'UD',
        turnMetric: 'htm',
        doubleTurnDelayMs: 250,
        splits: { layer: 1000, cll: 1400, totalCubeMs: 2400 },
        layerColor: 'White',
        steps: [
          { phase: 'layer', label: '1st Layer', caseId: 'White', ms: 1000, moveCount: 5 },
          { phase: 'cll', label: 'CLL', caseId: 'T1', ms: 1400, recogMs: 350, execMs: 1050, moveCount: 9 }
        ]
      }
    },
    {
      puzzle: '222',
      twoByTwo: {
        version: TWO_BY_TWO_ANALYSIS_VERSION,
        method: 'cll',
        methodPref: 'cll',
        targetFaces: 'UD',
        turnMetric: 'htm',
        doubleTurnDelayMs: 250,
        splits: { layer: 1500, cll: 1700, totalCubeMs: 3200 },
        layerColor: 'Yellow',
        steps: [
          { phase: 'layer', label: '1st Layer', caseId: 'Yellow', ms: 1500, moveCount: 8 },
          { phase: 'cll', label: 'CLL', caseId: 'U1', ms: 1700, recogMs: 420, execMs: 1280, moveCount: 9 }
        ]
      }
    }
  ];

  const stats = computeFirstLayerStats(solves, { twoByTwoMethod: 'cll', turnMetric: 'htm' });
  assert.strictEqual(stats.totalSolves, 3);
  assert.strictEqual(stats.phaseLabel, '1st Layer');
  assert.strictEqual(stats.medianMs, 1200);
  assert.strictEqual(stats.bestMs, 1000);
  assert.strictEqual(stats.worstMs, 1500);
  assert.strictEqual(stats.medianMoves, 7);
  assert.strictEqual(stats.byColor.length, 2);
  assert.strictEqual(stats.byColor[0].color, 'White');
  assert.strictEqual(stats.byColor[0].count, 2);
  assert.strictEqual(stats.byColor[1].color, 'Yellow');

  const html = renderFirstLayerBreakdownHtml(solves, { isOpen: true, twoByTwoMethod: 'cll', turnMetric: 'htm' });
  assert.ok(html.includes('2x2 1st Layer Breakdown (3 solves)'));
  assert.ok(html.includes('White'));
  assert.ok(html.includes('Yellow'));
  assert.ok(html.includes('1st Layer Time Distribution'));
  assert.ok(html.includes('1st Layer Move Count Distribution'));
  assert.ok(!html.includes('>Mean<'));

  const ortegaStats = computeFirstLayerStats([
    {
      puzzle: '222',
      twoByTwo: {
        version: TWO_BY_TWO_ANALYSIS_VERSION,
        method: 'ortega',
        methodPref: 'ortega',
        targetFaces: 'UD',
        turnMetric: 'htm',
        doubleTurnDelayMs: 250,
        splits: { face: 850, oll: 1000, pbl: 900 },
        layerColor: 'Blue',
        steps: [{ phase: 'face', label: '1st Face', caseId: 'Blue', ms: 850, moveCount: 4 }]
      }
    }
  ], { twoByTwoMethod: 'ortega' });
  assert.strictEqual(ortegaStats.phaseLabel, '1st Face');
});

test('Case breakdown tables default to Median / Trim 10% without Avg/Mean columns', async () => {
  await Promise.all([initTwoByTwoAnalyzer(), initCfopAnalyzer()]);
  const solves2x2 = [
    {
      puzzle: '222',
      ms: 2500,
      twoByTwo: {
        version: TWO_BY_TWO_ANALYSIS_VERSION,
        method: 'cll',
        methodPref: 'cll',
        targetFaces: 'UD',
        turnMetric: 'htm',
        doubleTurnDelayMs: 250,
        cllCase: { id: 'H1', shortName: 'H1', group: 'H', name: 'H 1', recogMs: 400, execMs: 900, ms: 1300, moveCount: 8, pauseCount: 0, pauseMs: 0 },
        splits: { layer: 1200, cll: 1300 },
        pauses: { totalCount: 0, totalMs: 0 },
        steps: [
          { phase: 'layer', label: '1st Layer', caseId: 'White', ms: 1200, moveCount: 6, pauseCount: 0, pauseMs: 0 },
          { phase: 'cll', label: 'CLL', caseId: 'H1', ms: 1300, recogMs: 400, execMs: 900, moveCount: 8, pauseCount: 0, pauseMs: 0 }
        ]
      }
    }
  ];
  const cllHtml = renderCllCasesBreakdownHtml(solves2x2, { cllOpen: true, twoByTwoMethod: 'cll' });
  assert.ok(cllHtml.includes('Median'));
  assert.ok(cllHtml.includes('Trim 10%'));
  assert.ok(cllHtml.includes('Pauses (Med)'));
  assert.ok(cllHtml.includes('Recog (Med)'));
  assert.ok(cllHtml.includes('Moves (Med)'));
  assert.ok(!cllHtml.includes('Avg Pauses'));
  assert.ok(!cllHtml.includes('Avg Recog'));
  assert.ok(!cllHtml.includes('Avg Moves'));
  assert.ok(!cllHtml.includes('>Mean<'));

  const cfopHtml = renderOllPllCasesBreakdownHtml([], { ollOpen: true, pllOpen: true });
  assert.ok(!cfopHtml.includes('>Mean<'));
});

test('Settings & Solve Detail HTML expose Turn Metric, Hide-Bad, and interactive 3D Better Layer preview controls', () => {
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  assert.ok(html.includes('data-turn-metric="htm"'));
  assert.ok(html.includes('data-turn-metric="qtm"'));
  assert.ok(html.includes('id="settingsDoubleTurnDelayRow"'));
  assert.ok(html.includes('data-double-turn-delay="250"'));
  assert.ok(html.includes('id="solveModalBetterLayerField"'));
  assert.ok(html.includes('id="solveModalToggleHideBadBtn"'));
  assert.ok(html.includes('id="solveModalBetter3dWrap"'));
  assert.ok(html.includes('id="solveModalBetterPlayBtn"'));
  assert.ok(html.includes('id="solveModalBetterScrambleBtn"'));
  assert.ok(html.includes('id="solveModalBetterResetCamBtn"'));

  const modalSrc = fs.readFileSync(path.join(process.cwd(), 'src/features/modals/solveDetailModal.js'), 'utf8');
  assert.ok(modalSrc.includes('loadScrambleDisplay'));
  assert.ok(modalSrc.includes('el.visualization = "3D"'));
  assert.ok(modalSrc.includes('teardownBetter3dCube'));
});

test('collectBadFirstLayerSolves ranks, limits (10/25/50/100/All), hides reviewed solves, and syncs hideBadFirstLayer', async () => {
  await initTwoByTwoAnalyzer();
  assert.deepStrictEqual(BAD_FIRST_LAYER_LIMIT_OPTIONS, [10, 25, 50, 100, 0]);

  const make222Solve = (i, moves, ms, opts = {}) => ({
    uid: `bfl-${i}`,
    puzzle: '222',
    ms: ms + 1000,
    rawMs: ms + 1000,
    at: 10000 + i * 100,
    updatedAt: 10000 + i * 100,
    scramble: "R U R' F R F' U2",
    hideBadFirstLayer: Boolean(opts.hidden),
    twoByTwo: {
      version: TWO_BY_TWO_ANALYSIS_VERSION,
      method: 'cll',
      methodPref: 'cll',
      targetFaces: 'UD',
      turnMetric: 'htm',
      doubleTurnDelayMs: 250,
      splits: { layer: ms, cll: 1000 },
      layerColor: opts.color || 'White',
      steps: [{ phase: 'layer', label: '1st Layer', caseId: opts.color || 'White', ms, moveCount: moves, moves: `R U R' (${moves}m)` }]
    }
  });

  // Build 30 solves with varying move counts & times; mark solve 0 as hidden
  const solves = Array.from({ length: 30 }, (_, i) =>
    make222Solve(i, 4 + (i % 8), 800 + ((29 - i) * 50), {
      hidden: i === 7, // has 11 moves (7%8=3 -> wait: let's mark highest move count!)
      color: i % 2 === 0 ? 'White' : 'Yellow'
    })
  );
  // Make index 29 clearly the highest moves (15m, fastest 900ms) and hidden
  solves[29] = make222Solve(29, 15, 900, { hidden: true, color: 'Blue' });
  // Make index 12 clearly slowest time (10m, 4500ms)
  solves[12] = make222Solve(12, 10, 4500, { hidden: false, color: 'White' });
  // Make index 5 have highest visible move count (12m, 1600ms)
  solves[5] = make222Solve(5, 12, 1600, { hidden: false, color: 'Yellow' });

  const top10Moves = collectBadFirstLayerSolves(solves, { sortBy: 'moves', limit: 10, showHidden: false });
  assert.strictEqual(top10Moves.totalAnalyzed, 29 ? 30 : 30);
  assert.strictEqual(top10Moves.hiddenCount, 2);
  assert.strictEqual(top10Moves.visibleCount, 28);
  assert.strictEqual(top10Moves.items.length, 10);
  assert.strictEqual(top10Moves.items[0].origIdx, 5, 'Hidden 15m solve omitted; 12m solve leads moves ranking');

  const top25Time = collectBadFirstLayerSolves(solves, { sortBy: 'time', limit: 25, showHidden: false });
  assert.strictEqual(top25Time.items.length, 25);
  assert.strictEqual(top25Time.items[0].origIdx, 12, 'Slowest 4500ms solve leads time ranking');

  const allShownIncludingHidden = collectBadFirstLayerSolves(solves, { sortBy: 'moves', limit: 0, showHidden: true });
  assert.strictEqual(allShownIncludingHidden.items.length, 30);
  assert.strictEqual(allShownIncludingHidden.items[0].origIdx, 29, 'Unhidden view restores 15m solve first');
  assert.strictEqual(allShownIncludingHidden.items[0].hidden, true);

  // Rendered HTML exposes Show dropdown (10/25/50/100/All), Rank toggle, Options & Hide controls
  const html = renderFirstLayerBreakdownHtml(solves, {
    isOpen: true,
    twoByTwoMethod: 'cll',
    turnMetric: 'htm',
    badLimit: 25,
    badSort: 'moves',
    badShowHidden: false
  });
  assert.ok(html.includes('id="firstLayerBadLimitSelect"'));
  assert.ok(html.includes('<option value="10"'));
  assert.ok(html.includes('<option value="25" selected>25</option>'));
  assert.ok(html.includes('<option value="50"'));
  assert.ok(html.includes('<option value="100"'));
  assert.ok(html.includes('All (28)'));
  assert.ok(html.includes('data-fl-bad-sort="moves"'));
  assert.ok(html.includes('data-fl-bad-sort="time"'));
  assert.ok(html.includes('Show Hidden (2)'));
  assert.ok(html.includes('data-fl-inspect-index="5"'));
  assert.ok(html.includes('data-fl-hide-index="5"'));
  assert.ok(html.includes('>Options</button>'));
  assert.ok(html.includes('>Hide</button>'));

  // findLayerSolutions yields shorter optimal 1st layer options for a bad solve scramble
  const options = await findLayerSolutions("R U R' F R F' U2", ['white', 'yellow', 'green', 'blue', 'red', 'orange'], 4, 'layer');
  assert.ok(options.length > 0);
  assert.ok(options[0].moveCount <= 4);

  // Sync LWW preserves hideBadFirstLayer when updatedAt is newer
  const localSess = {
    id: 's-fl',
    puzzle: '222',
    name: '2x2 Main',
    solves: [{ ...solves[5], hideBadFirstLayer: true, updatedAt: 50000 }]
  };
  const remoteSess = {
    id: 's-fl',
    puzzle: '222',
    name: '2x2 Main',
    solves: [{ ...solves[5], hideBadFirstLayer: undefined, updatedAt: 20000 }]
  };
  const merged = mergeSyncPayloads(
    { schemaVersion: 1, updatedAt: 50000, hasLocalSettings: true, settings: {}, sessions: [localSess] },
    { schemaVersion: 1, updatedAt: 20000, hasLocalSettings: true, settings: {}, sessions: [remoteSess] },
    null,
    55000
  );
  assert.strictEqual(merged.merged.sessions[0].solves[0].hideBadFirstLayer, true);
});

test('CLL breakdown defaults to Last 100 Med column & sort, and 1st Layer Breakdown toggles Last 100 vs All when >100 solves', () => {
  const solves = [];
  // First 30 solves: T1 slow (2200ms) + slow White 1st layer (3000ms)
  for (let i = 0; i < 30; i++) {
    solves.push({
      uid: `old-${i}`,
      puzzle: '222',
      ms: 5200,
      rawMs: 5200,
      at: 1000 + i * 100,
      twoByTwo: {
        version: TWO_BY_TWO_ANALYSIS_VERSION,
        method: 'cll',
        methodPref: 'cll',
        targetFaces: 'UD',
        turnMetric: 'htm',
        doubleTurnDelayMs: 250,
        splits: { layer: 3000, cll: 2200 },
        layerColor: 'White',
        cllCase: { id: 'T1', shortName: 'T1', group: 'T', ms: 2200, pauseCount: 0, pauseMs: 0 },
        steps: [
          { phase: 'layer', label: '1st Layer', caseId: 'White', ms: 3000, moveCount: 6, execMs: 3000 },
          { phase: 'cll', label: 'CLL', caseId: 'T1', ms: 2200, moveCount: 8, execMs: 1800, recogMs: 400 }
        ]
      }
    });
  }
  // Last 100 solves: 50 fast T1 (650ms) + 50 slower H1 (1750ms) with fast 700ms 1st layer
  for (let i = 0; i < 100; i++) {
    const isH1 = i % 2 === 0;
    const cllId = isH1 ? 'H1' : 'T1';
    const cllMs = isH1 ? 1750 : 650;
    solves.push({
      uid: `new-${i}`,
      puzzle: '222',
      ms: 700 + cllMs,
      rawMs: 700 + cllMs,
      at: 20000 + i * 100,
      twoByTwo: {
        version: TWO_BY_TWO_ANALYSIS_VERSION,
        method: 'cll',
        methodPref: 'cll',
        targetFaces: 'UD',
        turnMetric: 'htm',
        doubleTurnDelayMs: 250,
        splits: { layer: 700, cll: cllMs },
        layerColor: 'Yellow',
        cllCase: { id: cllId, shortName: cllId, group: isH1 ? 'H' : 'T', ms: cllMs, pauseCount: 0, pauseMs: 0 },
        steps: [
          { phase: 'layer', label: '1st Layer', caseId: 'Yellow', ms: 700, moveCount: 3, execMs: 700 },
          { phase: 'cll', label: 'CLL', caseId: cllId, ms: cllMs, moveCount: 7, execMs: cllMs - 200, recogMs: 200 }
        ]
      }
    });
  }

  const cllHtml = renderCllCasesBreakdownHtml(solves, { cllOpen: true, twoByTwoMethod: 'cll' });
  assert.ok(cllHtml.includes('data-breakdown-sort="last100MedianMs"'));
  assert.ok(cllHtml.includes('Last 100 Med'));
  assert.ok(cllHtml.includes('vs Session'));
  assert.ok(cllHtml.includes('Session Med'));
  assert.ok(cllHtml.includes('Sorted by slowest Last 100 Median first'));
  // Even though T1 overall session median includes 30 very slow 2.2s solves, H1 (1.75s) beats T1 (0.65s) in Last 100!
  const h1Pos = cllHtml.indexOf('data-case-solves-id="H1"');
  const t1Pos = cllHtml.indexOf('data-case-solves-id="T1"');
  assert.ok(h1Pos > 0 && t1Pos > 0 && h1Pos < t1Pos, 'H1 should sort before T1 by Last 100 Med');

  // 1st Layer Breakdown defaults to Last 100 when >100 solves
  const flDefaultHtml = renderFirstLayerBreakdownHtml(solves, { isOpen: true, twoByTwoMethod: 'cll', scope: 'auto' });
  assert.ok(flDefaultHtml.includes('data-fl-scope="last100"'));
  assert.ok(flDefaultHtml.includes('data-fl-scope="all"'));
  assert.ok(flDefaultHtml.includes('Last 100 of 130'));
  assert.ok(flDefaultHtml.includes('Last 100 Med'));
  assert.ok(!flDefaultHtml.includes('>White<'), 'Older 30 White solves are outside Last 100');

  const flAllHtml = renderFirstLayerBreakdownHtml(solves, { isOpen: true, twoByTwoMethod: 'cll', scope: 'all' });
  assert.ok(flAllHtml.includes('(130 solves)'));
  assert.ok(flAllHtml.includes('White'), 'All scope includes the older 30 White solves');
});
