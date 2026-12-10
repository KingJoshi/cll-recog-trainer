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
import { getSolverContext, getSolvedBottomLayer } from '../src/layerSolver.js';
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
  const { allTable, ruTable } = await getBarTriggerTables(ctx);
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
          const entryRu = ruTable[extracted.stateIdx];
          assert.ok(entryAll, `Missing allTable entry at ${extracted.stateIdx}`);
          assert.ok(entryRu, `Missing ruTable entry at ${extracted.stateIdx}`);

          for (const entry of [entryAll, entryRu]) {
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
  const verifySingleTriggerCase = async (inverseSetupOnWhiteBottom, expectedTriggerLabel) => {
    const sols = await findBarTriggerLayerSolutions(inverseSetupOnWhiteBottom, ['white']);
    assert.ok(sols.length > 0, `Expected Bar+Trigger solution for "${inverseSetupOnWhiteBottom}"`);
    const top = sols[0];
    assert.strictEqual(top.barMoveCount, 0, 'Existing Left Bar should be kept in 0 moves');
    assert.strictEqual(top.stepCount, 1, `Expected 1 trigger step for "${inverseSetupOnWhiteBottom}", got ${top.stepCount} (${top.moves})`);
    assert.ok(top.triggersUsed.includes(expectedTriggerLabel), `Expected "${expectedTriggerLabel}" in [${top.triggersUsed.join(', ')}]`);
  };

  // Setup inverses from White-bottom solved state (use z2 y2 prefix then inverse of trigger):
  await verifySingleTriggerCase("z2 y2 R U' R'", "R U R'");
  await verifySingleTriggerCase("z2 y2 F' U F", "F' U' F");

  // Multi-step cases where Sledge (R' F R F') and Hedge (F R' F' R) beat pure <R, U>
  const sledgeSetup = "z2 y2 R' U R F R' F' R"; // inverse of Sledge + R' U' R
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
});
