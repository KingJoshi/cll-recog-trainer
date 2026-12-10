// Pure HTML renderers for CFOP split breakdown tables, OLL/PLL per-case stats, and GAN phase inline summaries

import { ensureSolveCfop, computeOllPllCaseStats } from '../../cfopAnalyzer.js';
import {
  ensureSolveTwoByTwo,
  computeCllCaseStats,
  computeFirstLayerStats,
  BAD_FIRST_LAYER_LIMIT_OPTIONS,
  collectBadFirstLayerSolves
} from '../../twoByTwoAnalyzer.js';
import { getCachedCaseSvg } from '../../caseVisualizer.js';
import { escapeHtml, formatCfopSplitMs } from '../../services/htmlUtils.js';
import { computeMedianDelta, countMovesForMetric, sanitizeTurnMetric, sanitizeDoubleTurnDelayMs } from '../../services/solveStats.js';
import { resolveDrillableCaseId } from '../../services/weakCasesService.js';
import { renderCaseSolvesHistogramHtml } from '../modals/caseSolvesModal.js';

const TAG_LABELS = {
  none: "+ Tag",
  learning: "Learning",
  review: "Review",
  mastered: "Mastered"
};

function sortBreakdownItems(items, sortState) {
  const col = sortState?.col || "medianMs";
  const dir = sortState?.dir === "asc" ? "asc" : "desc";
  return [...items].sort((a, b) => {
    const vA = a[col];
    const vB = b[col];
    if (col === "shortName" || col === "group") {
      const sA = String(vA || "").toLowerCase();
      const sB = String(vB || "").toLowerCase();
      if (sA < sB) return dir === "asc" ? -1 : 1;
      if (sA > sB) return dir === "asc" ? 1 : -1;
      return 0;
    }
    const aOk = typeof vA === "number" && Number.isFinite(vA);
    const bOk = typeof vB === "number" && Number.isFinite(vB);
    if (!aOk && !bOk) return (b.medianMs ?? 0) - (a.medianMs ?? 0);
    if (!aOk) return 1;
    if (!bOk) return -1;
    if (vA < vB) return dir === "asc" ? -1 : 1;
    if (vA > vB) return dir === "asc" ? 1 : -1;
    return 0;
  });
}

function attachLast100Comparison(fullItems = [], recentItems = []) {
  const recentById = new Map(recentItems.map(item => [item.id, item]));
  return fullItems.map(item => {
    const recent = recentById.get(item.id);
    const delta100 = recent ? computeMedianDelta(recent.medianMs, item.medianMs) : null;
    return {
      ...item,
      last100MedianMs: recent ? recent.medianMs : null,
      last100Attempts: recent ? recent.attempts : 0,
      delta100,
      delta100Ms: delta100 ? delta100.deltaMs : null
    };
  });
}

function renderColorDotHtml(colorName) {
  const slug = String(colorName || "").trim().toLowerCase();
  if (!["white", "yellow", "green", "blue", "red", "orange"].includes(slug)) return "";
  return `<span class="face-chip-dot face-dot-${slug}" aria-hidden="true"></span>`;
}

export function renderSolvePhaseInline(solve) {
  if (!solve || (solve.inspectionMs == null && solve.pickupMs == null && solve.putdownMs == null)) return "";
  const parts = [];
  if (solve.inspectionMs != null) parts.push(`insp <strong>${formatCfopSplitMs(solve.inspectionMs)}</strong>`);
  if (solve.pickupMs != null) parts.push(`pick-up <strong>${formatCfopSplitMs(solve.pickupMs)}</strong>`);
  if (solve.putdownMs != null) parts.push(`put-down <strong>${formatCfopSplitMs(solve.putdownMs)}</strong>`);
  return `<span class="solve-phase-inline" title="Measured across inspection, timer, and smart cube events">⏱ ${parts.join(" · ")}</span>`;
}

