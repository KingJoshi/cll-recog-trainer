// 2x2x2 Aggregate Averages, CLL Case Statistics & 1st Layer/Face Breakdown Analytics

import { computeMedian, computeTrimmedMean } from './cfopAnalyzer.js';
import {
  getSolveTime,
  computeMedianFloat,
  computeTrimmedMeanFloat,
  minOf,
  maxOf
} from './services/solveStats.js';

let _ensureSolveTwoByTwo = null;

export function registerEnsureSolveTwoByTwo(fn) {
  _ensureSolveTwoByTwo = typeof fn === "function" ? fn : null;
}

function getTwoByTwoAnalysis(solve, options) {
  const ensureFn = typeof options?.ensureSolveFn === "function"
    ? options.ensureSolveFn
    : _ensureSolveTwoByTwo;
  return ensureFn ? ensureFn(solve, options) : (solve?.twoByTwo || null);
}

export function computeTwoByTwoAverages(solves = [], options = {}) {
  const validSolves = solves.filter(s => s && s.penalty !== "DNF" && s.penalty !== -1);
  for (const s of validSolves) {
    getTwoByTwoAnalysis(s, options);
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

  const totalTimes = [];
  const cubeTimes = [];
  const inspectionTimes = [];
  const pickupTimes = [];
  const putdownTimes = [];
  const phaseBuckets = { layer: [], cll: [], eg: [], auf: [], face: [], oll: [], pbl: [] };
  const layerMoveCounts = [];
  const cllMoveCounts = [];
  const egMoveCounts = [];
  const pauseCounts = [];
  const pauseTimes = [];
  let analyzedCount = 0;

  for (const s of validSolves) {
    const timeVal = getSolveTime(s);
    if (timeVal != null && Number.isFinite(timeVal)) totalTimes.push(timeVal);
    const cubeMsVal = (typeof s.cubeMs === "number" && Number.isFinite(s.cubeMs))
      ? s.cubeMs
      : ((Array.isArray(s.moves) && s.moves.length > 0 && Number.isFinite(s.rawMs ?? s.ms)) ? (s.rawMs ?? s.ms) : null);
    if (cubeMsVal != null) cubeTimes.push(cubeMsVal);
    if (typeof s.inspectionMs === "number" && Number.isFinite(s.inspectionMs)) inspectionTimes.push(s.inspectionMs);
    if (typeof s.pickupMs === "number" && Number.isFinite(s.pickupMs)) pickupTimes.push(s.pickupMs);
    if (typeof s.putdownMs === "number" && Number.isFinite(s.putdownMs)) putdownTimes.push(s.putdownMs);

    const two = s.twoByTwo;
    if (!two) continue;
    analyzedCount++;
    const sp = two.splits || {};
    for (const k of Object.keys(phaseBuckets)) {
      if (typeof sp[k] === "number" && Number.isFinite(sp[k])) phaseBuckets[k].push(sp[k]);
    }
    const layerStep = two.steps?.find(st => st.phase === "layer" || st.phase === "face");
    const cllStep = two.steps?.find(st => st.phase === "cll");
    const egStep = two.steps?.find(st => st.phase === "eg1" || st.phase === "eg2");
    if (typeof layerStep?.moveCount === "number") layerMoveCounts.push(layerStep.moveCount);
    if (typeof cllStep?.moveCount === "number") cllMoveCounts.push(cllStep.moveCount);
    if (typeof egStep?.moveCount === "number") egMoveCounts.push(egStep.moveCount);

    if (two.pauses) {
      pauseCounts.push(two.pauses.totalCount || 0);
      pauseTimes.push(two.pauses.totalMs || 0);
    }
  }

  return {
    count: validSolves.length,
    analyzedCount,
    totalMs: avgOf(totalTimes),
    cubeMs: avgOf(cubeTimes),
    inspectionMs: avgOf(inspectionTimes),
    pickupMs: avgOf(pickupTimes),
    putdownMs: avgOf(putdownTimes),
    layer: avgOf(phaseBuckets.layer),
    cll: avgOf(phaseBuckets.cll),
    eg: avgOf(phaseBuckets.eg),
    auf: avgOf(phaseBuckets.auf),
    face: avgOf(phaseBuckets.face),
    oll: avgOf(phaseBuckets.oll),
    pbl: avgOf(phaseBuckets.pbl),
    layerMoves: avgFloat(layerMoveCounts, 1),
    cllMoves: avgFloat(cllMoveCounts, 1),
    egMoves: avgFloat(egMoveCounts, 1),
    avgPauseCount: avgFloat(pauseCounts, 1) ?? 0,
    avgPauseMs: avgOf(pauseTimes) ?? 0,
    median: {
      totalMs: computeMedian(totalTimes),
      cubeMs: computeMedian(cubeTimes),
      inspectionMs: computeMedian(inspectionTimes),
      pickupMs: computeMedian(pickupTimes),
      putdownMs: computeMedian(putdownTimes),
      layer: computeMedian(phaseBuckets.layer),
      cll: computeMedian(phaseBuckets.cll),
      eg: computeMedian(phaseBuckets.eg),
      auf: computeMedian(phaseBuckets.auf),
      face: computeMedian(phaseBuckets.face),
      oll: computeMedian(phaseBuckets.oll),
      pbl: computeMedian(phaseBuckets.pbl),
      layerMoves: computeMedianFloat(layerMoveCounts, 1),
      cllMoves: computeMedianFloat(cllMoveCounts, 1),
      egMoves: computeMedianFloat(egMoveCounts, 1),
      pauseCount: computeMedianFloat(pauseCounts, 1) ?? 0,
      pauseMs: computeMedian(pauseTimes) ?? 0
    },
    trimMean: {
      totalMs: computeTrimmedMean(totalTimes, 0.10),
      cubeMs: computeTrimmedMean(cubeTimes, 0.10),
      inspectionMs: computeTrimmedMean(inspectionTimes, 0.10),
      pickupMs: computeTrimmedMean(pickupTimes, 0.10),
      putdownMs: computeTrimmedMean(putdownTimes, 0.10),
      layer: computeTrimmedMean(phaseBuckets.layer, 0.10),
      cll: computeTrimmedMean(phaseBuckets.cll, 0.10),
      eg: computeTrimmedMean(phaseBuckets.eg, 0.10),
      auf: computeTrimmedMean(phaseBuckets.auf, 0.10),
      face: computeTrimmedMean(phaseBuckets.face, 0.10),
      oll: computeTrimmedMean(phaseBuckets.oll, 0.10),
      pbl: computeTrimmedMean(phaseBuckets.pbl, 0.10),
      layerMoves: computeTrimmedMeanFloat(layerMoveCounts, 1, 0.10),
      cllMoves: computeTrimmedMeanFloat(cllMoveCounts, 1, 0.10),
      egMoves: computeTrimmedMeanFloat(egMoveCounts, 1, 0.10),
      pauseCount: computeTrimmedMeanFloat(pauseCounts, 1, 0.10) ?? 0,
      pauseMs: computeTrimmedMean(pauseTimes, 0.10) ?? 0
    }
  };
}

export function computeCllCaseStats(solves = [], options = {}) {
  const validSolves = solves.filter(s => s && s.penalty !== "DNF" && s.penalty !== -1);
  const map = new Map();

  const recordCase = (caseObj, msVal, pauseCount = 0, pauseMs = 0, recogMs = null, execMs = null, moveCount = null) => {
    if (!caseObj?.id || msVal == null || !Number.isFinite(msVal)) return;
    if (!map.has(caseObj.id)) {
      map.set(caseObj.id, {
        id: caseObj.id,
        svgCaseId: caseObj.svgCaseId || caseObj.id,
        shortName: caseObj.shortName || caseObj.id,
        name: caseObj.name || caseObj.id,
        group: caseObj.group || "CLL",
        isSkip: Boolean(caseObj.isSkip),
        times: [],
        pauseCounts: [],
        pauseMsList: [],
        recogMsList: [],
        execMsList: [],
        movesList: []
      });
    }
    const entry = map.get(caseObj.id);
    entry.times.push(msVal);
    entry.pauseCounts.push(pauseCount);
    entry.pauseMsList.push(pauseMs);
    if (recogMs != null && Number.isFinite(recogMs)) entry.recogMsList.push(recogMs);
    if (execMs != null && Number.isFinite(execMs)) entry.execMsList.push(execMs);
    if (moveCount != null && Number.isFinite(moveCount)) entry.movesList.push(moveCount);
  };

  for (const s of validSolves) {
    if (s.puzzle && s.puzzle !== "222") continue;
    const two = getTwoByTwoAnalysis(s, options);
    if (two?.cllCase && two.cllCase.ms != null) {
      recordCase(
        two.cllCase,
        two.cllCase.ms,
        two.cllCase.pauseCount || 0,
        two.cllCase.pauseMs || 0,
        two.cllCase.recogMs,
        two.cllCase.execMs,
        two.cllCase.moveCount
      );
    }
  }

  const list = [...map.values()].map(entry => {
    const n = entry.times.length;
    const avgMs = Math.round(entry.times.reduce((a, b) => a + b, 0) / n);
    const medianMs = computeMedian(entry.times);
    const trimMeanMs = computeTrimmedMean(entry.times, 0.10);
    const avgPauseCount = Number((entry.pauseCounts.reduce((a, b) => a + b, 0) / n).toFixed(1));
    const avgPauseMs = Math.round(entry.pauseMsList.reduce((a, b) => a + b, 0) / n);
    const avgRecogMs = entry.recogMsList.length > 0
      ? Math.round(entry.recogMsList.reduce((a, b) => a + b, 0) / entry.recogMsList.length)
      : null;
    const avgExecMs = entry.execMsList.length > 0
      ? Math.round(entry.execMsList.reduce((a, b) => a + b, 0) / entry.execMsList.length)
      : null;
    const avgMoves = entry.movesList.length > 0
      ? Number((entry.movesList.reduce((a, b) => a + b, 0) / entry.movesList.length).toFixed(1))
      : null;
    const medianPauseCount = computeMedianFloat(entry.pauseCounts, 1) ?? 0;
    const trimPauseCount = computeTrimmedMeanFloat(entry.pauseCounts, 1, 0.10) ?? 0;
    const medianPauseMs = computeMedian(entry.pauseMsList) ?? 0;
    const trimPauseMs = computeTrimmedMean(entry.pauseMsList, 0.10) ?? 0;
    const medianRecogMs = computeMedian(entry.recogMsList);
    const trimRecogMs = computeTrimmedMean(entry.recogMsList, 0.10);
    const medianExecMs = computeMedian(entry.execMsList);
    const trimExecMs = computeTrimmedMean(entry.execMsList, 0.10);
    const medianMoves = computeMedianFloat(entry.movesList, 1);
    const trimMoves = computeTrimmedMeanFloat(entry.movesList, 1, 0.10);
    return {
      id: entry.id,
      svgCaseId: entry.svgCaseId,
      shortName: entry.shortName,
      name: entry.name,
      group: entry.group,
      isSkip: entry.isSkip,
      attempts: n,
      avgMs,
      medianMs,
      trimMeanMs,
      bestMs: minOf(entry.times),
      worstMs: maxOf(entry.times),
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
    };
  });

  list.sort((a, b) => (b.medianMs - a.medianMs) || ((b.trimMeanMs ?? 0) - (a.trimMeanMs ?? 0)) || (b.avgMs - a.avgMs));
  return list;
}

/**
 * Aggregate 2x2 1st Layer / 1st Face statistics across non-DNF solves,
 * grouped by layer color, plus discrete move-count distribution (outlier-aware).
 */
export function computeFirstLayerStats(solves = [], options = {}) {
  const validSolves = (Array.isArray(solves) ? solves : [])
    .filter(s => s && s.penalty !== "DNF" && s.penalty !== -1);
  const methodPref = ["cll", "auto", "ortega", "eg"].includes(options?.twoByTwoMethod)
    ? options.twoByTwoMethod
    : "cll";
  const phaseLabel = methodPref === "ortega" ? "1st Face" : "1st Layer";

  const allTimes = [];
  const allMoves = [];
  const allTps = [];
  const byColorMap = new Map();
  const byMoveCountMap = new Map();

  for (const s of validSolves) {
    if (s.puzzle && s.puzzle !== "222") continue;
    const two = getTwoByTwoAnalysis(s, options);
    if (!two || !Array.isArray(two.steps)) continue;
    const layerStep = two.steps.find(st => st.phase === "layer" || st.phase === "face");
    if (!layerStep || !(layerStep.ms > 0) || !(layerStep.moveCount > 0)) continue;

    const ms = layerStep.ms;
    const mv = layerStep.moveCount;
    const tps = Number((mv / (ms / 1000)).toFixed(2));
    const color = two.layerColor || layerStep.caseId || "White";

    allTimes.push(ms);
    allMoves.push(mv);
    allTps.push(tps);

    if (!byColorMap.has(color)) {
      byColorMap.set(color, { color, times: [], moves: [], tpsList: [] });
    }
    const cEntry = byColorMap.get(color);
    cEntry.times.push(ms);
    cEntry.moves.push(mv);
    cEntry.tpsList.push(tps);

    const mvKey = Math.round(mv);
    if (!byMoveCountMap.has(mvKey)) byMoveCountMap.set(mvKey, []);
    byMoveCountMap.get(mvKey).push(ms);
  }

  const totalSolves = allTimes.length;
  if (totalSolves === 0) {
    return {
      totalSolves: 0,
      phaseLabel,
      times: [],
      moves: [],
      bestMs: null,
      worstMs: null,
      medianMs: null,
      trimMeanMs: null,
      bestMoves: null,
      worstMoves: null,
      medianMoves: null,
      trimMoves: null,
      medianTps: null,
      trimTps: null,
      byColor: [],
      moveDistribution: []
    };
  }

  const byColor = [...byColorMap.values()].map(c => ({
    color: c.color,
    count: c.times.length,
    sharePct: Math.round((c.times.length / totalSolves) * 100),
    bestMs: minOf(c.times),
    medianMs: computeMedian(c.times),
    trimMeanMs: computeTrimmedMean(c.times, 0.10),
    worstMs: maxOf(c.times),
    bestMoves: minOf(c.moves),
    medianMoves: computeMedianFloat(c.moves, 1),
    trimMoves: computeTrimmedMeanFloat(c.moves, 1, 0.10),
    worstMoves: maxOf(c.moves),
    medianTps: computeMedianFloat(c.tpsList, 2)
  })).sort((a, b) => (b.count - a.count) || ((a.medianMs ?? 0) - (b.medianMs ?? 0)));

  const sortedMoves = [...allMoves].sort((a, b) => a - b);
  const medianMoves = computeMedianFloat(sortedMoves, 1);
  const maxMoves = sortedMoves[sortedMoves.length - 1];
  const minMoves = sortedMoves[0];

  let mainMaxMoves = maxMoves;
  let hasMoveOutliers = false;
  if (sortedMoves.length >= 4) {
    const pct = (arr, p) => {
      const idx = (arr.length - 1) * p;
      const lo = Math.floor(idx);
      const hi = Math.ceil(idx);
      return lo === hi ? arr[lo] : arr[lo] + (arr[hi] - arr[lo]) * (idx - lo);
    };
    const q1 = pct(sortedMoves, 0.25);
    const q3 = pct(sortedMoves, 0.75);
    const fence = Math.floor(Math.max(q3 + 1.5 * Math.max(0, q3 - q1), (medianMoves || 0) * 1.75));
    const inCount = sortedMoves.filter(m => m <= fence).length;
    if (maxMoves > fence && inCount >= 2) {
      mainMaxMoves = fence;
      hasMoveOutliers = true;
    }
  }

  const moveDistribution = [];
  for (let m = Math.round(minMoves); m <= Math.round(mainMaxMoves); m++) {
    const timesForM = byMoveCountMap.get(m) || [];
    moveDistribution.push({
      moves: m,
      movesLabel: `${m}m`,
      count: timesForM.length,
      pct: Math.round((timesForM.length / totalSolves) * 100),
      medianMs: timesForM.length ? computeMedian(timesForM) : null,
      isOutlier: false
    });
  }
  if (hasMoveOutliers) {
    const outlierTimes = [];
    for (const [m, tList] of byMoveCountMap.entries()) {
      if (m > Math.round(mainMaxMoves)) outlierTimes.push(...tList);
    }
    if (outlierTimes.length > 0) {
      moveDistribution.push({
        moves: Math.round(mainMaxMoves) + 1,
        movesLabel: `>${Math.round(mainMaxMoves)}m`,
        count: outlierTimes.length,
        pct: Math.round((outlierTimes.length / totalSolves) * 100),
        medianMs: computeMedian(outlierTimes),
        isOutlier: true
      });
    }
  }

  return {
    totalSolves,
    phaseLabel,
    times: allTimes,
    moves: allMoves,
    bestMs: minOf(allTimes),
    worstMs: allTimes.length > 0 ? maxOf(allTimes) : null,
    medianMs: computeMedian(allTimes),
    trimMeanMs: computeTrimmedMean(allTimes, 0.10),
    bestMoves: minMoves,
    worstMoves: maxMoves,
    medianMoves,
    trimMoves: computeTrimmedMeanFloat(allMoves, 1, 0.10),
    medianTps: computeMedianFloat(allTps, 2),
    trimTps: computeTrimmedMeanFloat(allTps, 2, 0.10),
    byColor,
    moveDistribution
  };
}

export const BAD_FIRST_LAYER_LIMIT_OPTIONS = [10, 25, 50, 100, 0];

/**
 * Collect and rank bad 2x2 1st Layer / 1st Face solves for review & better-option learning.
 * Supports top-N limits (`10, 25, 50, 100, 0=All`), sorting by `moves` or `time`,
 * and hiding reviewed solves (`sv.hideBadFirstLayer === true`).
 */
export function collectBadFirstLayerSolves(solves = [], options = {}) {
  const entries = Array.isArray(options?.solveEntries)
    ? options.solveEntries
    : (Array.isArray(solves) ? solves : []).map((sv, i) => ({ sv, origIdx: i, windowNum: i + 1 }));

  const methodPref = ["cll", "auto", "ortega", "eg"].includes(options?.twoByTwoMethod)
    ? options.twoByTwoMethod
    : "cll";
  const phaseLabel = methodPref === "ortega" ? "1st Face" : "1st Layer";
  const sortBy = options?.sortBy === "time" ? "time" : "moves";
  const rawLimit = Number(options?.limit);
  const limit = BAD_FIRST_LAYER_LIMIT_OPTIONS.includes(rawLimit) ? rawLimit : 10;
  const showHidden = Boolean(options?.showHidden);

  const all = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const sv = entry?.sv;
    if (!sv || sv.penalty === "DNF" || sv.penalty === -1) continue;
    if (sv.puzzle && sv.puzzle !== "222") continue;

    const two = getTwoByTwoAnalysis(sv, options);
    if (!two || !Array.isArray(two.steps)) continue;
    const layerStep = two.steps.find(st => st.phase === "layer" || st.phase === "face");
    if (!layerStep || !(layerStep.ms > 0) || !(layerStep.moveCount > 0)) continue;

    const ms = layerStep.ms;
    const moveCount = layerStep.moveCount;
    const tps = Number((moveCount / (ms / 1000)).toFixed(2));
    all.push({
      solve: sv,
      origIdx: typeof entry.origIdx === "number" ? entry.origIdx : i,
      num: entry.windowNum ?? (i + 1),
      color: two.layerColor || layerStep.caseId || "White",
      phaseLabel,
      ms,
      moveCount,
      tps,
      pauseCount: Number(layerStep.pauseCount || 0),
      pauseMs: Number(layerStep.pauseMs || 0),
      layerMoves: layerStep.moves || layerStep.rawMoves || "",
      scramble: sv.scramble || "",
      totalMs: Number(sv.ms ?? sv.rawMs ?? 0),
      at: Number(sv.at || 0),
      hidden: Boolean(sv.hideBadFirstLayer)
    });
  }

  const totalAnalyzed = all.length;
  const hiddenCount = all.filter(e => e.hidden).length;
  const visibleCount = totalAnalyzed - hiddenCount;

  const pool = showHidden ? all : all.filter(e => !e.hidden);
  const sorted = [...pool].sort((a, b) => {
    if (sortBy === "time") {
      return (b.ms - a.ms) || (b.moveCount - a.moveCount) || (b.at - a.at) || (b.num - a.num);
    }
    return (b.moveCount - a.moveCount) || (b.ms - a.ms) || (b.at - a.at) || (b.num - a.num);
  });

  const items = limit > 0 ? sorted.slice(0, limit) : sorted;
  return {
    items,
    totalAnalyzed,
    visibleCount,
    hiddenCount,
    sortBy,
    limit,
    showHidden,
    phaseLabel
  };
}
