// 3x3x3 CFOP Aggregate Averages, 2-Look LL Mappings & OLL/PLL Case Performance Statistics

import {
  getSolveTime,
  computeMedian,
  computeTrimmedMean,
  computeMedianFloat,
  computeTrimmedMeanFloat,
  minOf,
  maxOf
} from './services/solveStats.js';

let _ensureSolveCfop = null;

export function registerEnsureSolveCfop(fn) {
  _ensureSolveCfop = typeof fn === "function" ? fn : null;
}

function getCfopAnalysis(solve, options) {
  const ensureFn = typeof options?.ensureSolveFn === "function"
    ? options.ensureSolveFn
    : _ensureSolveCfop;
  return ensureFn ? ensureFn(solve, options) : (solve?.cfop || null);
}

// Compute aggregate CFOP averages across a slice of solves (e.g. current pagination page / last X solves or entire session)
export function computeCfopAverages(solves = [], options = {}) {
  const validSolves = solves.filter(s => s && s.penalty !== "DNF" && s.penalty !== -1);
  for (const s of validSolves) {
    getCfopAnalysis(s, options);
  }

  const avgOf = (vals) => {
    const clean = vals.filter(v => typeof v === "number" && Number.isFinite(v));
    if (clean.length === 0) return null;
    return Math.round(clean.reduce((a, b) => a + b, 0) / clean.length);
  };

  const avgFloat = (vals, decimals = 1) => {
    const clean = vals.filter(v => typeof v === "number" && Number.isFinite(v));
    if (clean.length === 0) return null;
    return Number((clean.reduce((a, b) => a + b, 0) / clean.length).toFixed(decimals));
  };

  const totalTimes = validSolves.map(s => getSolveTime(s));

  const crossVals = [];
  const f2l1Vals = [];
  const f2l2Vals = [];
  const f2l3Vals = [];
  const f2l4Vals = [];
  const f2lTotalVals = [];
  const ollVals = [];
  const pllVals = [];
  const aufVals = [];
  const pauseCountVals = [];
  const pauseMsVals = [];
  const cubeVals = [];
  const inspectionVals = [];
  const pickupVals = [];
  const putdownVals = [];

  let cfopSolveCount = 0;

  for (const s of validSolves) {
    const cubeMsVal = (typeof s.cubeMs === "number" && Number.isFinite(s.cubeMs))
      ? s.cubeMs
      : ((Array.isArray(s.moves) && s.moves.length > 0 && Number.isFinite(s.rawMs ?? s.ms)) ? (s.rawMs ?? s.ms) : null);
    if (cubeMsVal != null) cubeVals.push(cubeMsVal);
    if (typeof s.inspectionMs === "number" && Number.isFinite(s.inspectionMs)) inspectionVals.push(s.inspectionMs);
    if (typeof s.pickupMs === "number" && Number.isFinite(s.pickupMs)) pickupVals.push(s.pickupMs);
    if (typeof s.putdownMs === "number" && Number.isFinite(s.putdownMs)) putdownVals.push(s.putdownMs);
    const cfop = s.cfop;
    if (!cfop) continue;
    cfopSolveCount++;
    const sp = cfop.splits || {};
    if (sp.cross != null) crossVals.push(sp.cross);
    if (sp.f2l1 != null) f2l1Vals.push(sp.f2l1);
    if (sp.f2l2 != null) f2l2Vals.push(sp.f2l2);
    if (sp.f2l3 != null) f2l3Vals.push(sp.f2l3);
    if (sp.f2l4 != null) f2l4Vals.push(sp.f2l4);
    if (sp.f2lTotal != null) f2lTotalVals.push(sp.f2lTotal);
    if (sp.oll != null) ollVals.push(sp.oll);
    if (sp.pll != null) pllVals.push(sp.pll);
    if (sp.auf != null) aufVals.push(sp.auf);
    if (cfop.pauses) {
      pauseCountVals.push(cfop.pauses.totalCount);
      pauseMsVals.push(cfop.pauses.totalMs);
    }
  }

  return {
    solveCount: validSolves.length,
    cfopSolveCount,
    totalMs: avgOf(totalTimes),
    cubeMs: avgOf(cubeVals),
    inspectionMs: avgOf(inspectionVals),
    pickupMs: avgOf(pickupVals),
    putdownMs: avgOf(putdownVals),
    cross: avgOf(crossVals),
    f2l1: avgOf(f2l1Vals),
    f2l2: avgOf(f2l2Vals),
    f2l3: avgOf(f2l3Vals),
    f2l4: avgOf(f2l4Vals),
    f2lTotal: avgOf(f2lTotalVals),
    oll: avgOf(ollVals),
    pll: avgOf(pllVals),
    auf: avgOf(aufVals),
    avgPauseCount: avgFloat(pauseCountVals, 1),
    avgPauseMs: avgOf(pauseMsVals),
    median: {
      totalMs: computeMedian(totalTimes),
      cubeMs: computeMedian(cubeVals),
      inspectionMs: computeMedian(inspectionVals),
      pickupMs: computeMedian(pickupVals),
      putdownMs: computeMedian(putdownVals),
      cross: computeMedian(crossVals),
      f2l1: computeMedian(f2l1Vals),
      f2l2: computeMedian(f2l2Vals),
      f2l3: computeMedian(f2l3Vals),
      f2l4: computeMedian(f2l4Vals),
      f2lTotal: computeMedian(f2lTotalVals),
      oll: computeMedian(ollVals),
      pll: computeMedian(pllVals),
      auf: computeMedian(aufVals),
      pauseCount: computeMedianFloat(pauseCountVals, 1),
      pauseMs: computeMedian(pauseMsVals)
    },
    trimMean: {
      totalMs: computeTrimmedMean(totalTimes, 0.10),
      cubeMs: computeTrimmedMean(cubeVals, 0.10),
      inspectionMs: computeTrimmedMean(inspectionVals, 0.10),
      pickupMs: computeTrimmedMean(pickupVals, 0.10),
      putdownMs: computeTrimmedMean(putdownVals, 0.10),
      cross: computeTrimmedMean(crossVals, 0.10),
      f2l1: computeTrimmedMean(f2l1Vals, 0.10),
      f2l2: computeTrimmedMean(f2l2Vals, 0.10),
      f2l3: computeTrimmedMean(f2l3Vals, 0.10),
      f2l4: computeTrimmedMean(f2l4Vals, 0.10),
      f2lTotal: computeTrimmedMean(f2lTotalVals, 0.10),
      oll: computeTrimmedMean(ollVals, 0.10),
      pll: computeTrimmedMean(pllVals, 0.10),
      auf: computeTrimmedMean(aufVals, 0.10),
      pauseCount: computeTrimmedMeanFloat(pauseCountVals, 1, 0.10),
      pauseMs: computeTrimmedMean(pauseMsVals, 0.10)
    }
  };
}

