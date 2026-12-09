// Async Web Worker client for crossSolver & layerSolver with seamless main-thread fallback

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

async function runDirectFallback(fn, args) {
  if (fn === "findCrossSolutions") {
    const { findCrossSolutions } = await import("../crossSolver.js");
    return findCrossSolutions(...args);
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
    runDirectFallback(entry.fn, entry.args).then(entry.resolve, entry.reject);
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

function callSolver(fn, args) {
  const w = ensureWorker();
  if (!w) {
    return runDirectFallback(fn, args);
  }
  const id = nextReqId++;
  return new Promise((resolve, reject) => {
    pendingReqs.set(id, { fn, args, resolve, reject });
    try {
      w.postMessage({ id, fn, args });
    } catch {
      pendingReqs.delete(id);
      failWorkerAndFallback();
      runDirectFallback(fn, args).then(resolve, reject);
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
