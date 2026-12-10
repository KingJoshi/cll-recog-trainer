import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Alg } from 'cubing/alg';

import {
  BAR_FREE_SLOTS,
  GOAL_BAR_STATE_IDX,
  getBarTriggerTables,
  hasSolvedBarOnLeft,
  extractBarState,
  findBarTriggerLayerSolutions
} from '../src/barLayerSolver.js';
import {
  getSolverContext,
  getSolvedBottomLayer,
  findLayerSolutions,
  countFMoveStats
} from '../src/layerSolver.js';
import { AppStore } from '../src/state/appStore.js';
import { mergeSyncPayloads } from '../src/services/syncMerge.js';
import { renderLayerSolutionMovesHtml, formatLayerSolutionBadge } from '../src/features/solve/layerSolutionFormat.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

test('All 270 canonical Bar-on-Left states resolve in Dijkstra tables and solve 1st layer mathematically on 2x2x2 KPuzzle', async () => {
  const ctx = await getSolverContext();
  const { allTable, sledgeTable, ruTable } = await getBarTriggerTables(ctx);
  const baseSolved = ctx.def.applyAlg(new Alg('z2 y2'));

  // Place FP (piece 1, colors ['white','blue','red']) and BP (piece 0, colors ['white','red','green'])
  // in every valid (fpSlot, fpRelOri, bpSlot, bpRelOri) configuration with DFL+DBL intact
  let tested = 0;
  for (let fpF = 0; fpF < BAR_FREE_SLOTS.length; fpF++) {
    for (let fpO = 0; fpO < 3; fpO++) {
      for (let bpF = 0; bpF < BAR_FREE_SLOTS.length; bpF++) {
        if (fpF === bpF) continue;
        for (let bpO = 0; bpO < 3; bpO++) {
          const fpSlot = BAR_FREE_SLOTS[fpF];
          const bpSlot = BAR_FREE_SLOTS[bpF];

          const pData = baseSolved.patternData['CORNERS'];
          const pieces = [...pData.pieces];
          const orientation = [...pData.orientation];
          // Fill remaining free slots deterministically with U-layer pieces [7,4,5,6]
          const topPool = [7, 4, 5, 6];
          let tIdx = 0;
          for (const slot of BAR_FREE_SLOTS) {
            if (slot === fpSlot) {
              pieces[slot] = 1;
              orientation[slot] = fpO;
            } else if (slot === bpSlot) {
              pieces[slot] = 0;
              orientation[slot] = bpO;
            } else {
              pieces[slot] = topPool[tIdx++];
              orientation[slot] = 0;
            }
          }

          const pat = new (baseSolved.constructor)(ctx.kp, {
            CORNERS: { pieces, orientation }
          });

          const barFrame = hasSolvedBarOnLeft(pat, 'white');
          assert.ok(barFrame, `Expected DFL+DBL bar intact for (${fpSlot},${fpO},${bpSlot},${bpO})`);
          const extracted = extractBarState(pat, barFrame);
          assert.ok(extracted);
          assert.strictEqual(extracted.fpSlot, fpSlot);
          assert.strictEqual(extracted.fpRelOri, fpO);
          assert.strictEqual(extracted.bpSlot, bpSlot);
          assert.strictEqual(extracted.bpRelOri, bpO);

          const entryAll = allTable[extracted.stateIdx];
          const entrySledge = sledgeTable[extracted.stateIdx];
          const entryRu = ruTable[extracted.stateIdx];
          assert.ok(entryAll, `Missing allTable entry at ${extracted.stateIdx}`);
          assert.ok(entrySledge, `Missing sledgeTable entry at ${extracted.stateIdx}`);
          assert.ok(entryRu, `Missing ruTable entry at ${extracted.stateIdx}`);

          // sledgeTable must never contain standalone F' U F / F' U' F / F' U2 F triggers
          for (const ch of entrySledge.chunks) {
            assert.ok(!['fpupf', 'fpUf', 'fpU2f'].includes(ch.id), `Unexpected standalone F trigger ${ch.id} in sledgeTable`);
          }
          // ruTable must never contain any F move
          for (const ch of entryRu.chunks) {
            assert.ok(!/\bF/.test(ch.moves), `Unexpected F move in ruTable chunk: ${ch.moves}`);
          }

          for (const entry of [entryAll, entrySledge, entryRu]) {
            const algStr = entry.chunks.map(c => c.moves).join(' ');
            const finalPat = algStr ? pat.applyAlg(new Alg(algStr)) : pat;
            const solvedLayer = getSolvedBottomLayer(finalPat);
            assert.ok(solvedLayer && solvedLayer.bottom === 'white', `Failed solving bottom layer from idx=${extracted.stateIdx} with "${algStr}"`);
            // DFL (piece 2) & DBL (piece 3) must remain completely untouched at (5, 0) & (6, 0)
            const fd = finalPat.patternData['CORNERS'];
            assert.strictEqual(fd.pieces[5], 2);
            assert.strictEqual(fd.orientation[5], 0);
            assert.strictEqual(fd.pieces[6], 3);
            assert.strictEqual(fd.orientation[6], 0);
          }

          if (extracted.stateIdx === GOAL_BAR_STATE_IDX) {
            assert.strictEqual(entryAll.stepCount, 0);
            assert.strictEqual(entryAll.chunks.length, 0);
          }
          tested++;
        }
      }
    }
  }
  assert.strictEqual(tested, 270);
});

