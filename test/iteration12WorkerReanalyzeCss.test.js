import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  reanalyzeCfopSolvesAsync,
  reanalyzeTwoByTwoSolvesAsync,
  terminateSolverWorker,
  __setSolverWorkerFactoryForTest
} from "../src/workers/solverWorkerClient.js";

test("reanalyzeTwoByTwoSolvesAsync and reanalyzeCfopSolvesAsync fall back cleanly in Node", async () => {
  terminateSolverWorker();
  __setSolverWorkerFactoryForTest(null);

  const twoSolve = {
    puzzle: "222",
    target: "full",
    ms: 2100,
    rawMs: 2100,
    scramble: "R U R'",
    moves: [
      { move: "R", t: 200, split: 200 },
      { move: "U'", t: 400, split: 200 },
      { move: "R'", t: 600, split: 200 }
    ]
  };
  const r2 = await reanalyzeTwoByTwoSolvesAsync([twoSolve], { twoByTwoMethod: "cll" });
  assert.equal(r2.updated, 1);
  assert.ok(twoSolve.twoByTwo);

  const threeSolve = {
    puzzle: "333",
    target: "full",
    ms: 10000,
    rawMs: 10000,
    scramble: "R U R' U'",
    moves: [
      { move: "U", t: 200, split: 200 },
      { move: "R", t: 400, split: 200 },
      { move: "U'", t: 600, split: 200 },
      { move: "R'", t: 800, split: 200 }
    ]
  };
  const r3 = await reanalyzeCfopSolvesAsync([threeSolve], {});
  assert.equal(r3.updated, 1);
  assert.ok(threeSolve.cfop);
});

test("reanalyzeCfopSolvesAsync and reanalyzeTwoByTwoSolvesAsync route through mocked Worker and apply patches in-place", async () => {
  terminateSolverWorker();
  const sent = [];
  let workerRef = null;
  __setSolverWorkerFactoryForTest(() => {
    workerRef = {
      onmessage: null,
      onerror: null,
      postMessage(msg) {
        sent.push(msg);
        queueMicrotask(() => {
          if (msg.fn === "reanalyzeCfopSolves") {
            workerRef.onmessage?.({
              data: { id: msg.id, ok: true, result: { updated: 1, patches: [{ index: 0, cfop: { version: 99, cross: 880 } }] } }
            });
          } else if (msg.fn === "reanalyzeTwoByTwoSolves") {
            workerRef.onmessage?.({
              data: { id: msg.id, ok: true, result: { updated: 1, patches: [{ index: 0, twoByTwo: { version: 99, layerColor: "White" } }] } }
            });
          }
        });
      },
      terminate() {}
    };
    return workerRef;
  });

  try {
    const sv3 = { uid: "a1", ms: 5000, moves: [{ move: "R", t: 100 }] };
    const sv2 = { uid: "b1", ms: 2000, moves: [{ move: "U", t: 100 }] };

    const res3 = await reanalyzeCfopSolvesAsync([sv3], { turnMetric: "htm" });
    assert.equal(res3.updated, 1);
    assert.deepEqual(sv3.cfop, { version: 99, cross: 880 });

    const res2 = await reanalyzeTwoByTwoSolvesAsync([sv2], { twoByTwoMethod: "cll" });
    assert.equal(res2.updated, 1);
    assert.deepEqual(sv2.twoByTwo, { version: 99, layerColor: "White" });

    assert.deepEqual(sent.map(m => m.fn), ["reanalyzeCfopSolves", "reanalyzeTwoByTwoSolves"]);
  } finally {
    terminateSolverWorker();
    __setSolverWorkerFactoryForTest(null);
  }
});

test("pruned legacy CSS selectors remain absent across stylesheets", () => {
  const root = path.resolve(import.meta.dirname, "..");
  const checks = [
    ["src/styles/features/firstLayerExplorer.css", [".flb-dual-svg-row", ".flb-cll-note", ".flb-list-alt-btn", ".flb-quiz-row", ".tut-step-goal", ".tut-mod-row"]],
    ["src/styles/features/bluetooth.css", [".bluetooth-header-btn", ".bt-info-section"]],
    ["src/styles/features/stats.css", [".layer-log-count", ".layer-scramble-cell", ".solve-times-actions", ".cfop-case-breakdown-header"]],
    ["src/styles/features/practice.css", [".verify-message", ".verify-stats", ".stat-partial", ".summary-actions"]],
    ["src/styles/components/forms.css", [".toggle-list", ".switch-track"]],
    ["src/styles/features/settings.css", [".settings-custom-events-box", ".settings-custom-events-head"]],
    ["src/styles/features/header.css", [".overview-header"]],
    ["src/styles/features/replay.css", [".chip-phase-tag"]],
    ["src/styles/features/study.css", [".case-sim-action"]],
    ["src/styles/features/solve.css", [".recent-stats-mode-tag"]]
  ];
  for (const [relPath, deadSelectors] of checks) {
    const css = fs.readFileSync(path.join(root, relPath), "utf8");
    for (const sel of deadSelectors) {
      assert.equal(css.includes(sel), false, `Expected ${sel} pruned from ${relPath}`);
    }
  }
});
