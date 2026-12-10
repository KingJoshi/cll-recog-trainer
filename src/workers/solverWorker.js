// Dedicated Web Worker for heavy BFS pruning tables, phase solvers & solve re-analysis
import { findCrossSolutions } from '../crossSolver.js';
import { findLayerSolutions, findFaceSolutions } from '../layerSolver.js';
import { findBarTriggerLayerSolutions } from '../barLayerSolver.js';
import { reanalyzeCfopSolves } from '../cfopAnalyzer.js';
import { reanalyzeTwoByTwoSolves } from '../twoByTwoAnalyzer.js';

const SOLVERS = {
  findCrossSolutions,
  findLayerSolutions,
  findFaceSolutions,
  findBarTriggerLayerSolutions,
  async reanalyzeCfopSolves(solves = [], options = {}) {
    const res = await reanalyzeCfopSolves(solves, options);
    return {
      updated: Number(res?.updated || 0),
      patches: solves.map((sv, index) => ({ index, cfop: sv?.cfop || null }))
    };
  },
  async reanalyzeTwoByTwoSolves(solves = [], options = {}) {
    const res = await reanalyzeTwoByTwoSolves(solves, options);
    return {
      updated: Number(res?.updated || 0),
      patches: solves.map((sv, index) => ({ index, twoByTwo: sv?.twoByTwo || null }))
    };
  }
};

self.onmessage = async (ev) => {
  const { id, fn, args = [] } = ev?.data || {};
  try {
    const handler = SOLVERS[fn];
    if (typeof handler !== "function") {
      throw new Error(`Unknown solver function: ${String(fn)}`);
    }
    const result = await handler(...args);
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || String(err) });
  }
};