test('Common 2x2 triggers (R U R\', F\' U\' F, Sledge, Hedge, Righty) count as 1 conceptual finish step', async () => {
  // Note: inverse of solution (z2 y2 + sol^-1) sets up a white-bottom cube where DFL+DBL is solved
  const verifySingleTriggerCase = async (inverseSetupOnWhiteBottom, expectedTriggerLabel, opts = undefined) => {
    const sols = await findBarTriggerLayerSolutions(inverseSetupOnWhiteBottom, ['white'], opts);
    assert.ok(sols.length > 0, `Expected Bar+Trigger solution for "${inverseSetupOnWhiteBottom}"`);
    const top = sols[0];
    assert.strictEqual(top.barMoveCount, 0, 'Existing Left Bar should be kept in 0 moves');
    assert.strictEqual(top.stepCount, 1, `Expected 1 trigger step for "${inverseSetupOnWhiteBottom}", got ${top.stepCount} (${top.moves})`);
    assert.ok(top.triggersUsed.includes(expectedTriggerLabel), `Expected "${expectedTriggerLabel}" in [${top.triggersUsed.join(', ')}]`);
  };

  // Setup inverses from White-bottom solved state (use z2 y2 prefix then inverse of trigger):
  await verifySingleTriggerCase("z2 y2 R U' R'", "R U R'");
  await verifySingleTriggerCase("z2 y2 F' U F", "F' U' F", { fMoveMode: 'allow' });
  // Under default sledge-only / no-f mode, "z2 y2 F' U F" uses y-inspection + R' U' R instead of awkward F' U' F
  const noFAlt = await findBarTriggerLayerSolutions("z2 y2 F' U F", ['white'], { fMoveMode: 'sledge-only' });
  assert.ok(noFAlt.length > 0 && noFAlt[0].fMoveCount === 0, `Expected F-free solution in sledge-only mode, got "${noFAlt[0]?.moves}"`);

  // Multi-step cases where Sledge (R' F R F') and Hedge (F R' F' R) beat pure <R, U>
  const sledgeSetup = "z2 y2 R U R' F R' F' R"; // inverse of Sledge + R U' R'
  const sledgeSols = await findBarTriggerLayerSolutions(sledgeSetup, ['white']);
  assert.ok(sledgeSols.length > 0);
  assert.strictEqual(sledgeSols[0].barMoveCount, 0);
  assert.strictEqual(sledgeSols[0].stepCount, 2, `Expected 2 conceptual steps for Sledge case, got ${sledgeSols[0].stepCount} (${sledgeSols[0].moves})`);
  assert.ok(sledgeSols[0].triggersUsed.includes('Sledge'), `Expected Sledge in [${sledgeSols[0].triggersUsed.join(', ')}]`);

  const hedgeSetup = "z2 y2 R2 U' R' F R F'"; // inverse of Hedge + U + R2 (flb-03 finish)
  const hedgeSols = await findBarTriggerLayerSolutions(hedgeSetup, ['white']);
  assert.ok(hedgeSols.length > 0);
  assert.strictEqual(hedgeSols[0].barMoveCount, 0);
  assert.ok(hedgeSols.some(s => s.triggersUsed.includes('Hedge')), 'Expected Hedge option to be surfaced');

  // Two-step twisted corner / insert case: Righty (R U R' U') + R U R' -> inverse R U' R' U R U' R'
  const twistedSols = await findBarTriggerLayerSolutions("z2 y2 R U' R' U R U' R'", ['white']);
  assert.ok(twistedSols.length > 0);
  assert.strictEqual(twistedSols[0].barMoveCount, 0);
  assert.ok(twistedSols[0].stepCount <= 2, `Expected <=2 steps for twisted insert, got ${twistedSols[0].stepCount} (${twistedSols[0].moves})`);

  // HTML formatter renders Bar pill + Trigger chips + step/move badge cleanly
  const html = renderLayerSolutionMovesHtml(sledgeSols[0]);
  assert.ok(html.includes('layer-sol-chunks'));
  assert.ok(html.includes('layer-chunk-bar'));
  assert.ok(html.includes('Sledge'));
  assert.ok(formatLayerSolutionBadge(sledgeSols[0]).includes('step'));
});

