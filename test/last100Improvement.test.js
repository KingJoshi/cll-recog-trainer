import test from 'node:test';
import assert from 'node:assert/strict';

import { AppStore } from '../src/state/appStore.js';
import { computeMedianDelta } from '../src/services/solveStats.js';
import { TWO_BY_TWO_ANALYSIS_VERSION } from '../src/twoByTwoAnalyzer.js';
import { renderOllPllCasesBreakdownHtml, renderCllCasesBreakdownHtml } from '../src/features/solve/cfopBreakdownRenderer.js';
import { createSessionLogView } from '../src/features/stats/sessionLogView.js';
import { createCaseSolveStatsView } from '../src/features/stats/caseSolveStatsView.js';

function makeMockContainer() {
  const listenersByKey = new Map();
  return {
    innerHTML: '',
    hidden: false,
    querySelector() {
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-cfop-metric]') {
        return [...this.innerHTML.matchAll(/data-cfop-metric="([^"]+)"/g)].map(m => ({
          dataset: { cfopMetric: m[1] },
          addEventListener(_ev, fn) {
            listenersByKey.set(`metric:${m[1]}`, fn);
          }
        }));
      }
      if (selector === 'th.sortable') {
        return [...this.innerHTML.matchAll(/data-sort="([^"]+)"/g)].map(m => ({
          dataset: { sort: m[1] },
          addEventListener(_ev, fn) {
            listenersByKey.set(`caseSort:${m[1]}`, fn);
          }
        }));
      }
      if (selector === 'th[data-breakdown-sort]') {
        return [...this.innerHTML.matchAll(/data-breakdown-track="([^"]+)" data-breakdown-sort="([^"]+)"/g)].map(m => ({
          dataset: { breakdownTrack: m[1], breakdownSort: m[2] },
          addEventListener(_ev, fn) {
            listenersByKey.set(`breakdownSort:${m[1]}:${m[2]}`, fn);
          }
        }));
      }
      return [];
    },
    triggerCaseSort(col) {
      const fn = listenersByKey.get(`caseSort:${col}`);
      if (fn) fn();
    },
    triggerBreakdownSort(trackId, col) {
      const fn = listenersByKey.get(`breakdownSort:${trackId}:${col}`);
      if (fn) fn();
    }
  };
}

function makeTwoByTwoSolve(idx, { layerMs = 1200, cllMs = 1300, cllId = 'H1', pauseCount = 0, pauseMs = 0 } = {}) {
  const totalMs = layerMs + cllMs + 300;
  return {
    ms: totalMs,
    cubeMs: layerMs + cllMs,
    inspectionMs: 5000,
    pickupMs: 150,
    putdownMs: 150,
    penalty: 0,
    puzzle: '222',
    target: 'full',
    scramble: "R U' F2 R2",
    at: 1700000000000 + idx * 1000,
    twoByTwo: {
      version: TWO_BY_TWO_ANALYSIS_VERSION,
      method: 'cll',
      methodPref: 'cll',
      layerColor: 'White',
      splits: { layer: layerMs, cll: cllMs, auf: 0 },
      cllCase: {
        id: cllId,
        shortName: cllId,
        name: cllId,
        group: cllId[0],
        ms: cllMs,
        recogMs: 350,
        execMs: Math.max(0, cllMs - 350),
        moveCount: 8,
        pauseCount,
        pauseMs
      },
      pauses: { totalCount: pauseCount, totalMs: pauseMs },
      steps: [
        { phase: 'layer', label: '1st Layer', caseId: 'White', ms: layerMs, accumMs: layerMs, moveCount: 4, pauseCount: 0, pauseMs: 0 },
        { phase: 'cll', label: 'CLL', caseId: cllId, ms: cllMs, accumMs: layerMs + cllMs, moveCount: 8, recogMs: 350, execMs: Math.max(0, cllMs - 350), pauseCount, pauseMs }
      ]
    }
  };
}

