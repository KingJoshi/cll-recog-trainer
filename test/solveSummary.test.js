import test from "node:test";
import assert from "node:assert/strict";
import {
  getSolveSummary, updateSolveSummary, applySolvePenalty, getSolveTime, computeAverageOfN, getBestAverageOfN
} from "../src/services/solveStats.js";

function check(solves) {
  const reverse = [...solves].reverse();
  const summary = getSolveSummary(solves);
  const best = Math.min(...solves.map(getSolveTime));
  assert.equal(summary.bestSingle, Number.isFinite(best) ? best : null);
  for (const n of [5, 12, 100]) {
    assert.equal(summary["curAo" + n], computeAverageOfN(reverse, n));
    assert.equal(summary["bestAo" + n], getBestAverageOfN(reverse, n));
  }
}

test("incremental history equals exhaustive windows for +2, DNF, edits, removal and replacement", () => {
  let seed = 519;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const solves = [];
  check(solves);
  for (let i = 0; i < 260; i++) {
    const rawMs = 1500 + random() % 48000;
    const penalty = i < 8 || random() % 21 === 0 ? "DNF" : random() % 3 === 1 ? "+2" : null;
    solves.push({ rawMs, penalty });
    updateSolveSummary(solves, true);
    check(solves);
  }
  applySolvePenalty(solves[1], "+2");
  updateSolveSummary(solves);
  check(solves);
  solves.splice(8, 3);
  updateSolveSummary(solves);
  check(solves);
  check(structuredClone(solves));
});

test("an append touches only the last 100 solves after warmup", () => {
  const solves = Array.from({ length: 120 }, () => ({ ms: 321 }));
  getSolveSummary(solves);
  Object.defineProperty(solves[0], "ms", { get() { throw new Error("scanned old solve"); } });
  solves.push({ ms: 123 });
  updateSolveSummary(solves, true);
  assert.equal(getSolveSummary(solves).bestSingle, 123);
});