const TWO_LOOK_OLL_OCLL_IDS = new Set(["oll-21", "oll-22", "oll-23", "oll-24", "oll-25", "oll-26", "oll-27"]);
const TWO_LOOK_OLL_DOT_IDS = new Set(["oll-01", "oll-02", "oll-03", "oll-04", "oll-17", "oll-18", "oll-19", "oll-20"]);
const TWO_LOOK_OLL_LINE_IDS = new Set([
  "oll-13", "oll-14", "oll-15", "oll-16",
  "oll-33", "oll-34", "oll-39", "oll-40",
  "oll-45", "oll-46", "oll-51", "oll-52",
  "oll-55", "oll-56", "oll-57"
]);

const TWO_LOOK_PLL_EPLL_IDS = new Set(["Ua", "Ub", "H", "Z"]);
const TWO_LOOK_PLL_ADJ_IDS = new Set(["Aa", "Ab", "F", "Ga", "Gb", "Gc", "Gd", "Ja", "Jb", "Ra", "Rb", "T"]);
const TWO_LOOK_PLL_DIAG_IDS = new Set(["E", "Na", "Nb", "V", "Y"]);

export function mapOllCaseTo2Look(ollCase) {
  if (!ollCase || !ollCase.id) return ollCase;
  const rawId = String(ollCase.id).toLowerCase();
  const match = rawId.match(/^oll-(\d+)$/);
  const normId = match ? `oll-${match[1].padStart(2, "0")}` : rawId;

  if (TWO_LOOK_OLL_OCLL_IDS.has(normId)) {
    return {
      ...ollCase,
      id: normId,
      svgCaseId: normId
    };
  }
  if (TWO_LOOK_OLL_DOT_IDS.has(normId)) {
    return {
      ...ollCase,
      id: "2look-oll-dot",
      shortName: "EO: Dot",
      name: "2-Look EO: Dot (0 edges)",
      group: "2-Look EO",
      svgCaseId: "oll-01"
    };
  }
  if (TWO_LOOK_OLL_LINE_IDS.has(normId)) {
    return {
      ...ollCase,
      id: "2look-oll-line",
      shortName: "EO: Line",
      name: "2-Look EO: Line (2 opp edges)",
      group: "2-Look EO",
      svgCaseId: "oll-45"
    };
  }
  return {
    ...ollCase,
    id: "2look-oll-lshape",
    shortName: "EO: L-Shape",
    name: "2-Look EO: L-Shape (2 adj edges)",
    group: "2-Look EO",
    svgCaseId: "oll-44"
  };
}

