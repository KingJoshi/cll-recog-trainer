// Case Solves Breakdown Modal: inspect individual solves for a CLL, EG, OLL, PLL, or track case
// with Recog, Exec, Total time, Moves (TPS), Pauses, and move reconstruction.

import { ensureSolveCfop, mapOllCaseTo2Look, mapPllCaseTo2Look, computeMedian, computeTrimmedMean } from '../../cfopAnalyzer.js';
import { ensureSolveTwoByTwo } from '../../twoByTwoAnalyzer.js';
import { getCachedCaseSvg } from '../../caseVisualizer.js';
import { getSolveTime, countMovesForMetric, computeMedianFloat, computeTrimmedMeanFloat, sanitizeTurnMetric, sanitizeDoubleTurnDelayMs, minOf, maxOf } from '../../services/solveStats.js';
import { resolveDrillableCaseId } from '../../services/weakCasesService.js';
import { escapeHtml, formatCfopSplitMs, formatSolveDate, formatSolveTime } from '../../services/htmlUtils.js';

function isNonDnfSolve(solve) {
  return Boolean(solve && solve.penalty !== "DNF" && solve.penalty !== -1);
}

function buildEntry({
  solve,
  solveNum,
  ms,
  recogMs = null,
  execMs = null,
  moveCount = null,
  tps = null,
  pauseCount = 0,
  pauseMs = 0,
  moves = "",
  layerColor = ""
}) {
  const validMs = typeof ms === "number" && Number.isFinite(ms) ? ms : null;
  const validRecog = typeof recogMs === "number" && Number.isFinite(recogMs) ? recogMs : null;
  const resolvedExec = (typeof execMs === "number" && Number.isFinite(execMs))
    ? execMs
    : (validMs != null && validRecog != null ? Math.max(0, validMs - validRecog) : null);
  const fullMsRaw = getSolveTime(solve);
  const fullMs = Number.isFinite(fullMsRaw) ? fullMsRaw : validMs;
  return {
    solve,
    solveNum,
    at: solve?.at ?? null,
    fullMs,
    ms: validMs ?? fullMs,
    recogMs: validRecog,
    execMs: resolvedExec,
    moveCount: typeof moveCount === "number" && Number.isFinite(moveCount) ? moveCount : null,
    tps: typeof tps === "number" && Number.isFinite(tps) && tps > 0 ? tps : null,
    pauseCount: typeof pauseCount === "number" && Number.isFinite(pauseCount) ? pauseCount : 0,
    pauseMs: typeof pauseMs === "number" && Number.isFinite(pauseMs) ? pauseMs : 0,
    moves: String(moves || "").trim(),
    layerColor: String(layerColor || "").trim()
  };
}

/**
 * Collect every non-DNF solve matching a specific case ID across 2x2 CLL/EG, 3x3 OLL/PLL, or manual track solves.
 */