test('findBarTriggerLayerSolutions solves 20 diverse scrambles mathematically with valid stepCount & Bar stage', async () => {
  const ctx = await getSolverContext();
  const scrambles = [
    "R U R' U' F' U F",
    "U R2 F' R U2 R' U F'",
    "F2 U' R U2 F' R U'",
    "R' F R2 U' R' U F2 U2",
    "U2 F R U' R' U' F2",
    "R2 U2 R' F R F' U",
    "F U R U' R' F' U2 R'",
    "U' R' U2 R U F' U2 F",
    "R U2 R2 F R F' U2 R",
    "F2 R U R' U' F2 U'",
    "R' U' F R' F' R U R'",
    "U R U R' F' U' F U",
    "F' U2 R U' R' U2 F",
    "R2 U' F2 U R2 U' F2",
    "U2 R' F R2 U' R2 F' R",
    "F U' R2 U F' R2 U2",
    "R U' R' F' U2 F R U",
    "U F2 R' F' R U2 R'",
    "R' U2 R2 U' R2 U' R'",
    "F R U R' U' R U R' U' F'"
  ];

  const t0 = performance.now();
  for (const scr of scrambles) {
    const sols = await findBarTriggerLayerSolutions(scr, ['white', 'yellow', 'green', 'blue', 'red', 'orange']);
    assert.ok(sols.length > 0, `No Bar+Trigger solution returned for scramble: ${scr}`);
    const basePat = ctx.def.applyAlg(new Alg(scr));

    for (const sol of sols.slice(0, 6)) {
      assert.strictEqual(sol.style, 'bar');
      assert.strictEqual(sol.stepCount, sol.barMoveCount + sol.finishStepCount);

      const fullAlg = [sol.inspection && sol.inspection !== 'none' ? sol.inspection : '', sol.moves]
        .filter(Boolean)
        .join(' ');
      const endPat = fullAlg ? basePat.applyAlg(new Alg(fullAlg)) : basePat;
      const solved = getSolvedBottomLayer(endPat);
      assert.ok(solved && solved.bottom === sol.face, `Scramble "${scr}" -> "${fullAlg}" did not solve ${sol.face} bottom layer!`);
    }
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 3000, `20 color-neutral Bar+Trigger searches took too long: ${elapsedMs.toFixed(1)}ms`);
});

test('AppStore persists layerSolutionStyle, syncMerge merges it, and UI exposes style switches', () => {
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
    assert.strictEqual(store.state.layerSolutionStyle, 'optimal');
    store.setLayerSolutionStyle('bar');
    assert.strictEqual(store.state.layerSolutionStyle, 'bar');
    assert.strictEqual(store.getSettingsPayload().layerSolutionStyle, 'bar');

    const store2 = new AppStore();
    store2.hydrateFromSync({ settings: { layerSolutionStyle: 'bar' } });
    assert.strictEqual(store2.state.layerSolutionStyle, 'bar');

    const { merged } = mergeSyncPayloads(
      {
        updatedAt: 1000,
        settings: { layerSolutionStyle: 'optimal' },
        timestamps: { settings: { layerSolutionStyle: 1000 } }
      },
      {
        updatedAt: 2000,
        settings: { layerSolutionStyle: 'bar' },
        timestamps: { settings: { layerSolutionStyle: 2000 } }
      }
    );
    assert.strictEqual(merged.settings.layerSolutionStyle, 'bar');
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }

  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  assert.ok(html.includes('id="layerStyleOptBtn"'));
  assert.ok(html.includes('id="layerStyleBarBtn"'));
  assert.ok(html.includes('id="solveModalBetterStyleOptBtn"'));
  assert.ok(html.includes('id="solveModalBetterStyleBarBtn"'));
  assert.ok(html.includes('id="layerFMoveNoBtn"'));
  assert.ok(html.includes('id="layerFMoveSledgeBtn"'));
  assert.ok(html.includes('id="layerFMoveAllBtn"'));
  assert.ok(html.includes('id="solveModalBetterFMoveNoBtn"'));
  assert.ok(html.includes('id="solveModalBetterFMoveSledgeBtn"'));
  assert.ok(html.includes('id="solveModalBetterFMoveAllBtn"'));
});