export function mapPllCaseTo2Look(pllCase) {
  if (!pllCase || !pllCase.id) return pllCase;
  const id = String(pllCase.id);
  if (TWO_LOOK_PLL_EPLL_IDS.has(id)) {
    return {
      ...pllCase,
      id,
      svgCaseId: id
    };
  }
  if (TWO_LOOK_PLL_DIAG_IDS.has(id)) {
    return {
      ...pllCase,
      id: "2look-pll-diag",
      shortName: "Diag Corners",
      name: "2-Look CPLL: Diagonal Swap",
      group: "2-Look CPLL",
      svgCaseId: "Y"
    };
  }
  if (TWO_LOOK_PLL_ADJ_IDS.has(id) || pllCase.group === "Adjacent Corner Swap" || pllCase.group === "G-Permutation") {
    return {
      ...pllCase,
      id: "2look-pll-adj",
      shortName: "Adj Corners",
      name: "2-Look CPLL: Adjacent Swap",
      group: "2-Look CPLL",
      svgCaseId: "T"
    };
  }
  return {
    ...pllCase,
    id: "2look-pll-diag",
    shortName: "Diag Corners",
    name: "2-Look CPLL: Diagonal Swap",
    group: "2-Look CPLL",
    svgCaseId: "Y"
  };
}