export function collectCaseSolves({
  solves = [],
  solveEntries = null,
  puzzleId = "222",
  trackId = "cll",
  caseId = "",
  twoByTwoMethod = "cll",
  layerTargetFaces = null,
  ollMode = "full",
  pllMode = "full",
  turnMetric = undefined,
  doubleTurnDelayMs = undefined
} = {}) {
  if (!caseId) return [];
  const normalized = Array.isArray(solveEntries)
    ? solveEntries
    : (Array.isArray(solves) ? solves.map((solve, idx) => ({ solve, solveNum: idx + 1 })) : []);

  const is222 = puzzleId === "222";
  const metricOpts = {
    turnMetric: sanitizeTurnMetric(turnMetric),
    doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(doubleTurnDelayMs)
  };
  const twoOpts = { twoByTwoMethod, layerTargetFaces, ...metricOpts };
  const matches = [];

  for (const item of normalized) {
    const sv = item?.solve;
    if (!isNonDnfSolve(sv)) continue;
    const solveNum = item.solveNum;

    if (is222) {
      const two = ensureSolveTwoByTwo(sv, twoOpts);
      if (trackId === "cll" && two?.cllCase?.id === caseId) {
        const st = two.steps?.find(s => s.phase === "cll");
        if (two.cllCase.ms != null) {
          matches.push(buildEntry({
            solve: sv,
            solveNum,
            ms: two.cllCase.ms,
            recogMs: two.cllCase.recogMs ?? st?.recogMs,
            execMs: two.cllCase.execMs ?? st?.execMs,
            moveCount: two.cllCase.moveCount ?? st?.moveCount,
            tps: st?.tps,
            pauseCount: two.cllCase.pauseCount ?? st?.pauseCount ?? 0,
            pauseMs: two.cllCase.pauseMs ?? st?.pauseMs ?? 0,
            moves: st?.moves || st?.execMoves || "",
            layerColor: two.layerColor || ""
          }));
          continue;
        }
      } else if ((trackId === "eg1" || trackId === "eg2") && two?.egCase?.id === caseId) {
        const st = two.steps?.find(s => s.phase === "eg1" || s.phase === "eg2");
        if (two.egCase.ms != null) {
          matches.push(buildEntry({
            solve: sv,
            solveNum,
            ms: two.egCase.ms,
            recogMs: two.egCase.recogMs ?? st?.recogMs,
            execMs: two.egCase.execMs ?? st?.execMs,
            moveCount: two.egCase.moveCount ?? st?.moveCount,
            tps: st?.tps,
            pauseCount: two.egCase.pauseCount ?? st?.pauseCount ?? 0,
            pauseMs: two.egCase.pauseMs ?? st?.pauseMs ?? 0,
            moves: st?.moves || st?.execMoves || "",
            layerColor: two.layerColor || ""
          }));
          continue;
        }
      }
      if (sv.id === caseId && (!sv.track || sv.track === trackId)) {
        const mvCount = Array.isArray(sv.moves) && sv.moves.length
          ? countMovesForMetric(sv.moves, metricOpts)
          : (sv.moveCount ?? null);
        matches.push(buildEntry({
          solve: sv,
          solveNum,
          ms: getSolveTime(sv),
          moveCount: mvCount,
          tps: sv.tps,
          pauseCount: two?.pauses?.totalCount || 0,
          pauseMs: two?.pauses?.totalMs || 0,
          moves: Array.isArray(sv.moves) ? sv.moves.map(m => m.move).join(" ") : ""
        }));
      }
      continue;
    }

    const cfop = ensureSolveCfop(sv, metricOpts);
    if (trackId === "oll" && cfop?.ollCase?.id) {
      const effective = (ollMode === "2look" || caseId.startsWith("2look-oll-"))
        ? mapOllCaseTo2Look(cfop.ollCase)
        : cfop.ollCase;
      if (effective?.id === caseId && typeof cfop.ollCase.ms === "number" && cfop.ollCase.ms > 0) {
        const st = cfop.steps?.find(s => s.phase === "oll");
        matches.push(buildEntry({
          solve: sv,
          solveNum,
          ms: cfop.ollCase.ms,
          recogMs: cfop.ollCase.recogMs ?? st?.recogMs,
          execMs: cfop.ollCase.execMs ?? st?.execMs,
          moveCount: cfop.ollCase.moveCount ?? st?.moveCount,
          tps: st?.tps,
          pauseCount: cfop.ollCase.pauseCount ?? st?.pauseCount ?? 0,
          pauseMs: cfop.ollCase.pauseMs ?? st?.pauseMs ?? 0,
          moves: st?.moves || st?.execMoves || "",
          layerColor: cfop.crossColor || ""
        }));
        continue;
      }
    } else if (trackId === "pll" && cfop?.pllCase?.id) {
      const effective = (pllMode === "2look" || caseId.startsWith("2look-pll-"))
        ? mapPllCaseTo2Look(cfop.pllCase)
        : cfop.pllCase;
      if (effective?.id === caseId && typeof cfop.pllCase.ms === "number" && cfop.pllCase.ms > 0) {
        const st = cfop.steps?.find(s => s.phase === "pll");
        matches.push(buildEntry({
          solve: sv,
          solveNum,
          ms: cfop.pllCase.ms,
          recogMs: cfop.pllCase.recogMs ?? st?.recogMs,
          execMs: cfop.pllCase.execMs ?? st?.execMs,
          moveCount: cfop.pllCase.moveCount ?? st?.moveCount,
          tps: st?.tps,
          pauseCount: cfop.pllCase.pauseCount ?? st?.pauseCount ?? 0,
          pauseMs: cfop.pllCase.pauseMs ?? st?.pauseMs ?? 0,
          moves: st?.moves || st?.execMoves || "",
          layerColor: cfop.crossColor || ""
        }));
        continue;
      }
    }

    if (sv.id === caseId && (!sv.track || sv.track === trackId)) {
      const mvCount = Array.isArray(sv.moves) && sv.moves.length
        ? countMovesForMetric(sv.moves, metricOpts)
        : (sv.moveCount ?? null);
      matches.push(buildEntry({
        solve: sv,
        solveNum,
        ms: getSolveTime(sv),
        moveCount: mvCount,
        tps: sv.tps,
        pauseCount: cfop?.pauses?.totalCount || 0,
        pauseMs: cfop?.pauses?.totalMs || 0,
        moves: Array.isArray(sv.moves) ? sv.moves.map(m => m.move).join(" ") : ""
      }));
    }
  }

  matches.sort((a, b) => (b.solveNum ?? 0) - (a.solveNum ?? 0));
  return matches;
}