test('countFMoveStats and solver F-move modes (no-f, sledge-only, allow) behave accurately across 20 scrambles', async () => {
  assert.deepStrictEqual(countFMoveStats("F' U F"), { fMoveCount: 2, nonSledgeFCount: 2 });
  assert.deepStrictEqual(countFMoveStats("F' U' F"), { fMoveCount: 2, nonSledgeFCount: 2 });
  assert.deepStrictEqual(countFMoveStats("F' U2 F"), { fMoveCount: 2, nonSledgeFCount: 2 });
  assert.deepStrictEqual(countFMoveStats("F U F'"), { fMoveCount: 2, nonSledgeFCount: 2 });
  assert.deepStrictEqual(countFMoveStats("F2 U' F2"), { fMoveCount: 2, nonSledgeFCount: 2 });
  assert.deepStrictEqual(countFMoveStats("R' F R F'"), { fMoveCount: 2, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("F R' F' R"), { fMoveCount: 2, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("R2 F2"), { fMoveCount: 1, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("F2 R2"), { fMoveCount: 1, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("R2 F2 R2"), { fMoveCount: 1, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("F R U R' U' F'"), { fMoveCount: 2, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("F U R U' R' F'"), { fMoveCount: 2, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("R2 F R F'"), { fMoveCount: 2, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("F R' F' R2"), { fMoveCount: 2, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("R U R' F'"), { fMoveCount: 1, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("F R U' R'"), { fMoveCount: 1, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("R' F R2"), { fMoveCount: 1, nonSledgeFCount: 0 });
  assert.deepStrictEqual(countFMoveStats("U R' F R F' F' U F"), { fMoveCount: 4, nonSledgeFCount: 2 });
  assert.deepStrictEqual(countFMoveStats("R U2 R' U R U' R'"), { fMoveCount: 0, nonSledgeFCount: 0 });

  // Bar+Trigger uses F R' F' R2 / R2 F R F' as 1 conceptual step in sledge-only (Alg F) mode
  const hedgeR2Sols = await findBarTriggerLayerSolutions("z2 y2 R2 F R F'", ['white'], { fMoveMode: 'sledge-only' });
  assert.ok(hedgeR2Sols.length > 0);
  assert.strictEqual(hedgeR2Sols[0].stepCount, 1, `Expected 1 step for F R' F' R2, got ${hedgeR2Sols[0].stepCount} (${hedgeR2Sols[0].moves})`);
  assert.ok(hedgeR2Sols[0].triggersUsed.includes("F R' F' R2"), `Expected "F R' F' R2" in [${hedgeR2Sols[0].triggersUsed.join(', ')}]`);

  // Optimal solver treats R2 F2 as alg-friendly (nonSledgeFCount: 0) with zero penalty
  const r2f2Opt = await findLayerSolutions("z2 y2 F2 R2", ['white'], 5, { fMoveMode: 'sledge-only' });
  assert.ok(r2f2Opt.length > 0);
  const r2f2Match = r2f2Opt.find(s => s.moves === 'R2 F2');
  assert.ok(r2f2Match, 'Expected R2 F2 solution to be returned');
  assert.strictEqual(r2f2Match.nonSledgeFCount, 0);
  assert.strictEqual(r2f2Opt[0].moveCount, 2);

  const ctx = await getSolverContext();
  const scrambles = [
    "R U R' U' F' U F",
    "U R2 F' R U2 R' U F'",
    "F2 U' R U2 F' R U'",
    "R' F R2 U' R' U F2 U2",
    "U2 F R U' R' U' F2",
    "R2 U2 R' F R F' U",
    "F U R U' R' F' U2 R'",
    "U' R' U2 R U F' U2 F",
    "R U2 R2 F R F' U2 R",
    "F2 R U R' U' F2 U'",
    "R' U' F R' F' R U R'",
    "U R U R' F' U' F U",
    "F' U2 R U' R' U2 F",
    "R2 U' F2 U R2 U' F2",
    "U2 R' F R2 U' R2 F' R",
    "F U' R2 U F' R2 U2",
    "R U' R' F' U2 F R U",
    "U F2 R' F' R U2 R'",
    "R' U2 R2 U' R2 U' R'",
    "F R U R' U' R U R' U' F'"
  ];

  const t0 = performance.now();
  for (const scr of scrambles) {
    const noFSols = await findBarTriggerLayerSolutions(scr, ['white', 'yellow', 'green', 'blue', 'red', 'orange'], { fMoveMode: 'no-f' });
    assert.ok(noFSols.length > 0, `No-F Bar+Trigger failed to find solution for "${scr}"`);
    const basePat = ctx.def.applyAlg(new Alg(scr));
    for (const sol of noFSols.slice(0, 5)) {
      assert.strictEqual(sol.fMoveCount, 0, `Expected fMoveCount=0 in no-f mode, got "${sol.moves}"`);
      assert.ok(!/\bF/.test(sol.moves), `Unexpected F move in no-f solution: "${sol.moves}"`);
      const fullAlg = [sol.inspection && sol.inspection !== 'none' ? sol.inspection : '', sol.moves].filter(Boolean).join(' ');
      const endPat = fullAlg ? basePat.applyAlg(new Alg(fullAlg)) : basePat;
      const solved = getSolvedBottomLayer(endPat);
      assert.ok(solved && solved.bottom === sol.face, `No-F Bar+Trigger "${fullAlg}" did not solve ${sol.face} bottom layer for "${scr}"`);
    }

    const sledgeSols = await findBarTriggerLayerSolutions(scr, ['white', 'yellow', 'green', 'blue', 'red', 'orange'], { fMoveMode: 'sledge-only' });
    assert.ok(sledgeSols.length > 0);
    for (const ch of sledgeSols[0].finishChunks || []) {
      assert.ok(!['fpupf', 'fpUf', 'fpU2f'].includes(ch.id), `Unexpected standalone F trigger "${ch.moves}" in sledge-only mode`);
    }
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 3500, `No-F + Sledge-only 20-scramble suite too slow: ${elapsedMs.toFixed(1)}ms`);

  // Optimal solver ranks a fingertrick-friendly 4-move <R, U> ahead of 3-move awkward F' U F on a Bar-intact scramble
  // Setup: F' U F + U (from z2 y2): without F-avoidance, 3-move F' U' F wins; with no-f/sledge-only, <R, U> wins!
  const fVsRuSetup = "z2 y2 R' U' R U2 R U' R'"; // inverse of R U R' U2 R' U R — actually test "z2 y2 F' U F R U R' U'"
  const optAllow = await findLayerSolutions("z2 y2 F' U' F U'", ['white'], 5, { fMoveMode: 'allow' });
  const optSledge = await findLayerSolutions("z2 y2 F' U' F U'", ['white'], 5, { fMoveMode: 'sledge-only' });
  const optNoF = await findLayerSolutions("z2 y2 F' U' F U'", ['white'], 5, { fMoveMode: 'no-f' });
  assert.ok(optAllow.length > 0 && optSledge.length > 0 && optNoF.length > 0);
  assert.strictEqual(optSledge[0].nonSledgeFCount, 0, `Expected sledge-only top Optimal option to avoid standalone F, got "${optSledge[0].moves}"`);
  assert.strictEqual(optNoF[0].fMoveCount, 0, `Expected no-f top Optimal option to have 0 F moves, got "${optNoF[0].moves}"`);
  void fVsRuSetup;

  // AppStore persists layerFMoveMode (default 'sledge-only') and syncMerge merges it
  const ls = createMemoryStorage();
  const prevStorage = globalThis.localStorage;
  const prevDoc = globalThis.document;
  globalThis.localStorage = ls;
  globalThis.document = { cookie: '', documentElement: { style: { setProperty() {} }, dataset: {} } };
  try {
    const store = new AppStore();
    assert.strictEqual(store.state.layerFMoveMode, 'sledge-only');
    store.setLayerFMoveMode('no-f');
    assert.strictEqual(store.state.layerFMoveMode, 'no-f');
    assert.strictEqual(store.getSettingsPayload().layerFMoveMode, 'no-f');

    const store2 = new AppStore();
    store2.hydrateFromSync({ settings: { layerFMoveMode: 'allow' } });
    assert.strictEqual(store2.state.layerFMoveMode, 'allow');

    const { merged } = mergeSyncPayloads(
      { updatedAt: 1000, settings: { layerFMoveMode: 'allow' }, timestamps: { settings: { layerFMoveMode: 1000 } } },
      { updatedAt: 2000, settings: { layerFMoveMode: 'no-f' }, timestamps: { settings: { layerFMoveMode: 2000 } } }
    );
    assert.strictEqual(merged.settings.layerFMoveMode, 'no-f');
  } finally {
    if (prevStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevStorage;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
