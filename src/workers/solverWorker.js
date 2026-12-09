// Dedicated Web Worker for heavy BFS pruning tables & phase solvers (crossSolver + layerSolver)
import { findCrossSolutions } from '../crossSolver.js';
import { findLayerSolutions, findFaceSolutions } from '../layerSolver.js';

const SOLVERS = {
  findCrossSolutions,
  findLayerSolutions,
  findFaceSolutions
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