function makeCfopSolve(idx, { cross = 1500, f2lTotal = 6000, oll = 1300, pll = 1600, ollId = 'OLL 43', pllId = 'Ua', inspectionMs = 6500 } = {}) {
  const totalMs = cross + f2lTotal + oll + pll + 500;
  const f2lEach = Math.round(f2lTotal / 4);
  return {
    ms: totalMs,
    cubeMs: cross + f2lTotal + oll + pll,
    inspectionMs,
    pickupMs: 250,
    putdownMs: 250,
    penalty: 0,
    puzzle: '333',
    target: 'full',
    scramble: "R U R' U'",
    at: 1700000000000 + idx * 1000,
    cfop: {
      crossColor: 'White',
      splits: { cross, f2l1: f2lEach, f2l2: f2lEach, f2l3: f2lEach, f2l4: f2lEach, f2lTotal, oll, pll },
      ollCase: { id: ollId, shortName: ollId, name: ollId, group: 'OLL', ms: oll, recogMs: 400, execMs: oll - 400, moveCount: 8, pauseCount: 0, pauseMs: 0 },
      pllCase: { id: pllId, shortName: pllId, name: pllId, group: 'PLL', ms: pll, recogMs: 450, execMs: pll - 450, moveCount: 11, pauseCount: 0, pauseMs: 0 },
      pauses: { totalCount: 0, totalMs: 0 },
      steps: [
        { phase: 'cross', label: 'Cross', caseId: 'White', ms: cross, accumMs: cross, moveCount: 6, recogMs: null, execMs: cross, pauseCount: 0, pauseMs: 0 },
        { phase: 'f2l1', label: 'F2L 1', caseId: 'BL', ms: f2lEach, accumMs: cross + f2lEach, moveCount: 7, recogMs: 300, execMs: f2lEach - 300, pauseCount: 0, pauseMs: 0 },
        { phase: 'oll', label: 'OLL', caseId: ollId, ms: oll, accumMs: cross + f2lTotal + oll, moveCount: 8, recogMs: 400, execMs: oll - 400, pauseCount: 0, pauseMs: 0 },
        { phase: 'pll', label: 'PLL', caseId: pllId, ms: pll, accumMs: cross + f2lTotal + oll + pll, moveCount: 11, recogMs: 450, execMs: pll - 450, pauseCount: 0, pauseMs: 0 }
      ]
    }
  };
}

test('computeMedianDelta computes faster, slower, same (±4ms), zero baseline, and invalid inputs cleanly', () => {
  const faster = computeMedianDelta(1360, 1500);
  assert.equal(faster.deltaMs, -140);
  assert.equal(faster.direction, 'faster');
  assert.equal(faster.formattedDelta, '-0.14s');
  assert.equal(faster.formattedPct, '-9.3%');

  const bigFaster = computeMedianDelta(1000, 1500);
  assert.equal(bigFaster.formattedPct, '-33%');

  const slower = computeMedianDelta(1580, 1500);
  assert.equal(slower.deltaMs, 80);
  assert.equal(slower.direction, 'slower');
  assert.equal(slower.formattedDelta, '+0.08s');
  assert.equal(slower.formattedPct, '+5.3%');

  const samePos = computeMedianDelta(1504, 1500);
  assert.equal(samePos.direction, 'same');
  assert.equal(samePos.formattedDelta, '0.00s');
  assert.equal(samePos.formattedPct, '0%');

  const sameNeg = computeMedianDelta(1496, 1500);
  assert.equal(sameNeg.direction, 'same');
  assert.equal(sameNeg.formattedDelta, '0.00s');
  assert.equal(sameNeg.formattedPct, '0%');

  const zeroBase = computeMedianDelta(200, 0);
  assert.equal(zeroBase.direction, 'slower');
  assert.equal(zeroBase.deltaPct, null);
  assert.equal(zeroBase.formattedPct, null);

  assert.equal(computeMedianDelta(null, 1500), null);
  assert.equal(computeMedianDelta(1500, undefined), null);
  assert.equal(computeMedianDelta(NaN, 1500), null);
});