export function renderCfopStepTable(solve, { detailed = false, basic = false, refMedians = null, twoByTwoMethod = "cll", layerTargetFaces = undefined, turnMetric = undefined, doubleTurnDelayMs = undefined } = {}) {
  const metricOpts = {
    turnMetric: sanitizeTurnMetric(turnMetric),
    doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(doubleTurnDelayMs)
  };
  const is2x2 = solve?.puzzle === "222";
  const analysis = is2x2
    ? ensureSolveTwoByTwo(solve, { twoByTwoMethod, layerTargetFaces, ...metricOpts })
    : ensureSolveCfop(solve, metricOpts);
  if (!analysis || (!analysis.steps?.length && !analysis.splits)) return "";

  const realSteps = (analysis.steps || []);
  if (realSteps.length === 0) return "";

  const hasPickup = typeof solve.pickupMs === "number" && Number.isFinite(solve.pickupMs);
  const hasPutdown = typeof solve.putdownMs === "number" && Number.isFinite(solve.putdownMs);
  const pickupOffset = hasPickup ? solve.pickupMs : 0;

  const isNoRecogPhase = (phase) => phase === "cross" || phase === "layer" || phase === "face";
  const hasSeparateAuf = Boolean(analysis.aufSummary && !realSteps.some(st => st.phase === "auf"));
  const aufMsExtra = hasSeparateAuf ? (analysis.aufSummary.ms || 0) : 0;
  const aufExecExtra = hasSeparateAuf ? (analysis.aufSummary.execMs ?? analysis.aufSummary.ms ?? 0) : 0;
  const aufMoveExtra = hasSeparateAuf ? (analysis.aufSummary.moveCount || 0) : 0;
  const totalRecogMs = realSteps.reduce((acc, s) => acc + (isNoRecogPhase(s.phase) ? 0 : (s.recogMs || 0)), 0);
  const totalExecMs = realSteps.reduce((acc, s) => acc + (s.execMs || 0), 0) + aufExecExtra;
  const stepsTotalMs = realSteps.reduce((acc, s) => acc + (s.ms || 0), 0) + aufMsExtra;
  const cubeSolveMs = typeof solve.cubeMs === "number" && Number.isFinite(solve.cubeMs) ? solve.cubeMs : stepsTotalMs;
  const solveMs = solve.rawMs ?? solve.ms ?? (pickupOffset + cubeSolveMs + (hasPutdown ? solve.putdownMs : 0));
  const totalMoves = (Array.isArray(solve?.moves) && solve.moves.length > 0)
    ? countMovesForMetric(solve.moves, metricOpts)
    : (solve.moveCount ?? (realSteps.reduce((acc, s) => acc + (s.moveCount || 0), 0) + aufMoveExtra));
  const displayTps = totalMoves > 0 && cubeSolveMs > 0
    ? (totalMoves / (cubeSolveMs / 1000)).toFixed(2)
    : (solve.tps || null);
  const pCnt = analysis.pauses?.totalCount || 0;
  const pMs = analysis.pauses?.totalMs || 0;

  const phaseRefKeyMap = {
    pickup: "pickupMs",
    cross: "cross",
    layer: "layer",
    face: "face",
    f2l1: "f2l1",
    f2l2: "f2l2",
    f2l3: "f2l3",
    f2l4: "f2l4",
    f2lTotal: "f2lTotal",
    oll: "oll",
    pll: "pll",
    cll: "cll",
    eg1: "eg",
    eg2: "eg",
    pbl: "pbl",
    auf: "auf",
    cubeTotal: "cubeMs",
    putdown: "putdownMs",
    solveTotal: "totalMs"
  };
  const getSplitCompareMeta = (phaseKey, valMs) => {
    if (!refMedians || typeof valMs !== "number" || !Number.isFinite(valMs)) {
      return { cls: "", titleAttr: "" };
    }
    const refKey = phaseRefKeyMap[phaseKey];
    const refVal = refKey ? refMedians[refKey] : null;
    if (typeof refVal !== "number" || !Number.isFinite(refVal)) {
      return { cls: "", titleAttr: "" };
    }
    if (valMs < refVal) {
      return {
        cls: "cfop-split-faster",
        titleAttr: ` title="${escapeHtml(`Faster than median (${formatCfopSplitMs(refVal)})`)}"`
      };
    }
    if (valMs > refVal) {
      return {
        cls: "cfop-split-slower",
        titleAttr: ` title="${escapeHtml(`Slower than median (${formatCfopSplitMs(refVal)})`)}"`
      };
    }
    return { cls: "", titleAttr: "" };
  };

  const displayRows = [];
  if (hasPickup) {
    displayRows.push({
      phase: "pickup",
      label: "Pick-up",
      caseId: solve.timer || "Timer",
      recogMs: null,
      setupMoves: "",
      execMs: null,
      ms: solve.pickupMs,
      accumMs: solve.pickupMs,
      moveCount: null,
      pauseCount: 0,
      pauseMs: 0,
      execMoves: ""
    });
  }
  for (const st of realSteps) {
    displayRows.push({
      ...st,
      accumMs: st.accumMs != null ? st.accumMs + pickupOffset : null
    });
    if (st.phase === "f2l4" && analysis.f2lSummary) {
      displayRows.push({
        ...analysis.f2lSummary,
        accumMs: analysis.f2lSummary.accumMs != null ? analysis.f2lSummary.accumMs + pickupOffset : null
      });
    }
    if ((st.phase === "pll" || st.phase === "cll" || st.phase === "eg1" || st.phase === "eg2") && analysis.aufSummary) {
      displayRows.push({
        ...analysis.aufSummary,
        accumMs: analysis.aufSummary.accumMs != null ? analysis.aufSummary.accumMs + pickupOffset : null
      });
    }
  }
  if (hasPickup || hasPutdown) {
    displayRows.push({
      phase: "cubeTotal",
      label: "Cube Solve",
      caseId: solve.smartCube || "Smart Cube",
      recogMs: totalRecogMs,
      setupMoves: "",
      execMs: totalExecMs,
      ms: cubeSolveMs,
      accumMs: pickupOffset + cubeSolveMs,
      moveCount: totalMoves,
      tps: displayTps,
      pauseCount: pCnt,
      pauseMs: pMs,
      execMoves: ""
    });
  }
  if (hasPutdown) {
    displayRows.push({
      phase: "putdown",
      label: "Put-down",
      caseId: solve.timer || "Timer",
      recogMs: null,
      setupMoves: "",
      execMs: null,
      ms: solve.putdownMs,
      accumMs: solveMs,
      moveCount: null,
      pauseCount: 0,
      pauseMs: 0,
      execMoves: ""
    });
  }

  const rowsHtml = displayRows.map(row => {
    const isSummaryRow = row.phase === "f2lTotal" || row.phase === "cubeTotal";
    const isHandlingRow = row.phase === "pickup" || row.phase === "putdown";
    let stepBadgeClass = "cfop-step-badge-default";
    if (row.phase === "f2lTotal" || row.phase === "cubeTotal") stepBadgeClass = "cfop-step-badge-f2lsum";
    else if (row.phase === "auf") stepBadgeClass = "cfop-step-badge-auf";
    else if (row.phase === "oll") stepBadgeClass = "cfop-step-badge-oll";
    else if (row.phase === "pll" || row.phase === "cll" || row.phase === "eg1" || row.phase === "eg2" || row.phase === "pbl") stepBadgeClass = "cfop-step-badge-pll";
    else if (row.phase === "cross" || row.phase === "layer" || row.phase === "face") stepBadgeClass = "cfop-step-badge-cross";

    const splitCmp = getSplitCompareMeta(row.phase, row.ms);
    const totalTxt = `<strong>${formatCfopSplitMs(row.ms)}</strong>`;
    const accumTxt = formatCfopSplitMs(row.accumMs);

    if (basic) {
      return `
        <tr class="cfop-step-row cfop-row-${row.phase} ${isSummaryRow ? "cfop-row-f2l-summary" : ""}">
          <td class="cfop-col-step"><span class="cfop-step-badge ${stepBadgeClass}">${escapeHtml(row.label)}</span></td>
          <td class="cfop-col-total ${splitCmp.cls}"${splitCmp.titleAttr}>${totalTxt}</td>
          <td class="cfop-col-accum">${accumTxt}</td>
        </tr>
      `;
    }

    let caseDisplay = escapeHtml(row.caseId || "-");
    if (row.phase === "oll" && row.caseId && row.caseId !== "-") {
      const fullTitle = analysis.ollCase?.name ? ` title="${escapeHtml(analysis.ollCase.name)}"` : "";
      caseDisplay = `<span class="badge badge-oll-case"${fullTitle}>${escapeHtml(row.caseId)}</span>`;
    } else if (row.phase === "pll" && row.caseId && row.caseId !== "-") {
      const fullTitle = analysis.pllCase?.name ? ` title="${escapeHtml(analysis.pllCase.name)}"` : "";
      caseDisplay = `<span class="badge badge-pll-case"${fullTitle}>${escapeHtml(row.caseId)}</span>`;
    } else if (row.phase === "cll" && row.caseId && row.caseId !== "-") {
      const fullTitle = analysis.cllCase?.name ? ` title="${escapeHtml(analysis.cllCase.name)}"` : "";
      caseDisplay = `<span class="badge badge-pll-case"${fullTitle}>${escapeHtml(row.caseId)}</span>`;
    } else if ((row.phase === "eg1" || row.phase === "eg2") && row.caseId && row.caseId !== "-") {
      const fullTitle = analysis.egCase?.name ? ` title="${escapeHtml(analysis.egCase.name)}"` : "";
      caseDisplay = `<span class="badge badge-pll-case"${fullTitle}>${escapeHtml(row.caseId)}</span>`;
    } else if ((row.phase === "layer" || row.phase === "face") && row.caseId && row.caseId !== "-") {
      caseDisplay = `<span class="cfop-slot-tag">${renderColorDotHtml(row.caseId)} ${escapeHtml(row.caseId)}</span>`;
    } else if (row.phase.startsWith("f2l") && row.phase !== "f2lTotal") {
      caseDisplay = `<span class="cfop-slot-tag">${escapeHtml(row.caseId || "-")}</span>`;
    } else if (row.phase === "auf") {
      caseDisplay = row.caseId && row.caseId !== "None"
        ? `<code class="cfop-setup-code">${escapeHtml(row.caseId)}</code>`
        : `<span class="cfop-slot-tag">None</span>`;
    } else if (isHandlingRow || row.phase === "cubeTotal") {
      caseDisplay = `<span class="cfop-slot-tag">${escapeHtml(row.caseId || "-")}</span>`;
    }

    const recogTxt = (isNoRecogPhase(row.phase) || row.phase === "auf" || isHandlingRow)
      ? `<span class="cfop-muted-dash">-</span>`
      : formatCfopSplitMs(row.recogMs);

    const execTxt = isHandlingRow
      ? `<span class="cfop-muted-dash">-</span>`
      : formatCfopSplitMs(row.execMs);

    const movesTxt = row.moveCount != null
      ? `${row.moveCount}${detailed && row.tps ? ` <small class="cfop-sub-meta">(${row.tps} TPS)</small>` : ""}`
      : "-";

    const pauseTxt = isHandlingRow
      ? `<span class="cfop-muted-dash">-</span>`
      : (row.pauseCount > 0
          ? `<span class="pause-cell-warn">${row.pauseCount} <small>(${formatCfopSplitMs(row.pauseMs)})</small></span>`
          : `<span class="pause-cell-clean">0</span>`);

    const reconStr = row.moves || row.execMoves || "";
    const reconTxt = (isSummaryRow || isHandlingRow)
      ? `<span class="cfop-muted-dash">-</span>`
      : (reconStr ? `<code class="cfop-recon-code">${escapeHtml(reconStr)}</code>` : `<span class="cfop-muted-dash">-</span>`);

    return `
      <tr class="cfop-step-row cfop-row-${row.phase} ${isSummaryRow ? "cfop-row-f2l-summary" : ""}">
        <td class="cfop-col-step"><span class="cfop-step-badge ${stepBadgeClass}">${escapeHtml(row.label)}</span></td>
        <td class="cfop-col-case">${caseDisplay}</td>
        <td class="cfop-col-recog">${recogTxt}</td>
        <td class="cfop-col-exec">${execTxt}</td>
        <td class="cfop-col-total ${splitCmp.cls}"${splitCmp.titleAttr}>${totalTxt}</td>
        <td class="cfop-col-accum">${accumTxt}</td>
        <td class="cfop-col-moves">${movesTxt}</td>
        <td class="cfop-col-pauses">${pauseTxt}</td>
        <td class="cfop-col-recon">${reconTxt}</td>
      </tr>
    `;
  }).join("");

  const totalSolveCmp = getSplitCompareMeta("solveTotal", solveMs);

  if (basic) {
    return `
      <div class="cfop-step-table-wrap cfop-step-table-basic">
        <table class="cfop-step-breakdown-table">
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col" title="Time for this step">Total</th>
              <th scope="col" title="Accumulated solve time after this step">Accum</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr class="cfop-step-tfoot-row">
              <th scope="row">Solve Total</th>
              <td class="${totalSolveCmp.cls}"${totalSolveCmp.titleAttr}><strong>${formatCfopSplitMs(solveMs)}</strong></td>
              <td><strong>${formatCfopSplitMs(solveMs)}</strong></td>
            </tr>
          </tfoot>
        </table>
      </div>
    `;
  }

  return `
    <div class="cfop-step-table-wrap ${detailed ? "cfop-step-table-detailed" : "cfop-step-table-base"}">
      <table class="cfop-step-breakdown-table">
        <thead>
          <tr>
            <th scope="col">Step</th>
            <th scope="col">Case</th>
            <th scope="col" title="Recognition time until first non-U execution move">Recog</th>
            <th scope="col" title="Algorithm execution time">Exec</th>
            <th scope="col" title="Total time for this step (Recog + Exec)">Total</th>
            <th scope="col" title="Total accumulated solve time after this step">Accum</th>
            <th scope="col">Moves</th>
            <th scope="col" title="Pauses ≥0.40s during this step">Pauses</th>
            <th scope="col" class="cfop-th-recon">Recon</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr class="cfop-step-tfoot-row">
            <th scope="row" colspan="2">Solve Total</th>
            <td>${formatCfopSplitMs(totalRecogMs)}</td>
            <td>${formatCfopSplitMs(totalExecMs)}</td>
            <td class="${totalSolveCmp.cls}"${totalSolveCmp.titleAttr}><strong>${formatCfopSplitMs(solveMs)}</strong></td>
            <td><strong>${formatCfopSplitMs(solveMs)}</strong></td>
            <td><strong>${totalMoves}</strong>${displayTps ? ` <small class="cfop-sub-meta">(${displayTps} TPS · ${metricOpts.turnMetric.toUpperCase()})</small>` : ""}</td>
            <td>
              <span class="cfop-step-badge ${pCnt > 0 ? "cfop-step-badge-pause" : "cfop-step-badge-default"}">
                ${pCnt} (${formatCfopSplitMs(pMs)})
              </span>
            </td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}

export function renderLastSolveCfopInline(solve, { basic = false, refMedians = null, twoByTwoMethod = "cll", layerTargetFaces = undefined, turnMetric = undefined, doubleTurnDelayMs = undefined } = {}) {
  return renderCfopStepTable(solve, { detailed: false, basic, refMedians, twoByTwoMethod, layerTargetFaces, turnMetric, doubleTurnDelayMs });
}

function renderBreakdownCaseTable({
  puzzleId = "333",
  title,
  subtitle,
  items,
  badgeClass,
  trackId,
  collapseKey,
  isOpen = true,
  modeToggleHtml = "",
  sortStateByTrack = {},
  caseTags = {},
  showGroupCol = false,
  showAvgMovesCol = false,
  showLast100Col = false
}) {
  if (!items || items.length === 0) {
    return `
      <div class="cfop-case-breakdown-card stats-subwidget ${isOpen ? "" : "is-collapsed"}" data-stats-widget="${collapseKey}">
        <div class="cfop-case-breakdown-head stats-subwidget-head">
          <button type="button" class="stats-subwidget-toggle" data-stats-collapse="${collapseKey}" aria-expanded="${isOpen ? "true" : "false"}">
            <span class="chevron" aria-hidden="true"></span>
            <span class="stats-subwidget-title">${escapeHtml(title)}</span>
            <span class="cfop-case-breakdown-sub">${escapeHtml(subtitle)}</span>
          </button>
          ${modeToggleHtml}
        </div>
        <div class="stats-subwidget-body">
          <p class="cfop-case-empty">No ${escapeHtml(title)} tracked yet in this session. Solve with your Smart Cube to automatically identify cases, times, and pauses.</p>
        </div>
      </div>
    `;
  }

  const rawSort = sortStateByTrack[trackId];
  const defaultCol = showLast100Col ? "last100MedianMs" : "medianMs";
  let resolvedCol = rawSort?.col || defaultCol;
  if (!showLast100Col && (resolvedCol === "last100MedianMs" || resolvedCol === "delta100Ms")) {
    resolvedCol = "medianMs";
  }
  const sortState = { col: resolvedCol, dir: rawSort?.dir || "desc" };
  const sortedItems = sortBreakdownItems(items, sortState);
  const sortArrow = (col) => sortState.col === col ? (sortState.dir === "asc" ? " ▲" : " ▼") : "";

  // Collect top slowest non-skip drillable case IDs (Last 100 first when >100 solves)
  const weakestByMedian = [...items]
    .filter(item => !item.isSkip)
    .sort((a, b) => showLast100Col
      ? ((b.last100MedianMs ?? b.medianMs ?? 0) - (a.last100MedianMs ?? a.medianMs ?? 0))
      : ((b.medianMs || 0) - (a.medianMs || 0)));
  const weakestIds = [];
  const weakestSeen = new Set();
  for (const item of weakestByMedian) {
    const drillId = resolveDrillableCaseId(puzzleId, trackId, item.id);
    if (drillId && !weakestSeen.has(drillId)) {
      weakestSeen.add(drillId);
      weakestIds.push(drillId);
      if (weakestIds.length >= 5) break;
    }
  }
  const drillWeakestBtnHtml = weakestIds.length > 0
    ? `<button type="button" class="cfop-drill-weakest-btn" data-drill-weakest-puzzle="${escapeHtml(puzzleId)}" data-drill-weakest-track="${escapeHtml(trackId)}" data-drill-weakest-ids="${escapeHtml(weakestIds.join(","))}" title="Start Smart Cube Alg Drill on your ${weakestIds.length} slowest ${escapeHtml(title)}">⚡ Drill Weakest (${weakestIds.length})</button>`
    : "";

  const rowsHtml = sortedItems.map((item) => {
    const rawTag = ["learning", "review", "mastered"].includes(caseTags?.[item.id]) ? caseTags[item.id] : "none";
    const tagLabel = TAG_LABELS[rawTag] || "+ Tag";
    const tagBtnHtml = `<button type="button" class="cfop-case-tag-btn tag-${rawTag}" data-case-tag-id="${escapeHtml(item.id)}" data-tooltip="Click to cycle study tag (Pending → Learning → Review → Mastered)" aria-label="Study tag for ${escapeHtml(item.shortName)}: ${escapeHtml(tagLabel)}">${escapeHtml(tagLabel)}</button>`;
    const drillCaseId = item.isSkip ? null : resolveDrillableCaseId(puzzleId, trackId, item.id);
    const caseBadgeHtml = drillCaseId
      ? `<button type="button" class="cfop-drill-case-btn badge ${badgeClass}" data-drill-puzzle="${escapeHtml(puzzleId)}" data-drill-track="${escapeHtml(trackId)}" data-drill-case-id="${escapeHtml(drillCaseId)}" title="Click to start drilling ${escapeHtml(item.shortName)}"><strong>${escapeHtml(item.shortName)}</strong></button>`
      : `<span class="badge ${badgeClass}"><strong>${escapeHtml(item.shortName)}</strong></span>`;
    const svgDiagram = item.isSkip
      ? `<span class="cfop-slot-tag">Solved</span>`
      : getCachedCaseSvg(puzzleId, trackId, item.svgCaseId || item.id);
    const solvesBtnHtml = `<button type="button" class="cfop-case-solves-btn" data-case-solves-btn="1" data-case-solves-puzzle="${escapeHtml(puzzleId)}" data-case-solves-track="${escapeHtml(trackId)}" data-case-solves-id="${escapeHtml(item.id)}" data-case-solves-label="${escapeHtml(item.shortName)}" data-case-solves-name="${escapeHtml(item.name || item.shortName)}" data-case-solves-svg="${escapeHtml(item.svgCaseId || item.id)}" title="Inspect all ${item.attempts} solve${item.attempts === 1 ? "" : "s"} for ${escapeHtml(item.shortName)} (Recog, Exec, Moves, Pauses)">${item.attempts} <span aria-hidden="true">&#x2197;</span></button>`;
    let last100CellsHtml = "";
    if (showLast100Col) {
      const l100Td = item.last100MedianMs != null
        ? `<td title="${escapeHtml(`Median in last 100 solves (${item.last100Attempts} solve${item.last100Attempts === 1 ? "" : "s"})`)}"><strong>${formatCfopSplitMs(item.last100MedianMs)}</strong> <small class="cfop-sub-meta">(${item.last100Attempts})</small></td>`
        : `<td><span class="cfop-muted-dash" title="Not seen in the last 100 solves">-</span></td>`;
      let vsSessTd;
      if (item.delta100) {
        const d = item.delta100;
        const tone = d.direction === "same" ? "neutral" : (d.direction === "faster" ? "better" : "worse");
        const pctText = d.formattedPct && d.direction !== "same" ? ` (${d.formattedPct})` : "";
        const tip = `Last 100 median (${formatCfopSplitMs(item.last100MedianMs)}, ${item.last100Attempts} solve${item.last100Attempts === 1 ? "" : "s"}) vs Session median (${formatCfopSplitMs(item.medianMs)}): ${d.formattedDelta}${pctText}`;
        vsSessTd = `
          <td class="cfop-delta-cell cfop-delta-${tone}" title="${escapeHtml(tip)}">
            <span class="cfop-delta-badge cfop-delta-${tone}">${escapeHtml(d.formattedDelta)}${escapeHtml(pctText)}</span>
          </td>
        `;
      } else {
        vsSessTd = `<td><span class="cfop-muted-dash" title="Not seen in the last 100 solves">-</span></td>`;
      }
      last100CellsHtml = `${l100Td}${vsSessTd}<td>${formatCfopSplitMs(item.medianMs)}</td>`;
    } else {
      last100CellsHtml = `<td><strong>${formatCfopSplitMs(item.medianMs)}</strong></td>`;
    }
    const medPauseCount = item.medianPauseCount ?? item.avgPauseCount ?? 0;
    const medPauseMs = item.medianPauseMs ?? item.avgPauseMs ?? 0;
    const medRecogMs = item.medianRecogMs ?? item.avgRecogMs ?? 0;
    const medMoves = item.medianMoves ?? item.avgMoves ?? null;
    return `
      <tr class="cfop-case-row-clickable" data-case-solves-puzzle="${escapeHtml(puzzleId)}" data-case-solves-track="${escapeHtml(trackId)}" data-case-solves-id="${escapeHtml(item.id)}" data-case-solves-label="${escapeHtml(item.shortName)}" data-case-solves-name="${escapeHtml(item.name || item.shortName)}" data-case-solves-svg="${escapeHtml(item.svgCaseId || item.id)}">
        <td class="cfop-case-id-cell">
          ${caseBadgeHtml}
          ${tagBtnHtml}
        </td>
        <td class="case-svg-cell"><div class="case-table-svg">${svgDiagram}</div></td>
        ${showGroupCol ? `<td class="cfop-case-group-cell">${escapeHtml(item.group)}</td>` : ""}
        <td>${solvesBtnHtml}</td>
        ${last100CellsHtml}
        <td><strong>${formatCfopSplitMs(item.trimMeanMs)}</strong></td>
        <td>${formatCfopSplitMs(item.bestMs)}</td>
        <td>${formatCfopSplitMs(item.worstMs)}</td>
        <td class="${medPauseCount > 0 ? "pause-cell-warn" : ""}" title="${escapeHtml(`Trim 10%: ${item.trimPauseCount ?? "-"} (${formatCfopSplitMs(item.trimPauseMs)})`)}">
          ${medPauseCount} <small>(${formatCfopSplitMs(medPauseMs)})</small>
        </td>
        <td title="${escapeHtml(`Trim 10% Recog: ${formatCfopSplitMs(item.trimRecogMs)}`)}">${formatCfopSplitMs(medRecogMs)}</td>
        ${showAvgMovesCol ? `<td title="${escapeHtml(`Trim 10% Moves: ${item.trimMoves != null ? item.trimMoves : "-"}`)}">${medMoves != null ? medMoves : "-"}</td>` : ""}
      </tr>
    `;
  }).join("");

  return `
    <div class="cfop-case-breakdown-card stats-subwidget ${isOpen ? "" : "is-collapsed"}" data-stats-widget="${collapseKey}">
      <div class="cfop-case-breakdown-head stats-subwidget-head">
        <button type="button" class="stats-subwidget-toggle" data-stats-collapse="${collapseKey}" aria-expanded="${isOpen ? "true" : "false"}">
          <span class="chevron" aria-hidden="true"></span>
          <span class="stats-subwidget-title">${escapeHtml(title)} (${items.length} case${items.length === 1 ? "" : "s"} solved)</span>
          <span class="cfop-case-breakdown-sub">${escapeHtml(subtitle)}</span>
        </button>
        <div class="cfop-card-head-actions">
          ${drillWeakestBtnHtml}
          ${modeToggleHtml}
        </div>
      </div>
      <div class="stats-subwidget-body">
        <div class="cfop-table-scroll">
          <table class="layer-log-table cfop-cases-table" data-breakdown-track="${trackId}">
            <thead>
              <tr>
                <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="shortName">Case<span class="sort-icon">${sortArrow("shortName")}</span></th>
                <th scope="col">Cube</th>
                ${showGroupCol ? `<th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="group">Group<span class="sort-icon">${sortArrow("group")}</span></th>` : ""}
                <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="attempts">Solves<span class="sort-icon">${sortArrow("attempts")}</span></th>
                ${showLast100Col ? `
                  <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="last100MedianMs" title="Median time in the last 100 solves (default sort)">Last 100 Med<span class="sort-icon">${sortArrow("last100MedianMs")}</span></th>
                  <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="delta100Ms" title="Last 100 median vs overall session median (click to sort by change)">vs Session<span class="sort-icon">${sortArrow("delta100Ms")}</span></th>
                  <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="medianMs" title="Overall session median time">Session Med<span class="sort-icon">${sortArrow("medianMs")}</span></th>
                ` : `<th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="medianMs" title="Median time (1st priority)">Median<span class="sort-icon">${sortArrow("medianMs")}</span></th>`}
                <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="trimMeanMs" title="Trimmed mean (excludes top & bottom 10%)">Trim 10%<span class="sort-icon">${sortArrow("trimMeanMs")}</span></th>
                <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="bestMs">Best<span class="sort-icon">${sortArrow("bestMs")}</span></th>
                <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="worstMs">Worst<span class="sort-icon">${sortArrow("worstMs")}</span></th>
                <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="medianPauseMs" title="Median pauses (≥0.40s) and median pause time per case">Pauses (Med)<span class="sort-icon">${sortArrow("medianPauseMs")}</span></th>
                <th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="medianRecogMs" title="Median pre-algorithm recognition / AUF time">Recog (Med)<span class="sort-icon">${sortArrow("medianRecogMs")}</span></th>
                ${showAvgMovesCol ? `<th scope="col" class="sortable" data-breakdown-track="${trackId}" data-breakdown-sort="medianMoves" title="Median move count">Moves (Med)<span class="sort-icon">${sortArrow("medianMoves")}</span></th>` : ""}
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

export function renderOllPllCasesBreakdownHtml(solvesList, { ollOpen = true, pllOpen = true, sortStateByTrack = {}, caseTags = {}, llAnalyticsMode = "full", ollMode = null, pllMode = null, turnMetric = undefined, doubleTurnDelayMs = undefined } = {}) {
  const metricOpts = {
    turnMetric: sanitizeTurnMetric(turnMetric),
    doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(doubleTurnDelayMs)
  };
  const legacyMode = llAnalyticsMode === "2look" ? "2look" : "full";
  const resolvedOllMode = ollMode ? (ollMode === "2look" ? "2look" : "full") : legacyMode;
  const resolvedPllMode = pllMode ? (pllMode === "2look" ? "2look" : "full") : legacyMode;
  const { ollCases: rawOllStats, pllCases: rawPllStats } = computeOllPllCaseStats(solvesList, {
    ollMode: resolvedOllMode,
    pllMode: resolvedPllMode,
    ...metricOpts
  });
  const hasLast100 = Array.isArray(solvesList) && solvesList.length > 100;
  let ollStats = rawOllStats;
  let pllStats = rawPllStats;
  if (hasLast100) {
    const recentStats = computeOllPllCaseStats(solvesList.slice(-100), {
      ollMode: resolvedOllMode,
      pllMode: resolvedPllMode,
      ...metricOpts
    });
    ollStats = attachLast100Comparison(rawOllStats, recentStats.ollCases);
    pllStats = attachLast100Comparison(rawPllStats, recentStats.pllCases);
  }

  const ollTitle = resolvedOllMode === "2look" ? "OLL Cases (2-Look)" : "OLL Cases";
  const ollSub = resolvedOllMode === "2look"
    ? "Merged 2-Look Edge Orientation (Dot/Line/L) + 7 OCLL Corners"
    : "Orientation of the Last Layer — Median, Trim 10% & Pauses per Case";
  const pllTitle = resolvedPllMode === "2look" ? "PLL Cases (2-Look)" : "PLL Cases";
  const pllSub = resolvedPllMode === "2look"
    ? "Merged 2-Look Corner Swap (Adj/Diag) + 4 Edge EPLLs"
    : "Permutation of the Last Layer — Median, Trim 10% & Pauses per Case";

  const ollModeHtml = `
    <div class="cfop-metric-pills ll-analytics-mode-group" role="group" aria-label="OLL case grouping">
      <button type="button" class="cfop-metric-pill ${resolvedOllMode === "full" ? "active" : ""}" data-oll-mode="full" aria-pressed="${resolvedOllMode === "full" ? "true" : "false"}" title="Track all 57 OLL cases individually">Full (57)</button>
      <button type="button" class="cfop-metric-pill ${resolvedOllMode === "2look" ? "active" : ""}" data-oll-mode="2look" aria-pressed="${resolvedOllMode === "2look" ? "true" : "false"}" title="Merge non-OCLL OLLs into EO shapes (Dot/Line/L)">2-Look</button>
    </div>
  `;
  const pllModeHtml = `
    <div class="cfop-metric-pills ll-analytics-mode-group" role="group" aria-label="PLL case grouping">
      <button type="button" class="cfop-metric-pill ${resolvedPllMode === "full" ? "active" : ""}" data-pll-mode="full" aria-pressed="${resolvedPllMode === "full" ? "true" : "false"}" title="Track all 21 PLL cases individually">Full (21)</button>
      <button type="button" class="cfop-metric-pill ${resolvedPllMode === "2look" ? "active" : ""}" data-pll-mode="2look" aria-pressed="${resolvedPllMode === "2look" ? "true" : "false"}" title="Merge corner PLLs into Adj/Diag and track 4 EPLLs individually">2-Look</button>
    </div>
  `;

  return `
    <div class="cfop-cases-improvement-section">
      <div class="layer-log-header" style="margin-top: 20px;">
        <div class="layer-log-title-wrap">
          <h3 class="layer-log-title">3x3 OLL &amp; PLL Case Performance &amp; Pauses (Where to Improve)</h3>
          <span class="layer-log-hint">Sorted by slowest ${hasLast100 ? "Last 100 Median" : "Median"} first · Click a row or Solves count to inspect solves · Click badge to drill</span>
        </div>
      </div>
      <div class="cfop-cases-grid">
        ${renderBreakdownCaseTable({
          puzzleId: "333",
          title: ollTitle,
          subtitle: ollSub,
          items: ollStats,
          badgeClass: "badge-oll-case",
          trackId: "oll",
          collapseKey: "ollCases",
          isOpen: ollOpen,
          modeToggleHtml: ollModeHtml,
          sortStateByTrack,
          caseTags,
          showGroupCol: true,
          showLast100Col: hasLast100
        })}
        ${renderBreakdownCaseTable({
          puzzleId: "333",
          title: pllTitle,
          subtitle: pllSub,
          items: pllStats,
          badgeClass: "badge-pll-case",
          trackId: "pll",
          collapseKey: "pllCases",
          isOpen: pllOpen,
          modeToggleHtml: pllModeHtml,
          sortStateByTrack,
          caseTags,
          showGroupCol: false,
          showLast100Col: hasLast100
        })}
      </div>
    </div>
  `;
}

export function renderFirstLayerMoveHistogramHtml(moveDistribution = [], medianMoves = null, phaseLabel = "1st Layer") {
  if (!Array.isArray(moveDistribution) || moveDistribution.length === 0) {
    return "";
  }
  const totalCount = moveDistribution.reduce((acc, b) => acc + b.count, 0);
  const peak = Math.max(1, ...moveDistribution.map(b => b.count));
  const totalSlots = moveDistribution.length;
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

  const barsHtml = moveDistribution.map((b, i) => {
    const barH = b.count > 0 ? Math.max(3, (b.count / peak) * plotH) : 0;
    const x = padL + i * slotW + (slotW - barW) / 2;
    const y = padT + plotH - barH;
    const cx = x + barW / 2;
    const titleTxt = `${b.movesLabel} (${b.count} solve${b.count === 1 ? "" : "s"}, ${b.pct}%${b.medianMs != null ? `, Med ${formatCfopSplitMs(b.medianMs)}` : ""})`;
    const cls = b.isOutlier ? "chart-hist-bar chart-hist-bar-outlier" : "chart-hist-bar";
    return `
      <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="3" class="${cls}">
        <title>${escapeHtml(titleTxt)}</title>
      </rect>
      ${b.count > 0 ? `<text x="${cx.toFixed(1)}" y="${(y - 4).toFixed(1)}" class="chart-hist-count" text-anchor="middle">${b.count}</text>` : ""}
      <text x="${cx.toFixed(1)}" y="${h - 6}" class="chart-axis-text" text-anchor="middle">${escapeHtml(b.movesLabel)}</text>
    `;
  }).join("");

  let refLineHtml = "";
  if (medianMoves != null && Number.isFinite(medianMoves)) {
    const exactIdx = moveDistribution.findIndex(b => !b.isOutlier && b.moves === Math.round(medianMoves));
    if (exactIdx >= 0) {
      const rx = padL + exactIdx * slotW + slotW / 2;
      refLineHtml = `
        <line x1="${rx.toFixed(1)}" y1="${padT - 3}" x2="${rx.toFixed(1)}" y2="${padT + plotH}" class="chart-ref-median">
          <title>${escapeHtml(`Median: ${medianMoves} moves`)}</title>
        </line>
      `;
    }
  }

  return `
    <div class="stats-chart-card case-solves-hist-card">
      <div class="stats-chart-head">
        <span class="stats-chart-title">${escapeHtml(phaseLabel)} Move Count Distribution <small class="cfop-sub-meta">(${totalCount} solves)</small></span>
        <span class="stats-chart-legend">
          ${medianMoves != null ? `<span class="chart-leg-item"><i class="chart-swatch swatch-median"></i>Median ${medianMoves}m</span>` : ""}
        </span>
      </div>
      <svg class="stats-chart-svg case-solves-hist-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escapeHtml(phaseLabel)} move distribution histogram">
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" class="chart-grid-line" />
        ${barsHtml}
        ${refLineHtml}
      </svg>
    </div>
  `;
}

function renderBadFirstLayerSolvesSectionHtml(solvesList, {
  phaseLabel = "1st Layer",
  twoByTwoMethod = "cll",
  layerTargetFaces = null,
  metricOpts = {},
  solveEntries = null,
  badLimit = 10,
  badSort = "moves",
  badShowHidden = false
} = {}) {
  const badData = collectBadFirstLayerSolves(solvesList, {
    solveEntries,
    twoByTwoMethod,
    layerTargetFaces,
    ...metricOpts,
    sortBy: badSort,
    limit: badLimit,
    showHidden: badShowHidden
  });
  if (!badData || badData.totalAnalyzed === 0) return "";

  const availableTotal = badData.showHidden ? badData.totalAnalyzed : badData.visibleCount;
  const limitOptionsHtml = BAD_FIRST_LAYER_LIMIT_OPTIONS.map(opt => {
    const label = opt === 0 ? `All (${availableTotal})` : String(opt);
    const selected = opt === badData.limit ? "selected" : "";
    return `<option value="${opt}" ${selected}>${escapeHtml(label)}</option>`;
  }).join("");

  const rowsHtml = badData.items.map(item => {
    const rawSeq = item.layerMoves || "-";
    const shortSeq = rawSeq.length > 32 ? `${rawSeq.slice(0, 31)}…` : rawSeq;
    const rawScr = item.scramble || "-";
    const shortScr = rawScr.length > 28 ? `${rawScr.slice(0, 27)}…` : rawScr;
    return `
      <tr class="first-layer-bad-row ${item.hidden ? "is-hidden-reviewed" : ""}" data-fl-inspect-index="${item.origIdx}" data-fl-inspect-num="${item.num}" title="Click to inspect better ${escapeHtml(phaseLabel)} options for solve #${item.num}">
        <td>
          <strong>#${item.num}</strong>
          ${item.hidden ? '<span class="badge badge-subtle">Hidden</span>' : ""}
        </td>
        <td class="first-layer-color-cell">${renderColorDotHtml(item.color)}<span>${escapeHtml(item.color)}</span></td>
        <td><strong>${item.moveCount}m</strong></td>
        <td><strong>${formatCfopSplitMs(item.ms)}</strong></td>
        <td class="first-layer-bad-moves-cell" title="${escapeHtml(rawSeq)}"><code>${escapeHtml(shortSeq)}</code></td>
        <td class="first-layer-bad-moves-cell" title="${escapeHtml(rawScr)}"><code>${escapeHtml(shortScr)}</code></td>
        <td>
          <div class="first-layer-bad-actions">
            <button type="button" class="btn btn-xs btn-secondary first-layer-bad-inspect-btn" data-fl-inspect-index="${item.origIdx}" data-fl-inspect-num="${item.num}" title="Inspect optimal ${escapeHtml(phaseLabel)} options for this scramble">Options</button>
            <button type="button" class="btn btn-xs btn-subtle first-layer-bad-hide-btn" data-fl-hide-index="${item.origIdx}" data-fl-hide-num="${item.num}" data-fl-hide-action="${item.hidden ? "unhide" : "hide"}" title="${item.hidden ? "Restore this solve to the review list" : "Hide this solve from the bad list after inspecting"}">${item.hidden ? "Unhide" : "Hide"}</button>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  const bodyContent = badData.items.length > 0
    ? `
      <div class="cfop-table-scroll first-layer-bad-scroll">
        <table class="layer-log-table cfop-cases-table first-layer-bad-table">
          <thead>
            <tr>
              <th scope="col">#</th>
              <th scope="col">Color</th>
              <th scope="col">Moves</th>
              <th scope="col">Time</th>
              <th scope="col">Your ${escapeHtml(phaseLabel)}</th>
              <th scope="col">Scramble</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `
    : `<div class="first-layer-bad-empty">All ${badData.hiddenCount} solve${badData.hiddenCount === 1 ? " has" : "s have"} been reviewed and hidden. Click <strong>Show Hidden (${badData.hiddenCount})</strong> to inspect them again.</div>`;

  const shownCountText = `Showing ${badData.items.length} of ${availableTotal}`;
  const hiddenCountText = badData.hiddenCount > 0 ? ` · ${badData.hiddenCount} hidden` : "";

  return `
    <div class="first-layer-bad-section">
      <div class="first-layer-bad-head">
        <div>
          <h4 class="first-layer-bad-title">Bad ${escapeHtml(phaseLabel)} Solves to Review</h4>
          <span class="cfop-sub-meta">Click any row or Options to see shorter optimal ${escapeHtml(phaseLabel.toLowerCase())} solutions · Hide after reviewing</span>
        </div>
      </div>
      <div class="ui-filter-bar first-layer-bad-toolbar" role="region" aria-label="Filter bad ${escapeHtml(phaseLabel)} solves">
        <div class="first-layer-bad-filter-controls">
          <span class="ui-filter-bar-label">Filter</span>
          <label class="first-layer-bad-select-label" for="firstLayerBadLimitSelect">
            <span>Show:</span>
            <select id="firstLayerBadLimitSelect" class="sim-select" aria-label="Number of bad ${escapeHtml(phaseLabel)} solves to display">${limitOptionsHtml}</select>
          </label>
          <div class="ui-seg-group" role="radiogroup" aria-label="Rank bad solves by">
            <button type="button" class="ui-seg-btn ${badData.sortBy === "moves" ? "active" : ""}" data-fl-bad-sort="moves" role="radio" aria-checked="${badData.sortBy === "moves" ? "true" : "false"}">Most Moves</button>
            <button type="button" class="ui-seg-btn ${badData.sortBy === "time" ? "active" : ""}" data-fl-bad-sort="time" role="radio" aria-checked="${badData.sortBy === "time" ? "true" : "false"}">Slowest</button>
          </div>
        </div>
        <div class="ui-action-group">
          <span class="cfop-sub-meta">${escapeHtml(shownCountText + hiddenCountText)}</span>
          ${badData.hiddenCount > 0 ? `<button type="button" class="btn btn-xs btn-subtle" data-fl-bad-toggle-hidden="1">${badData.showHidden ? "Hide Reviewed" : `Show Hidden (${badData.hiddenCount})`}</button>` : ""}
          ${badData.showHidden && badData.hiddenCount > 0 ? `<button type="button" class="btn btn-xs btn-subtle" data-fl-bad-unhide-all="1" title="Restore all hidden solves to the review list">Unhide All</button>` : ""}
        </div>
      </div>
      ${bodyContent}
    </div>
  `;
}