function percentile(sortedNums, p) {
  if (!sortedNums.length) return null;
  if (sortedNums.length === 1) return sortedNums[0];
  const idx = (sortedNums.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedNums[lo];
  return sortedNums[lo] + (sortedNums[hi] - sortedNums[lo]) * (idx - lo);
}

const NICE_BIN_SIZES_MS = [50, 100, 150, 200, 250, 500, 1000, 2000, 5000];

/**
 * Bin solve durations (ms) into an outlier-aware histogram so an extreme slip/bad solve
 * is grouped into a dedicated overflow bar without squishing normal solves.
 */
export function buildCaseHistogramData(times = [], { medianMs = null, trimMeanMs = null } = {}) {
  const sorted = (Array.isArray(times) ? times : [])
    .filter(v => typeof v === "number" && Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);
  if (sorted.length < 2) return null;

  const minMs = sorted[0];
  const maxMs = sorted[sorted.length - 1];
  const med = medianMs != null && Number.isFinite(medianMs) ? medianMs : computeMedian(sorted);
  const trim = trimMeanMs != null && Number.isFinite(trimMeanMs) ? trimMeanMs : computeTrimmedMean(sorted, 0.10);

  let inRange = sorted;
  let outliers = [];
  if (sorted.length >= 4) {
    const q1 = percentile(sorted, 0.25);
    const q3 = percentile(sorted, 0.75);
    const iqr = Math.max(0, q3 - q1);
    const upperFence = Math.max(q3 + 1.5 * iqr, (med || 0) * 1.75);
    if (maxMs > upperFence) {
      const candidateIn = sorted.filter(t => t <= upperFence);
      const candidateOut = sorted.filter(t => t > upperFence);
      if (candidateOut.length > 0 && candidateIn.length >= 2) {
        inRange = candidateIn;
        outliers = candidateOut;
      }
    }
  }

  const mainMaxMs = inRange[inRange.length - 1];
  const span = Math.max(0, mainMaxMs - minMs);
  const targetBins = Math.min(10, Math.max(4, Math.ceil(Math.sqrt(inRange.length) * 1.3)));
  const rawStep = Math.max(50, span / targetBins);
  const binSize = NICE_BIN_SIZES_MS.find(step => step >= rawStep)
    || Math.max(1000, Math.ceil(rawStep / 1000) * 1000);

  const startEdge = Math.floor(minMs / binSize) * binSize;
  const mainBinCount = Math.max(1, Math.min(12, Math.floor((mainMaxMs - startEdge) / binSize) + 1));
  const upperEdge = startEdge + mainBinCount * binSize;

  const bins = Array.from({ length: mainBinCount }, (_, idx) => ({
    lo: startEdge + idx * binSize,
    hi: startEdge + (idx + 1) * binSize,
    count: 0,
    isOutlier: false
  }));

  for (const t of inRange) {
    const idx = Math.min(mainBinCount - 1, Math.max(0, Math.floor((t - startEdge) / binSize)));
    bins[idx].count++;
  }

  if (outliers.length > 0) {
    bins.push({
      lo: upperEdge,
      hi: maxMs,
      count: outliers.length,
      isOutlier: true,
      minOutlierMs: outliers[0],
      maxOutlierMs: outliers[outliers.length - 1]
    });
  }

  return {
    bins,
    mainBinCount,
    startEdge,
    upperEdge,
    binSize,
    totalCount: sorted.length,
    outlierCount: outliers.length,
    medianMs: med,
    trimMeanMs: trim,
    minMs,
    maxMs
  };
}

function formatBinTickSec(ms) {
  const sec = ms / 1000;
  if (ms % 1000 === 0) return `${sec.toFixed(0)}s`;
  if (ms % 100 === 0) return `${sec.toFixed(1)}s`;
  return `${sec.toFixed(2)}s`;
}

export function renderCaseSolvesHistogramHtml(times = [], { medianMs = null, trimMeanMs = null, title = "Time Distribution" } = {}) {
  const hist = buildCaseHistogramData(times, { medianMs, trimMeanMs });
  if (!hist) return "";

  const { bins, mainBinCount, startEdge, upperEdge, totalCount, outlierCount, medianMs: med, trimMeanMs: trim } = hist;
  const totalSlots = bins.length;
  const peak = Math.max(1, ...bins.map(b => b.count));

  const w = 560;
  const h = 155;
  const padL = 14;
  const padR = 14;
  const padT = 20;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const slotW = plotW / totalSlots;
  const barW = Math.max(10, Math.min(48, slotW * 0.72));
  const mainPlotW = mainBinCount * slotW;

  const xForMs = (ms) => {
    const span = Math.max(1, upperEdge - startEdge);
    const ratio = Math.max(0, Math.min(1, (ms - startEdge) / span));
    return padL + ratio * mainPlotW;
  };

  const barsHtml = bins.map((b, i) => {
    const barH = b.count > 0 ? Math.max(3, (b.count / peak) * plotH) : 0;
    const x = padL + i * slotW + (slotW - barW) / 2;
    const y = padT + plotH - barH;
    const cx = x + barW / 2;
    const pct = Math.round((b.count / totalCount) * 100);
    const showLabel = b.isOutlier || totalSlots <= 8 || i % 2 === 0 || i === totalSlots - 1;
    const labelStr = b.isOutlier ? `>${formatBinTickSec(upperEdge)}` : formatBinTickSec(b.lo);
    const titleTxt = b.isOutlier
      ? `Outliers (>${formatCfopSplitMs(upperEdge)}, up to ${formatCfopSplitMs(b.maxOutlierMs)}): ${b.count} solve${b.count === 1 ? "" : "s"} (${pct}%)`
      : `${formatCfopSplitMs(b.lo)}–${formatCfopSplitMs(b.hi)}: ${b.count} solve${b.count === 1 ? "" : "s"} (${pct}%)`;
    const cls = b.isOutlier ? "chart-hist-bar chart-hist-bar-outlier" : "chart-hist-bar";
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" class="${cls}">
        <title>${escapeHtml(titleTxt)}</title>
      </rect>
      ${b.count > 0 ? `<text x="${cx.toFixed(1)}" y="${(y - 4).toFixed(1)}" class="chart-hist-count" text-anchor="middle">${b.count}</text>` : ""}
      ${showLabel ? `<text x="${cx.toFixed(1)}" y="${h - 6}" class="chart-axis-text" text-anchor="middle">${escapeHtml(labelStr)}</text>` : ""}
    `;
  }).join("");

  const refLine = (ms, cls, label) => {
    if (ms == null || !Number.isFinite(ms)) return "";
    const x = xForMs(ms);
    return `
      <line x1="${x.toFixed(1)}" y1="${padT - 3}" x2="${x.toFixed(1)}" y2="${padT + plotH}" class="${cls}">
        <title>${escapeHtml(`${label}: ${formatCfopSplitMs(ms)}`)}</title>
      </line>
    `;
  };

  return `
    <div class="stats-chart-card case-solves-hist-card">
      <div class="stats-chart-head">
        <span class="stats-chart-title">${escapeHtml(title)} <small class="cfop-sub-meta">(${totalCount} solves)</small></span>
        <span class="stats-chart-legend">
          ${med != null ? `<span class="chart-leg-item"><i class="chart-swatch swatch-median"></i>Median ${escapeHtml(formatCfopSplitMs(med))}</span>` : ""}
          ${trim != null ? `<span class="chart-leg-item"><i class="chart-swatch swatch-trim"></i>Trim 10% ${escapeHtml(formatCfopSplitMs(trim))}</span>` : ""}
          ${outlierCount > 0 ? `<span class="chart-leg-item"><i class="chart-swatch swatch-outlier"></i>Outliers (${outlierCount})</span>` : ""}
        </span>
      </div>
      <svg class="stats-chart-svg case-solves-hist-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Case solve time distribution histogram">
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" class="chart-grid-line" />
        ${barsHtml}
        ${refLine(trim, "chart-ref-trim", "Trim 10%")}
        ${refLine(med, "chart-ref-median", "Median")}
      </svg>
    </div>
  `;
}

export function sortCaseSolveEntries(entries = [], sortState = { col: "solveNum", dir: "desc" }) {
  const col = sortState?.col || "solveNum";
  const dir = sortState?.dir === "asc" ? "asc" : "desc";
  return [...entries].sort((a, b) => {
    const aOk = typeof a[col] === "number" && Number.isFinite(a[col]);
    const bOk = typeof b[col] === "number" && Number.isFinite(b[col]);
    if (!aOk && !bOk) return (b.solveNum ?? 0) - (a.solveNum ?? 0);
    if (!aOk) return 1;
    if (!bOk) return -1;
    if (a[col] < b[col]) return dir === "asc" ? -1 : 1;
    if (a[col] > b[col]) return dir === "asc" ? 1 : -1;
    return (b.solveNum ?? 0) - (a.solveNum ?? 0);
  });
}

/**
 * Pure renderer for the #caseSolvesModal body (summary strip + per-solve Recog/Exec/Moves/Pauses table).
 */
export function renderCaseSolvesModalBodyHtml({
  entries = [],
  caseLabel = "",
  sortState = { col: "solveNum", dir: "desc" }
} = {}) {
  if (!entries || entries.length === 0) {
    return `<p class="cfop-case-empty">No matching solves recorded for <strong>${escapeHtml(caseLabel || "this case")}</strong> in the current view.</p>`;
  }

  const entryIndexMap = new Map(entries.map((e, i) => [e, i]));
  const sorted = sortCaseSolveEntries(entries, sortState);
  const sortArrow = (col) => sortState?.col === col ? (sortState.dir === "asc" ? " ▲" : " ▼") : "";

  const totals = entries.map(e => e.ms).filter(v => Number.isFinite(v));
  const recogs = entries.map(e => e.recogMs).filter(v => Number.isFinite(v));
  const execs = entries.map(e => e.execMs).filter(v => Number.isFinite(v));
  const movesList = entries.map(e => e.moveCount).filter(v => Number.isFinite(v));
  const pauseCounts = entries.map(e => e.pauseCount).filter(v => Number.isFinite(v));
  const pauseMsList = entries.map(e => e.pauseMs).filter(v => Number.isFinite(v));

  const bestMs = totals.length ? minOf(totals) : null;
  const worstMs = totals.length ? maxOf(totals) : null;
  const medianMs = computeMedian(totals);
  const trimMeanMs = computeTrimmedMean(totals, 0.10);
  const medianRecogMs = computeMedian(recogs);
  const trimRecogMs = computeTrimmedMean(recogs, 0.10);
  const medianExecMs = computeMedian(execs);
  const trimExecMs = computeTrimmedMean(execs, 0.10);
  const medianMoves = computeMedianFloat(movesList, 1);
  const trimMoves = computeTrimmedMeanFloat(movesList, 1, 0.10);
  const medianPauseCount = computeMedianFloat(pauseCounts, 1) ?? 0;
  const trimPauseCount = computeTrimmedMeanFloat(pauseCounts, 1, 0.10) ?? 0;
  const medianPauseMs = computeMedian(pauseMsList) ?? 0;
  const trimPauseMs = computeTrimmedMean(pauseMsList, 0.10) ?? 0;

  const recogShare = (medianRecogMs != null && medianMs > 0) ? Math.round((medianRecogMs / medianMs) * 100) : null;
  const execShare = (medianExecMs != null && medianMs > 0) ? Math.max(0, 100 - (recogShare ?? 0)) : null;

  const kpi = (label, valHtml, sub = "") => `
    <div class="solve-phase-cell">
      <span class="solve-phase-label">${label}</span>
      <strong class="solve-phase-val">${valHtml}</strong>
      ${sub ? `<small class="cfop-sub-meta">${sub}</small>` : ""}
    </div>`;

  const summaryHtml = `
    <div class="case-solves-summary-grid">
      ${kpi("Best", formatCfopSplitMs(bestMs), "Fastest")}
      ${kpi("Median", formatCfopSplitMs(medianMs), `${entries.length} solve${entries.length === 1 ? "" : "s"}`)}
      ${kpi("Trim 10%", formatCfopSplitMs(trimMeanMs), "Excl. top/bot 10%")}
      ${kpi("Worst", formatCfopSplitMs(worstMs), "Slowest")}
      ${kpi("Recog (Med)", formatCfopSplitMs(medianRecogMs), trimRecogMs != null ? `Trim ${formatCfopSplitMs(trimRecogMs)}${recogShare != null ? ` · ${recogShare}%` : ""}` : "-")}
      ${kpi("Exec (Med)", formatCfopSplitMs(medianExecMs), trimExecMs != null ? `Trim ${formatCfopSplitMs(trimExecMs)}${execShare != null ? ` · ${execShare}%` : ""}` : "-")}
      ${kpi("Moves (Med)", medianMoves != null ? String(medianMoves) : "-", trimMoves != null ? `Trim ${trimMoves}` : "")}
      ${kpi("Pauses (Med)", `${medianPauseCount}`, medianPauseMs > 0 ? `${formatCfopSplitMs(medianPauseMs)} med` : (trimPauseCount > 0 ? `Trim ${trimPauseCount} (${formatCfopSplitMs(trimPauseMs)})` : "Clean"))}
    </div>
  `;
  const histogramHtml = renderCaseSolvesHistogramHtml(totals, { medianMs, trimMeanMs });

  const rowsHtml = sorted.map((entry, idx) => {
    const shareRecog = (entry.recogMs != null && entry.ms > 0)
      ? Math.round((entry.recogMs / entry.ms) * 100)
      : null;
    const shareExec = (entry.execMs != null && entry.ms > 0)
      ? Math.max(0, 100 - (shareRecog ?? 0))
      : null;
    const recogHtml = entry.recogMs != null
      ? `${formatCfopSplitMs(entry.recogMs)}${shareRecog != null ? ` <small class="case-solves-pct">${shareRecog}%</small>` : ""}`
      : `<span class="cfop-muted-dash">-</span>`;
    const execHtml = entry.execMs != null
      ? `${formatCfopSplitMs(entry.execMs)}${shareExec != null ? ` <small class="case-solves-pct">${shareExec}%</small>` : ""}`
      : `<span class="cfop-muted-dash">-</span>`;
    const showFullSub = entry.fullMs != null && entry.ms != null && Math.abs(entry.fullMs - entry.ms) >= 10;
    const totalHtml = showFullSub
      ? `<div class="cfop-cell-stack"><strong>${formatCfopSplitMs(entry.ms)}</strong><small class="cfop-sub-meta">full ${formatSolveTime(entry.fullMs)}</small></div>`
      : `<strong>${formatCfopSplitMs(entry.ms)}</strong>`;
    const movesHtml = entry.moveCount != null
      ? `${entry.moveCount}${entry.tps ? ` <small class="cfop-sub-meta">(${entry.tps} TPS)</small>` : ""}`
      : `<span class="cfop-muted-dash">-</span>`;
    const pauseHtml = entry.pauseCount > 0
      ? `<span class="pause-cell-warn">${entry.pauseCount} <small>(${formatCfopSplitMs(entry.pauseMs)})</small></span>`
      : `<span class="pause-cell-clean">0</span>`;
    const reconHtml = entry.moves
      ? `<code class="cfop-recon-code">${escapeHtml(entry.moves)}</code>`
      : `<span class="cfop-muted-dash">-</span>`;
    const dateTxt = entry.at ? escapeHtml(formatSolveDate(entry.at)) : "-";
    const numLabel = entry.solveNum != null ? `#${entry.solveNum}` : `#${idx + 1}`;
    const originalIdx = entryIndexMap.get(entry) ?? idx;

    return `
      <tr>
        <td><button type="button" class="cfop-case-solves-btn" data-case-solve-detail-idx="${originalIdx}" title="Open full Solve Details for ${escapeHtml(numLabel)}">${escapeHtml(numLabel)}</button></td>
        <td class="case-solves-date-cell">${dateTxt}</td>
        <td>${recogHtml}</td>
        <td>${execHtml}</td>
        <td>${totalHtml}</td>
        <td>${movesHtml}</td>
        <td>${pauseHtml}</td>
        <td class="cfop-col-recon">${reconHtml}</td>
        <td><button type="button" class="btn btn-xs" data-case-solve-detail-idx="${originalIdx}">Solve ↗</button></td>
      </tr>
    `;
  }).join("");

  return `
    ${summaryHtml}
    ${histogramHtml}
    <div class="cfop-table-scroll">
      <table class="cfop-step-breakdown-table case-solves-table">
        <thead>
          <tr>
            <th scope="col" class="sortable" data-case-solves-sort="solveNum">#<span class="sort-icon">${sortArrow("solveNum")}</span></th>
            <th scope="col">Date</th>
            <th scope="col" class="sortable" data-case-solves-sort="recogMs" title="Recognition time before first non-U move">Recog<span class="sort-icon">${sortArrow("recogMs")}</span></th>
            <th scope="col" class="sortable" data-case-solves-sort="execMs" title="Execution time from first non-U move">Exec<span class="sort-icon">${sortArrow("execMs")}</span></th>
            <th scope="col" class="sortable" data-case-solves-sort="ms" title="Total case time (Recog + Exec)">Total<span class="sort-icon">${sortArrow("ms")}</span></th>
            <th scope="col" class="sortable" data-case-solves-sort="moveCount">Moves<span class="sort-icon">${sortArrow("moveCount")}</span></th>
            <th scope="col" class="sortable" data-case-solves-sort="pauseMs" title="Pauses ≥0.40s during this case">Pauses<span class="sort-icon">${sortArrow("pauseMs")}</span></th>
            <th scope="col" class="cfop-th-recon">Recon</th>
            <th scope="col">Inspect</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;
}

export function createCaseSolvesModal({
  appStore,
  modalManager,
  getSolveDetailModal = () => null,
  onStartAlgDrill = null
} = {}) {
  const modal = typeof document !== "undefined" ? document.getElementById("caseSolvesModal") : null;
  const svgEl = typeof document !== "undefined" ? document.getElementById("caseSolvesModalSvg") : null;
  const titleEl = typeof document !== "undefined" ? document.getElementById("caseSolvesModalTitle") : null;
  const subEl = typeof document !== "undefined" ? document.getElementById("caseSolvesModalSub") : null;
  const bodyEl = typeof document !== "undefined" ? document.getElementById("caseSolvesModalBody") : null;
  const drillBtn = typeof document !== "undefined" ? document.getElementById("caseSolvesModalDrillBtn") : null;
  const closeBtn = typeof document !== "undefined" ? document.getElementById("caseSolvesModalCloseBtn") : null;
  const dismissBtn = typeof document !== "undefined" ? document.getElementById("caseSolvesModalDismissBtn") : null;

  let currentCtx = null;
  let currentEntries = [];
  let sortState = { col: "solveNum", dir: "desc" };

  function renderBody() {
    if (!bodyEl || !currentCtx) return;
    bodyEl.innerHTML = renderCaseSolvesModalBodyHtml({
      entries: currentEntries,
      caseLabel: currentCtx.caseLabel || currentCtx.caseId,
      sortState
    });

    bodyEl.querySelectorAll("th[data-case-solves-sort]").forEach(th => {
      th.addEventListener("click", () => {
        const col = th.dataset.caseSolvesSort;
        if (!col) return;
        if (sortState.col === col) {
          sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
        } else {
          sortState.col = col;
          sortState.dir = "desc";
        }
        renderBody();
      });
    });

    bodyEl.querySelectorAll("[data-case-solve-detail-idx]").forEach(btn => {
      btn.addEventListener("click", () => {
        const entry = currentEntries[Number(btn.dataset.caseSolveDetailIdx)];
        if (!entry?.solve) return;
        modalManager.close(modal);
        getSolveDetailModal()?.open?.(entry.solve, entry.solveNum);
      });
    });
  }

  function open({
    puzzleId = "222",
    trackId = "cll",
    caseId = "",
    caseLabel = "",
    caseName = "",
    svgCaseId = "",
    solves = null,
    solveEntries = null
  } = {}) {
    if (!modal || !caseId) return;
    const s = appStore?.state || {};
    const sessSolves = Array.isArray(solves) ? solves : (appStore?.getActiveSession?.()?.solves || []);
    const legacyLl = s.llAnalyticsMode === "2look" ? "2look" : "full";
    const ollMode = s.ollMode ? (s.ollMode === "2look" ? "2look" : "full") : legacyLl;
    const pllMode = s.pllMode ? (s.pllMode === "2look" ? "2look" : "full") : legacyLl;

    currentEntries = collectCaseSolves({
      solves: sessSolves,
      solveEntries,
      puzzleId,
      trackId,
      caseId,
      twoByTwoMethod: s.twoByTwoMethod || "cll",
      layerTargetFaces: s.layerTargetFaces,
      ollMode,
      pllMode,
      turnMetric: s.turnMetric,
      doubleTurnDelayMs: s.doubleTurnDelayMs
    });

    sortState = { col: "solveNum", dir: "desc" };
    currentCtx = { puzzleId, trackId, caseId, caseLabel: caseLabel || caseId, caseName };

    if (svgEl) {
      svgEl.innerHTML = caseId === "cll-skip" || caseId === "OLL Skip" || caseId === "PLL Skip"
        ? `<span class="cfop-slot-tag">Solved</span>`
        : getCachedCaseSvg(puzzleId, trackId, svgCaseId || caseId);
    }
    if (titleEl) {
      titleEl.textContent = `${caseLabel || caseId} — Case Solves (${currentEntries.length})`;
    }
    if (subEl) {
      subEl.textContent = caseName && caseName !== (caseLabel || caseId)
        ? caseName
        : `${trackId.toUpperCase()} per-solve Recog, Exec, Moves & Pauses`;
    }

    if (drillBtn) {
      const drillId = resolveDrillableCaseId(puzzleId, trackId, caseId);
      drillBtn.hidden = !(drillId && typeof onStartAlgDrill === "function");
      drillBtn.dataset.drillCaseId = drillId || "";
      drillBtn.dataset.drillPuzzle = puzzleId;
      drillBtn.dataset.drillTrack = trackId;
    }

    renderBody();
    modalManager.open(modal, { initialFocus: closeBtn });
  }

  closeBtn?.addEventListener("click", () => modalManager.close(modal));
  dismissBtn?.addEventListener("click", () => modalManager.close(modal));
  drillBtn?.addEventListener("click", () => {
    const caseId = drillBtn.dataset.drillCaseId;
    const puzzleId = drillBtn.dataset.drillPuzzle || appStore?.state?.currentPuzzle;
    const trackId = drillBtn.dataset.drillTrack || appStore?.state?.currentTrackId;
    if (!caseId || typeof onStartAlgDrill !== "function") return;
    const targetPuzzle = appStore?.state?.currentPuzzle === "333oh" && puzzleId === "333" ? "333oh" : puzzleId;
    modalManager.close(modal);
    onStartAlgDrill({ puzzleId: targetPuzzle, trackId, caseIds: [caseId] });
  });

  return { open };
}