test('2x2 Solve Log shows Last 100 vs Session median delta row and CLL Last 100 column only when > 100 solves', () => {
  const store = new AppStore();
  store.state.currentPuzzle = '222';
  store.state.twoByTwoMethod = 'cll';
  store.state.advancedMode = true;
  const sess = store.getActiveSession();
  sess.puzzle = '222';
  sess.name = '2x2 Main';

  // Exactly 100 solves: no redundant Last 100 vs Session row or Last 100 column
  sess.solves = Array.from({ length: 100 }, (_, i) => makeTwoByTwoSolve(i, { layerMs: 1200, cllMs: 1300, cllId: 'H1' }));
  const view = createSessionLogView({ appStore: store });
  const container = makeMockContainer();
  view.render(container);

  assert.ok(!container.innerHTML.includes('Last 100 vs Session'));
  assert.ok(!container.innerHTML.includes('data-breakdown-sort="delta100Ms"'));
  assert.ok(!container.innerHTML.includes('cfop-tfoot-last100'));

  // 120 solves: first 20 slower (only outside last 100), last 100 faster; S1 appears only in first 20 (missing from last 100)
  const oldSolves = Array.from({ length: 20 }, (_, i) =>
    makeTwoByTwoSolve(i, {
      layerMs: 2200,
      cllMs: 2400,
      cllId: i < 5 ? 'S1' : 'H1',
      pauseCount: 1,
      pauseMs: 800
    })
  );
  const recentSolves = Array.from({ length: 100 }, (_, i) =>
    makeTwoByTwoSolve(20 + i, {
      layerMs: i < 45 ? 1000 : 1200, // median 1200, session includes 20x 2200 -> session median still higher or shifted? Let's make 60x 1000 so last100 median=1000, overall includes 20x2200 + 40x1200 + 60x1000 = 60x1000 + 60x>=1200 -> session median=1100!
      cllMs: i < 60 ? 1100 : 1400,
      cllId: i % 2 === 0 ? 'H1' : 'T2',
      pauseCount: 0,
      pauseMs: 0
    })
  );
  // Adjust recentSolves so last 100 has strictly faster median than overall 120 solves:
  // First 20: layerMs = 2200, cllMs = 2400
  // Next 45: layerMs = 1500, cllMs = 1800
  // Last 55: layerMs = 1000, cllMs = 1100
  // -> Last 100 (45x1500 + 55x1000): median = 1000ms
  // -> Overall 120 (20x2200 + 45x1500 + 55x1000): sorted 55x1000, 45x1500, 20x2200 -> 60th & 61st are 1500ms -> median = 1500ms! Delta = -0.50s
  const cleanRecentSolves = Array.from({ length: 100 }, (_, i) =>
    makeTwoByTwoSolve(20 + i, {
      layerMs: i < 45 ? 1500 : 1000,
      cllMs: i < 45 ? 1800 : 1100,
      cllId: i % 2 === 0 ? 'H1' : 'T2',
      pauseCount: 0,
      pauseMs: 0
    })
  );
  sess.solves = [...oldSolves, ...cleanRecentSolves];
  view.render(container);

  assert.ok(container.innerHTML.includes('Last 100 vs Session'));
  assert.ok(container.innerHTML.includes('cfop-delta-row'));
  assert.ok(container.innerHTML.includes('cfop-delta-better'));
  assert.ok(container.innerHTML.includes('-0.50s')); // 1st Layer median 1.00s vs 1.50s
  assert.ok(container.innerHTML.includes('-0.70s')); // CLL median 1.10s vs 1.80s
  assert.ok(container.innerHTML.includes('data-breakdown-sort="delta100Ms"'));
  assert.ok(container.innerHTML.includes('Not seen in the last 100 solves'));

  // Sort CLL breakdown by delta100Ms: S1 (missing from last 100) must stay at the bottom in both asc & desc
  container.triggerBreakdownSort('cll', 'delta100Ms');
  const s1IdxAsc = container.innerHTML.indexOf('data-case-solves-id="S1"');
  const h1IdxAsc = container.innerHTML.indexOf('data-case-solves-id="H1"');
  assert.ok(h1IdxAsc > 0 && s1IdxAsc > h1IdxAsc);

  container.triggerBreakdownSort('cll', 'delta100Ms');
  const s1IdxDesc = container.innerHTML.indexOf('data-case-solves-id="S1"');
  const h1IdxDesc = container.innerHTML.indexOf('data-case-solves-id="H1"');
  assert.ok(h1IdxDesc > 0 && s1IdxDesc > h1IdxDesc);

  // Basic mode on 2x2 also shows Last 100 footer row
  store.state.advancedMode = false;
  view.render(container);
  assert.ok(container.innerHTML.includes('cfop-tfoot-last100'));
  assert.ok(container.innerHTML.includes('cfop-delta-badge cfop-delta-better'));
  assert.ok(container.innerHTML.includes('-0.50s'));

  // Direct renderCllCasesBreakdownHtml also honors > 100 solves
  const cllHtml = renderCllCasesBreakdownHtml(sess.solves, { twoByTwoMethod: 'cll' });
  assert.ok(cllHtml.includes('Last 100'));
  assert.ok(cllHtml.includes('data-breakdown-sort="delta100Ms"'));
});