// Aggregate per-case OLL and PLL statistics (times and pauses per case) across solves
export function computeOllPllCaseStats(solves = [], options = {}) {
  const validSolves = solves.filter(s => s && s.penalty !== "DNF" && s.penalty !== -1);
  const legacyLlMode = options?.llAnalyticsMode === "2look" ? "2look" : "full";
  const ollMode = options?.ollMode ? (options.ollMode === "2look" ? "2look" : "full") : legacyLlMode;
  const pllMode = options?.pllMode ? (options.pllMode === "2look" ? "2look" : "full") : legacyLlMode;
  const ollMap = new Map();
  const pllMap = new Map();

  for (const s of validSolves) {
    const cfop = getCfopAnalysis(s, options);
    if (!cfop) continue;

    if (cfop.ollCase && cfop.ollCase.id && cfop.ollCase.id !== "OLL Skip") {
      const rawOc = cfop.ollCase;
      if (typeof rawOc.ms === "number" && rawOc.ms > 0) {
        const oc = ollMode === "2look" ? mapOllCaseTo2Look(rawOc) : rawOc;
        if (!ollMap.has(oc.id)) {
          ollMap.set(oc.id, {
            id: oc.id,
            svgCaseId: oc.svgCaseId || oc.id,
            name: oc.name || oc.id,
            shortName: oc.shortName || oc.id,
            group: oc.group || "OLL",
            times: [],
            pauseCounts: [],
            pauseMsList: [],
            recogMsList: [],
            execMsList: [],
            moveCounts: []
          });
        }
        const entry = ollMap.get(oc.id);
        entry.times.push(rawOc.ms);
        if (typeof rawOc.pauseCount === "number") entry.pauseCounts.push(rawOc.pauseCount);
        if (typeof rawOc.pauseMs === "number") entry.pauseMsList.push(rawOc.pauseMs);
        if (typeof rawOc.recogMs === "number") entry.recogMsList.push(rawOc.recogMs);
        if (typeof rawOc.execMs === "number") entry.execMsList.push(rawOc.execMs);
        if (typeof rawOc.moveCount === "number") entry.moveCounts.push(rawOc.moveCount);
      }
    }

    if (cfop.pllCase && cfop.pllCase.id && cfop.pllCase.id !== "PLL Skip") {
      const rawPc = cfop.pllCase;
      if (typeof rawPc.ms === "number" && rawPc.ms > 0) {
        const pc = pllMode === "2look" ? mapPllCaseTo2Look(rawPc) : rawPc;
        if (!pllMap.has(pc.id)) {
          pllMap.set(pc.id, {
            id: pc.id,
            svgCaseId: pc.svgCaseId || pc.id,
            name: pc.name || pc.id,
            shortName: pc.shortName || pc.id,
            group: pc.group || "PLL",
            times: [],
            pauseCounts: [],
            pauseMsList: [],
            recogMsList: [],
            execMsList: [],
            moveCounts: []
          });
        }
        const entry = pllMap.get(pc.id);
        entry.times.push(rawPc.ms);
        if (typeof rawPc.pauseCount === "number") entry.pauseCounts.push(rawPc.pauseCount);
        if (typeof rawPc.pauseMs === "number") entry.pauseMsList.push(rawPc.pauseMs);
        if (typeof rawPc.recogMs === "number") entry.recogMsList.push(rawPc.recogMs);
        if (typeof rawPc.execMs === "number") entry.execMsList.push(rawPc.execMs);
        if (typeof rawPc.moveCount === "number") entry.moveCounts.push(rawPc.moveCount);
      }
    }
  }

  const summarizeGroup = (map) => {
    const list = [];
    for (const entry of map.values()) {
      const count = entry.times.length;
      if (count === 0) continue;
      const best = minOf(entry.times);
      const worst = maxOf(entry.times);
      const avgMs = Math.round(entry.times.reduce((a, b) => a + b, 0) / count);
      const medianMs = computeMedian(entry.times);
      const trimMeanMs = computeTrimmedMean(entry.times, 0.10);
      const avgPauseCount = entry.pauseCounts.length
        ? Number((entry.pauseCounts.reduce((a, b) => a + b, 0) / entry.pauseCounts.length).toFixed(1))
        : 0;
      const avgPauseMs = entry.pauseMsList.length
        ? Math.round(entry.pauseMsList.reduce((a, b) => a + b, 0) / entry.pauseMsList.length)
        : 0;
      const avgRecogMs = entry.recogMsList.length
        ? Math.round(entry.recogMsList.reduce((a, b) => a + b, 0) / entry.recogMsList.length)
        : 0;
      const avgExecMs = entry.execMsList.length
        ? Math.round(entry.execMsList.reduce((a, b) => a + b, 0) / entry.execMsList.length)
        : Math.max(0, avgMs - avgRecogMs);
      const avgMoves = entry.moveCounts.length
        ? Number((entry.moveCounts.reduce((a, b) => a + b, 0) / entry.moveCounts.length).toFixed(1))
        : 0;
      const medianPauseCount = computeMedianFloat(entry.pauseCounts, 1) ?? 0;
      const trimPauseCount = computeTrimmedMeanFloat(entry.pauseCounts, 1, 0.10) ?? 0;
      const medianPauseMs = computeMedian(entry.pauseMsList) ?? 0;
      const trimPauseMs = computeTrimmedMean(entry.pauseMsList, 0.10) ?? 0;
      const medianRecogMs = computeMedian(entry.recogMsList) ?? 0;
      const trimRecogMs = computeTrimmedMean(entry.recogMsList, 0.10) ?? 0;
      const medianExecMs = computeMedian(entry.execMsList) ?? Math.max(0, (medianMs ?? 0) - medianRecogMs);
      const trimExecMs = computeTrimmedMean(entry.execMsList, 0.10) ?? Math.max(0, (trimMeanMs ?? 0) - trimRecogMs);
      const medianMoves = computeMedianFloat(entry.moveCounts, 1) ?? 0;
      const trimMoves = computeTrimmedMeanFloat(entry.moveCounts, 1, 0.10) ?? 0;

      list.push({
        id: entry.id,
        svgCaseId: entry.svgCaseId || entry.id,
        name: entry.name,
        shortName: entry.shortName,
        group: entry.group,
        attempts: count,
        count,
        avgMs,
        medianMs,
        trimMeanMs,
        bestMs: best,
        worstMs: worst,
        avgPauseCount,
        avgPauseMs,
        avgRecogMs,
        avgExecMs,
        avgMoves,
        medianPauseCount,
        trimPauseCount,
        medianPauseMs,
        trimPauseMs,
        medianRecogMs,
        trimRecogMs,
        medianExecMs,
        trimExecMs,
        medianMoves,
        trimMoves
      });
    }
    // Default sort: slowest median time first (then trimMean, then mean) so user immediately sees where to improve
    list.sort((a, b) => (b.medianMs ?? 0) - (a.medianMs ?? 0) || (b.trimMeanMs ?? 0) - (a.trimMeanMs ?? 0) || b.avgMs - a.avgMs || b.avgPauseMs - a.avgPauseMs);
    return list;
  };

  return {
    ollCases: summarizeGroup(ollMap),
    pllCases: summarizeGroup(pllMap)
  };
}