export function renderFirstLayerBreakdownHtml(solvesList, {
  isOpen = true,
  twoByTwoMethod = "cll",
  layerTargetFaces = null,
  turnMetric = undefined,
  doubleTurnDelayMs = undefined,
  solveEntries = null,
  badLimit = 10,
  badSort = "moves",
  badShowHidden = false,
  scope = "auto"
} = {}) {
  const metricOpts = {
    turnMetric: sanitizeTurnMetric(turnMetric),
    doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(doubleTurnDelayMs)
  };
  const hasLast100 = Array.isArray(solvesList) && solvesList.length > 100;
  const effectiveScope = hasLast100 ? (scope === "all" ? "all" : "last100") : "all";
  const scopedSolves = effectiveScope === "last100" ? solvesList.slice(-100) : solvesList;
  const scopedEntries = (effectiveScope === "last100" && Array.isArray(solveEntries))
    ? solveEntries.slice(-100)
    : solveEntries;

  const stats = computeFirstLayerStats(scopedSolves, {
    twoByTwoMethod,
    layerTargetFaces,
    ...metricOpts
  });
  if (!stats || stats.totalSolves === 0) {
    return "";
  }
  const allStats = (effectiveScope === "last100")
    ? computeFirstLayerStats(solvesList, { twoByTwoMethod, layerTargetFaces, ...metricOpts })
    : null;
  const scopeToggleHtml = hasLast100
    ? `
      <div class="cfop-metric-pills" role="group" aria-label="1st Layer breakdown scope">
        <button type="button" class="cfop-metric-pill ${effectiveScope === "last100" ? "active" : ""}" data-fl-scope="last100" aria-pressed="${effectiveScope === "last100" ? "true" : "false"}">Last 100</button>
        <button type="button" class="cfop-metric-pill ${effectiveScope === "all" ? "active" : ""}" data-fl-scope="all" aria-pressed="${effectiveScope === "all" ? "true" : "false"}">All (${solvesList.length.toLocaleString()})</button>
      </div>
    `
    : "";

  const metricTag = metricOpts.turnMetric.toUpperCase();
  const colorRowsHtml = stats.byColor.map(row => `
    <tr>
      <td class="first-layer-color-cell">${renderColorDotHtml(row.color)}<strong>${escapeHtml(row.color)}</strong></td>
      <td>${row.count}</td>
      <td><small class="cfop-sub-meta">${row.sharePct}%</small></td>
      <td><strong>${formatCfopSplitMs(row.medianMs)}</strong></td>
      <td><strong>${formatCfopSplitMs(row.trimMeanMs)}</strong></td>
      <td>${formatCfopSplitMs(row.bestMs)}</td>
      <td>${formatCfopSplitMs(row.worstMs)}</td>
      <td>${row.medianMoves != null ? row.medianMoves : "-"}</td>
      <td>${row.trimMoves != null ? row.trimMoves : "-"}</td>
      <td>${row.medianTps != null ? `${row.medianTps}` : "-"}</td>
    </tr>
  `).join("");

  const titleCountMeta = effectiveScope === "last100"
    ? `Last 100 of ${solvesList.length.toLocaleString()}`
    : `${stats.totalSolves} solve${stats.totalSolves === 1 ? "" : "s"}`;

  return `
    <div class="cfop-cases-improvement-section first-layer-breakdown-section">
      <div class="cfop-case-breakdown-card stats-subwidget ${isOpen ? "" : "is-collapsed"}" data-stats-widget="firstLayerBreakdown">
        <div class="cfop-case-breakdown-head stats-subwidget-head">
          <button type="button" class="stats-subwidget-toggle" data-stats-collapse="firstLayerBreakdown" aria-expanded="${isOpen ? "true" : "false"}">
            <span class="chevron" aria-hidden="true"></span>
            <span class="stats-subwidget-title">2x2 ${escapeHtml(stats.phaseLabel)} Breakdown (${titleCountMeta})</span>
            <span class="cfop-case-breakdown-sub">By color, move count (${metricTag}), time &amp; move distributions — Median &amp; Trim 10%</span>
          </button>
          ${scopeToggleHtml}
        </div>
        <div class="stats-subwidget-body">
          <div class="first-layer-summary-grid">
            <div class="case-solves-stat"><span class="case-solves-stat-label">Solves</span><strong class="case-solves-stat-val">${stats.totalSolves}</strong></div>
            <div class="case-solves-stat is-median"><span class="case-solves-stat-label">${effectiveScope === "last100" ? "Last 100 Med" : "Median"}</span><strong class="case-solves-stat-val">${formatCfopSplitMs(stats.medianMs)}${allStats?.medianMs != null ? ` <small class="cfop-sub-meta">(All: ${formatCfopSplitMs(allStats.medianMs)})</small>` : ""}</strong></div>
            <div class="case-solves-stat is-trim"><span class="case-solves-stat-label">Trim 10%</span><strong class="case-solves-stat-val">${formatCfopSplitMs(stats.trimMeanMs)}</strong></div>
            <div class="case-solves-stat is-best"><span class="case-solves-stat-label">Best / Worst</span><strong class="case-solves-stat-val">${formatCfopSplitMs(stats.bestMs)} <small class="cfop-sub-meta">/ ${formatCfopSplitMs(stats.worstMs)}</small></strong></div>
            <div class="case-solves-stat"><span class="case-solves-stat-label">Moves (${metricTag}) Med / Trim</span><strong class="case-solves-stat-val">${stats.medianMoves ?? "-"} <small class="cfop-sub-meta">/ ${stats.trimMoves ?? "-"}</small></strong></div>
            <div class="case-solves-stat"><span class="case-solves-stat-label">TPS Med / Trim</span><strong class="case-solves-stat-val">${stats.medianTps ?? "-"} <small class="cfop-sub-meta">/ ${stats.trimTps ?? "-"}</small></strong></div>
          </div>
          <div class="first-layer-charts-grid">
            ${renderCaseSolvesHistogramHtml(stats.times, { medianMs: stats.medianMs, trimMeanMs: stats.trimMeanMs, title: `${stats.phaseLabel} Time Distribution` })}
            ${renderFirstLayerMoveHistogramHtml(stats.moveDistribution, stats.medianMoves, stats.phaseLabel)}
          </div>
          <div class="cfop-table-scroll">
            <table class="layer-log-table cfop-cases-table first-layer-color-table">
              <thead>
                <tr>
                  <th scope="col">Color</th>
                  <th scope="col">Solves</th>
                  <th scope="col">Share</th>
                  <th scope="col">Median</th>
                  <th scope="col">Trim 10%</th>
                  <th scope="col">Best</th>
                  <th scope="col">Worst</th>
                  <th scope="col">Moves (Med)</th>
                  <th scope="col">Moves (Trim)</th>
                  <th scope="col">TPS (Med)</th>
                </tr>
              </thead>
              <tbody>${colorRowsHtml}</tbody>
            </table>
          </div>
          ${renderBadFirstLayerSolvesSectionHtml(scopedSolves, {
            phaseLabel: stats.phaseLabel,
            twoByTwoMethod,
            layerTargetFaces,
            metricOpts,
            solveEntries: scopedEntries,
            badLimit,
            badSort,
            badShowHidden
          })}
        </div>
      </div>
    </div>
  `;
}

