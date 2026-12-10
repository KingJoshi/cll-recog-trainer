// Async Web Worker client for crossSolver, layerSolver, & bulk re-analysis with seamless main-thread fallback

let workerInstance = null;
let workerDisabled = false;
let customWorkerFactory = null;
let nextReqId = 1;
const pendingReqs = new Map();

export function isSolverWorkerSupported() {
  if (workerDisabled) return false;
  if (typeof customWorkerFactory === "function") return true;
  return typeof Worker !== "undefined" && typeof window !== "undefined";
}

export function __setSolverWorkerFactoryForTest(factory) {
  customWorkerFactory = typeof factory === "function" ? factory : null;
}

export function terminateSolverWorker() {
  if (workerInstance) {
    try {
      workerInstance.onmessage = null;
      workerInstance.onerror = null;
      workerInstance.terminate?.();
    } catch {}
    workerInstance = null;
  }
  workerDisabled = false;
  pendingReqs.clear();
}

function serializeSolveForWorker(sv) {
  if (!sv || typeof sv !== "object") return sv;
  return {
    uid: sv.uid,
    id: sv.id,
    ms: sv.ms,
    rawMs: sv.rawMs,
    cubeMs: sv.cubeMs,
    penalty: sv.penalty,
    puzzle: sv.puzzle,
    target: sv.target,
    scramble: sv.scramble,
    at: sv.at,
    moves: Array.isArray(sv.moves)
      ? sv.moves.map(m => (m && typeof m === "object" ? { move: m.move, t: m.t, split: m.split, hwFace: m.hwFace } : m))
      : [],
    cfop: sv.cfop ?? null,
    twoByTwo: sv.twoByTwo ?? null
  };
}

async function runDirectFallback(fn, args, directSolves = null) {
  if (fn === "findCrossSolutions") {
    const { findCrossSolutions } = await import("../crossSolver.js");
    return findCrossSolutions(...args);
  }
  if (fn === "reanalyzeCfopSolves") {
    const { reanalyzeCfopSolves } = await import("../cfopAnalyzer.js");
    return reanalyzeCfopSolves(directSolves || args[0], args[1]);
  }
  if (fn === "reanalyzeTwoByTwoSolves") {
    const { reanalyzeTwoByTwoSolves } = await import("../twoByTwoAnalyzer.js");
    return reanalyzeTwoByTwoSolves(directSolves || args[0], args[1]);
  }
  if (fn === "findBarTriggerLayerSolutions") {
    const { findBarTriggerLayerSolutions } = await import("../barLayerSolver.js");
    return findBarTriggerLayerSolutions(...args);
  }
  const { findLayerSolutions, findFaceSolutions } = await import("../layerSolver.js");
  if (fn === "findFaceSolutions") {
    return findFaceSolutions(...args);
  }
  return findLayerSolutions(...args);
}

function failWorkerAndFallback() {
  workerDisabled = true;
  if (workerInstance) {
    try {
      workerInstance.onmessage = null;
      workerInstance.onerror = null;
      workerInstance.terminate?.();
    } catch {}
    workerInstance = null;
  }
  const pending = Array.from(pendingReqs.values());
  pendingReqs.clear();
  for (const entry of pending) {
    runDirectFallback(entry.fn, entry.args, entry.directSolves).then(entry.resolve, entry.reject);
  }
}

function ensureWorker() {
  if (workerInstance) return workerInstance;
  if (!isSolverWorkerSupported()) return null;
  try {
    const w = customWorkerFactory
      ? customWorkerFactory()
      : new Worker(new URL("./solverWorker.js", import.meta.url), { type: "module" });
    if (!w) {
      workerDisabled = true;
      return null;
    }
    w.onmessage = (ev) => {
      const { id, ok, result, error } = ev?.data || {};
      const entry = pendingReqs.get(id);
      if (!entry) return;
      pendingReqs.delete(id);
      if (ok) entry.resolve(result);
      else entry.reject(new Error(error || "Solver worker execution error"));
    };
    w.onerror = () => {
      failWorkerAndFallback();
    };
    workerInstance = w;
    return w;
  } catch {
    workerDisabled = true;
    return null;
  }
}

function callSolver(fn, args, { directSolves = null } = {}) {
  const w = ensureWorker();
  if (!w) {
    return runDirectFallback(fn, args, directSolves);
  }
  const id = nextReqId++;
  return new Promise((resolve, reject) => {
    pendingReqs.set(id, { fn, args, directSolves, resolve, reject });
    try {
      w.postMessage({ id, fn, args });
    } catch {
      pendingReqs.delete(id);
      failWorkerAndFallback();
      runDirectFallback(fn, args, directSolves).then(resolve, reject);
    }
  });
}

export function findCrossSolutionsAsync(...args) {
  return callSolver("findCrossSolutions", args);
}

export function findLayerSolutionsAsync(...args) {
  return callSolver("findLayerSolutions", args);
}

export function findFaceSolutionsAsync(...args) {
  return callSolver("findFaceSolutions", args);
}

export function findBarTriggerLayerSolutionsAsync(...args) {
  return callSolver("findBarTriggerLayerSolutions", args);
}

export async function reanalyzeCfopSolvesAsync(solves = [], options = {}) {
  const list = Array.isArray(solves) ? solves : [];
  if (list.length === 0) return { updated: 0 };
  if (!isSolverWorkerSupported()) {
    const { reanalyzeCfopSolves } = await import("../cfopAnalyzer.js");
    return reanalyzeCfopSolves(list, options);
  }
  const dtos = list.map(serializeSolveForWorker);
  const res = await callSolver("reanalyzeCfopSolves", [dtos, options], { directSolves: list });
  if (Array.isArray(res?.patches)) {
    for (const p of res.patches) {
      if (list[p.index] && p.cfop) list[p.index].cfop = p.cfop;
    }
  }
  return { updated: Number(res?.updated || 0) };
}

export async function reanalyzeTwoByTwoSolvesAsync(solves = [], options = {}) {
  const list = Array.isArray(solves) ? solves : [];
  if (list.length === 0) return { updated: 0 };
  if (!isSolverWorkerSupported()) {
    const { reanalyzeTwoByTwoSolves } = await import("../twoByTwoAnalyzer.js");
    return reanalyzeTwoByTwoSolves(list, options);
  }
  const dtos = list.map(serializeSolveForWorker);
  const res = await callSolver("reanalyzeTwoByTwoSolves", [dtos, options], { directSolves: list });
  if (Array.isArray(res?.patches)) {
    for (const p of res.patches) {
      if (list[p.index] && p.twoByTwo) list[p.index].twoByTwo = p.twoByTwo;
    }
  }
  return { updated: Number(res?.updated || 0) };
}