test('3x3 Solve Log shows directional phase deltas (better Cross, worse PLL, neutral Insp) and OLL/PLL Last 100 columns', () => {
  const store = new AppStore();
  store.state.currentPuzzle = '333';
  store.state.advancedMode = true;
  const sess = store.getActiveSession();
  sess.puzzle = '333';
  sess.name = '3x3 Main';

  // Old 20 solves: slower Cross (2500ms), faster PLL (900ms), shorter Insp (4000ms)
  const oldSolves = Array.from({ length: 20 }, (_, i) =>
    makeCfopSolve(i, { cross: 2500, f2lTotal: 6000, oll: 1300, pll: 900, inspectionMs: 4000, ollId: 'OLL 43', pllId: 'Ua' })
  );
  // Next 45 solves: middle values (cross 1800, pll 1200, insp 6000)
  // Last 55 solves: cross 1100, pll 1600, insp 8000
  // -> Cross: Last100 med=1100ms vs Session(120) med=1800ms -> -0.70s (better)
  // -> PLL: Last100 med=1600ms vs Session(120) med=1200ms -> +0.40s (worse)
  // -> Insp: Last100 med=8000ms vs Session(120) med=6000ms -> +2.00s (neutral)
  const recentSolves = Array.from({ length: 100 }, (_, i) =>
    makeCfopSolve(20 + i, {
      cross: i < 45 ? 1800 : 1100,
      f2lTotal: 6000,
      oll: 1300,
      pll: i < 45 ? 1200 : 1600,
      inspectionMs: i < 45 ? 6000 : 8000,
      ollId: 'OLL 43',
      pllId: 'Ua'
    })
  );
  sess.solves = [...oldSolves, ...recentSolves];

  const view = createSessionLogView({ appStore: store });
  const container = makeMockContainer();
  view.render(container);

  const deltaRowMatch = container.innerHTML.match(/<tr class="cfop-delta-row">[\s\S]*?<\/tr>/);
  assert.ok(deltaRowMatch, 'Expected cfop-delta-row in 3x3 CFOP summary table');
  const deltaRowHtml = deltaRowMatch[0];

  assert.ok(deltaRowHtml.includes('Last 100 vs Session'));
  assert.ok(deltaRowHtml.includes('cfop-delta-better') && deltaRowHtml.includes('-0.70s'));
  assert.ok(deltaRowHtml.includes('cfop-delta-worse') && deltaRowHtml.includes('+0.40s'));
  assert.ok(deltaRowHtml.includes('cfop-delta-neutral') && deltaRowHtml.includes('+2.00s'));

  const ollPllHtml = renderOllPllCasesBreakdownHtml(sess.solves, {});
  assert.ok(ollPllHtml.includes('data-breakdown-track="oll" data-breakdown-sort="delta100Ms"'));
  assert.ok(ollPllHtml.includes('data-breakdown-track="pll" data-breakdown-sort="delta100Ms"'));
  assert.ok(ollPllHtml.includes('cfop-delta-badge cfop-delta-worse'));

  // Basic mode on 3x3 shows compact L100 footer row
  store.state.advancedMode = false;
  view.render(container);
  assert.ok(container.innerHTML.includes('cfop-tfoot-last100'));
  assert.ok(container.innerHTML.includes('-0.70s'));
  assert.ok(container.innerHTML.includes('+0.40s'));
});

test('Case Times tab (createCaseSolveStatsView) shows Last 100 column and sorts deltas cleanly when > 100 solves', () => {
  const store = new AppStore();
  store.state.currentPuzzle = '222';
  store.state.currentTrackId = 'cll';
  const sess = store.getActiveSession();
  sess.puzzle = '222';

  const oldSolves = Array.from({ length: 20 }, (_, i) =>
    makeTwoByTwoSolve(i, { layerMs: 1200, cllMs: 2400, cllId: i < 5 ? 'S1' : 'H1' })
  );
  const recentSolves = Array.from({ length: 100 }, (_, i) =>
    makeTwoByTwoSolve(20 + i, {
      layerMs: 1200,
      cllMs: i < 45 ? 1800 : 1100,
      cllId: i % 2 === 0 ? 'H1' : 'T2'
    })
  );
  sess.solves = [...oldSolves, ...recentSolves];

  const view = createCaseSolveStatsView({ appStore: store });
  const container = makeMockContainer();
  view.render(container);

  assert.ok(container.innerHTML.includes('data-sort="delta100Ms"'));
  assert.ok(container.innerHTML.includes('cfop-delta-badge cfop-delta-better'));

  // Sort by delta100Ms -> S1 (not in last 100) stays after H1/T2
  container.triggerCaseSort('delta100Ms');
  const s1Idx = container.innerHTML.indexOf('>S1<');
  const h1Idx = container.innerHTML.indexOf('>H1<');
  assert.ok(h1Idx > 0 && s1Idx > h1Idx);

  // With <= 100 solves, Last 100 column is omitted
  sess.solves = sess.solves.slice(-100);
  view.render(container);
  assert.ok(!container.innerHTML.includes('data-sort="delta100Ms"'));
});