export function renderCllCasesBreakdownHtml(solvesList, { cllOpen = true, sortStateByTrack = {}, caseTags = {}, twoByTwoMethod = "cll", layerTargetFaces = undefined, turnMetric = undefined, doubleTurnDelayMs = undefined } = {}) {
  const metricOpts = {
    layerTargetFaces,
    turnMetric: sanitizeTurnMetric(turnMetric),
    doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(doubleTurnDelayMs)
  };
  const rawCllStats = computeCllCaseStats(solvesList, { twoByTwoMethod, ...metricOpts });
  const hasLast100 = Array.isArray(solvesList) && solvesList.length > 100;
  const cllStats = hasLast100
    ? attachLast100Comparison(rawCllStats, computeCllCaseStats(solvesList.slice(-100), { twoByTwoMethod, ...metricOpts }))
    : rawCllStats;
  const methodToggleHtml = `
    <div class="cfop-metric-pills ll-analytics-mode-group" role="group" aria-label="2x2 alg set method">
      <button type="button" class="cfop-metric-pill ${twoByTwoMethod === "cll" ? "active" : ""}" data-two-method="cll" aria-pressed="${twoByTwoMethod === "cll" ? "true" : "false"}" title="Analyze 2x2 solves as 1st Layer + CLL">CLL</button>
      <button type="button" class="cfop-metric-pill ${twoByTwoMethod === "auto" ? "active" : ""}" data-two-method="auto" aria-pressed="${twoByTwoMethod === "auto" ? "true" : "false"}" title="Auto-detect CLL vs Ortega per solve">Auto</button>
      <button type="button" class="cfop-metric-pill ${twoByTwoMethod === "ortega" ? "active" : ""}" data-two-method="ortega" aria-pressed="${twoByTwoMethod === "ortega" ? "true" : "false"}" title="Analyze 2x2 solves as 1st Face + OLL + PBL">Ortega</button>
    </div>
  `;

  return `
    <div class="cfop-cases-improvement-section">
      <div class="layer-log-header" style="margin-top: 20px;">
        <div class="layer-log-title-wrap">
          <h3 class="layer-log-title">2x2 CLL Case Performance &amp; Pauses (Where to Improve)</h3>
          <span class="layer-log-hint">Color-neutral 1st Layer + CLL · Sorted by slowest ${hasLast100 ? "Last 100 Median" : "Median"} first · Click a row or Solves count to inspect solves · Click badge to drill</span>
        </div>
      </div>
      <div class="cfop-cases-grid">
        ${renderBreakdownCaseTable({
          puzzleId: "222",
          title: "CLL Cases",
          subtitle: "Corners of the Last Layer — Median, Trim 10%, Recog & Moves per Case",
          items: cllStats,
          badgeClass: "badge-pll-case",
          trackId: "cll",
          collapseKey: "ollCases",
          isOpen: cllOpen,
          modeToggleHtml: methodToggleHtml,
          sortStateByTrack,
          caseTags,
          showGroupCol: true,
          showAvgMovesCol: true,
          showLast100Col: hasLast100
        })}
      </div>
    </div>
  `;
}
