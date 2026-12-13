import { ICON_PLAY, ICON_RESET_ANGLE } from '../../ui/transportIcons.js';
// Pure formatting, cell rendering, and cache-key helpers for SessionLogView

import { computeMedianDelta, countMovesForMetric } from '../../services/solveStats.js';
import {
  escapeHtml,
  formatSolveTime,
  formatCfopSplitMs
} from '../../services/htmlUtils.js';

export function formatPauseSummary(countVal, msVal) {
  return countVal == null ? "-" : `${countVal} (${formatCfopSplitMs(msVal || 0)})`;
}

export function getSolveCubeMs(sv) {
  if (!sv) return null;
  if (typeof sv.cubeMs === "number" && Number.isFinite(sv.cubeMs)) return sv.cubeMs;
  if (Array.isArray(sv.moves) && sv.moves.length > 0) {
    const raw = sv.rawMs != null && Number.isFinite(sv.rawMs) ? sv.rawMs : sv.ms;
    return Number.isFinite(raw) ? raw : null;
  }
  return null;
}

export function computeDisplayTps(sv, metricOpts = {}) {
  if (Array.isArray(sv?.moves) && sv.moves.length > 0) {
    const mv = countMovesForMetric(sv.moves, metricOpts);
    const cubeMs = getSolveCubeMs(sv) ?? sv.rawMs ?? sv.ms ?? 0;
    if (cubeMs > 0) return (mv / (cubeMs / 1000)).toFixed(2);
  }
  return sv?.tps || null;
}

export function buildSessionAnalyticsCacheKey({
  sess,
  sessPuzzle,
  sessSolves = [],
  windowOffset = 0,
  sessionLogFilter = "all",
  isAdvanced = false,
  is2x2Puzzle = false,
  twoByTwoMethod = "cll",
  layerTargetFaces = [],
  metricOpts = {},
  cfopReady = false,
  twoByTwoReady = false
} = {}) {
  let modSum = 0;
  let penSum = 0;
  let analyzedCount = 0;
  for (let i = 0; i < sessSolves.length; i++) {
    const sv = sessSolves[i];
    if (!sv) continue;
    modSum += Number(sv.updatedAt || sv.at || 0);
    if (sv.penalty === "+2") penSum += 1;
    else if (sv.penalty === "DNF") penSum += 2;
    if (sv.cfop || sv.twoByTwo) analyzedCount += 1;
  }
  const firstWinSv = sessSolves[0];
  const lastWinSv = sessSolves[sessSolves.length - 1];
  return [
    sess?.id || "",
    sessPuzzle || "",
    sessSolves.length,
    windowOffset,
    modSum,
    penSum,
    analyzedCount,
    firstWinSv?.uid || firstWinSv?.id || "",
    Number(firstWinSv?.ms ?? -1),
    lastWinSv?.uid || lastWinSv?.id || "",
    Number(lastWinSv?.ms ?? -1),
    sessionLogFilter,
    isAdvanced ? 1 : 0,
    is2x2Puzzle ? twoByTwoMethod : "",
    is2x2Puzzle && Array.isArray(layerTargetFaces) ? layerTargetFaces.join(",") : "",
    metricOpts.turnMetric || "htm",
    Number(metricOpts.doubleTurnDelayMs || 0),
    cfopReady ? 1 : 0,
    twoByTwoReady ? 1 : 0
  ].join("|");
}

export function renderTwoByTwoLayerCellHtml(two, sv, { compact = false } = {}) {
  const sp = two?.splits || {};
  const isOrtega = two?.method === "ortega";
  const layerMs = isOrtega ? (sp.face ?? sp.layer) : (sp.layer ?? sp.face);
  const step = two?.steps?.find(st => st.phase === "layer" || st.phase === "face");
  const colorName = two?.layerColor || "";
  const slug = String(colorName || "").trim().toLowerCase();
  const dotHtml = ["white", "yellow", "green", "blue", "red", "orange"].includes(slug)
    ? `<span class="face-chip-dot face-dot-${slug}" aria-hidden="true"></span>`
    : "";
  const movesLabel = step?.moveCount != null ? `${step.moveCount}m` : "";
  if (layerMs == null && !colorName) {
    return sv?.target === "layer" ? `<span class="badge badge-subtle">1st Layer</span>` : "-";
  }
  const metaLabel = [
    colorName ? `${dotHtml}${escapeHtml(colorName)}` : "",
    movesLabel ? `${escapeHtml(movesLabel)}` : ""
  ].filter(Boolean).join(" &middot; ");
  return `
    <div class="cfop-cell-stack">
      <span class="cfop-split-val">${layerMs != null ? formatCfopSplitMs(layerMs) : "-"}</span>
      ${metaLabel ? `<small class="cfop-sub-meta">${metaLabel}</small>` : ""}
    </div>
  `;
}

export function renderTwoByTwoCllCellHtml(two, sv, { compact = false } = {}) {
  const sp = two?.splits || {};
  if (two?.method === "ortega") {
    const llMs = (sp.oll != null || sp.pbl != null) ? ((sp.oll || 0) + (sp.pbl || 0)) : null;
    if (llMs == null) return "-";
    return `
      <div class="cfop-cell-stack">
        <span class="cfop-split-val">${formatCfopSplitMs(llMs)}</span>
        <span class="badge badge-pll-case" title="Ortega OLL + PBL">Ortega</span>
      </div>
    `;
  }
  if (two?.method === "eg1" || two?.method === "eg2") {
    const egCase = two?.egCase;
    const egStep = two?.steps?.find(st => st.phase === "eg1" || st.phase === "eg2");
    const egMs = sp.eg;
    const egMoves = egCase?.moveCount ?? egStep?.moveCount;
    if (egMs != null || egCase) {
      return `
        <div class="cfop-cell-stack">
          <span class="cfop-split-val">${formatCfopSplitMs(egMs)}</span>
          ${egCase?.shortName ? `<span class="badge badge-pll-case" title="${escapeHtml(egCase.name || egCase.shortName)}">${escapeHtml(egCase.shortName)}</span>` : ""}
          ${!compact && egMoves != null ? `<small class="cfop-sub-meta">${egMoves}m</small>` : ""}
        </div>
      `;
    }
  }
  const cllCase = two?.cllCase;
  const cllStep = two?.steps?.find(st => st.phase === "cll");
  const cllMs = sp.cll;
  const cllMoves = cllCase?.moveCount ?? cllStep?.moveCount;
  if (cllMs != null || cllCase) {
    return `
      <div class="cfop-cell-stack">
        <span class="cfop-split-val">${formatCfopSplitMs(cllMs)}</span>
        ${cllCase?.shortName ? `<span class="badge badge-pll-case" title="${escapeHtml(cllCase.name || cllCase.shortName)}">${escapeHtml(cllCase.shortName)}</span>` : ""}
        ${!compact && cllMoves != null ? `<small class="cfop-sub-meta">${cllMoves}m</small>` : ""}
      </div>
    `;
  }
  if ((sv?.target === "cll" || sv?.target === "eg1" || sv?.target === "eg2") && sv?.id) {
    return `<span class="badge badge-pll-case">${escapeHtml(sv.id)}</span>`;
  }
  return "-";
}

export function renderCollapsedSubwidgetShell({ widgetKey, cardClass = "", collapseKey, title, hint = "Expand to load" }) {
  return `
    <div class="${escapeHtml(cardClass)} stats-subwidget is-collapsed" data-stats-widget="${escapeHtml(widgetKey)}" data-deferred-body="true">
      <div class="stats-subwidget-head">
        <button type="button" class="stats-subwidget-toggle" data-stats-collapse="${escapeHtml(collapseKey)}" aria-expanded="false">
          <span class="chevron" aria-hidden="true"></span>
          <span class="stats-subwidget-title">${escapeHtml(title)}</span>
          <span class="stats-subwidget-hint">${escapeHtml(hint)}</span>
        </button>
      </div>
      <div class="stats-subwidget-body"></div>
    </div>
  `;
}

export function renderPhaseDeltaCellHtml(recentMs, sessionMs, {
  neutralTone = false,
  recentLabel = null,
  sessionLabel = null,
  extraTooltip = ""
} = {}) {
  const d = computeMedianDelta(recentMs, sessionMs);
  if (!d) return "<td>-</td>";
  const tone = (neutralTone || d.direction === "same")
    ? "neutral"
    : (d.direction === "faster" ? "better" : "worse");
  const recentText = recentLabel ?? formatCfopSplitMs(recentMs);
  const sessionText = sessionLabel ?? formatCfopSplitMs(sessionMs);
  const pctPart = d.formattedPct ? ` (${d.formattedPct})` : "";
  const title = `Last 100 median (${recentText}) vs Session median (${sessionText}): ${d.formattedDelta}${pctPart}${extraTooltip}`;
  return `
    <td class="cfop-delta-cell cfop-delta-${tone}" title="${escapeHtml(title)}">
      <div class="cfop-cell-stack">
        <span class="cfop-delta-val">${escapeHtml(d.formattedDelta)}</span>
        ${d.formattedPct && d.direction !== "same" ? `<small class="cfop-delta-pct">${escapeHtml(d.formattedPct)}</small>` : ""}
      </div>
    </td>
  `;
}

export function renderInlineDeltaHtml(recentMs, sessionMs, {
  label = "",
  recentLabel = null,
  sessionLabel = null
} = {}) {
  const d = computeMedianDelta(recentMs, sessionMs);
  if (!d) return "";
  const tone = d.direction === "same" ? "neutral" : (d.direction === "faster" ? "better" : "worse");
  const recentText = recentLabel ?? formatCfopSplitMs(recentMs);
  const sessionText = sessionLabel ?? formatCfopSplitMs(sessionMs);
  const prefix = label ? `${label} ` : "";
  const pctPart = d.formattedPct ? ` (${d.formattedPct})` : "";
  const title = `${prefix}Last 100 median (${recentText}) vs Session median (${sessionText}): ${d.formattedDelta}${pctPart}`;
  return `<span class="cfop-delta-badge cfop-delta-${tone}" title="${escapeHtml(title)}">${escapeHtml(d.formattedDelta)}</span>`;
}

export function renderCfopStatRowHtml(scopeTitle, subMeta, statsObj, pauseCnt, pauseMsVal, rowClass = "") {
  if (!statsObj) return "";
  return `
    <tr class="${rowClass}">
      <td class="cfop-avg-scope-cell"><strong>${scopeTitle}</strong> ${subMeta ? `<small class="cfop-sub-meta">${subMeta}</small>` : ""}</td>
      <td><strong>${statsObj.totalMs != null ? formatSolveTime(statsObj.totalMs) : "-"}</strong></td>
      <td><strong>${formatCfopSplitMs(statsObj.cubeMs)}</strong></td>
      <td>${formatCfopSplitMs(statsObj.inspectionMs)}</td>
      <td>${formatCfopSplitMs(statsObj.pickupMs)}</td>
      <td>${formatCfopSplitMs(statsObj.cross)}</td>
      <td>${formatCfopSplitMs(statsObj.f2l1)}</td>
      <td>${formatCfopSplitMs(statsObj.f2l2)}</td>
      <td>${formatCfopSplitMs(statsObj.f2l3)}</td>
      <td>${formatCfopSplitMs(statsObj.f2l4)}</td>
      <td><strong>${formatCfopSplitMs(statsObj.f2lTotal)}</strong></td>
      <td>${formatCfopSplitMs(statsObj.oll)}</td>
      <td>${formatCfopSplitMs(statsObj.pll)}</td>
      <td>${formatCfopSplitMs(statsObj.putdownMs)}</td>
      <td>${formatPauseSummary(pauseCnt, pauseMsVal)}</td>
    </tr>
  `;
}

export function renderTwoStatRowHtml(scopeTitle, subMeta, statsObj, pauseCnt, pauseMsVal, { rowClass = "", twoByTwoMethod = "cll" } = {}) {
  if (!statsObj) return "";
  const layerMsVal = twoByTwoMethod === "ortega"
    ? (statsObj.face ?? statsObj.layer)
    : (statsObj.layer ?? statsObj.face);
  const llMsVal = statsObj.cll != null
    ? statsObj.cll
    : ((statsObj.oll != null || statsObj.pbl != null) ? ((statsObj.oll || 0) + (statsObj.pbl || 0)) : null);
  return `
    <tr class="${rowClass}">
      <td class="cfop-avg-scope-cell"><strong>${scopeTitle}</strong> ${subMeta ? `<small class="cfop-sub-meta">${subMeta}</small>` : ""}</td>
      <td><strong>${statsObj.totalMs != null ? formatSolveTime(statsObj.totalMs) : "-"}</strong></td>
      <td><strong>${formatCfopSplitMs(statsObj.cubeMs)}</strong></td>
      <td>${formatCfopSplitMs(statsObj.inspectionMs)}</td>
      <td>${formatCfopSplitMs(statsObj.pickupMs)}</td>
      <td>${formatCfopSplitMs(layerMsVal)}${statsObj.layerMoves != null ? ` <small class="cfop-sub-meta">(${statsObj.layerMoves}m)</small>` : ""}</td>
      <td>${formatCfopSplitMs(llMsVal)}${statsObj.cllMoves != null ? ` <small class="cfop-sub-meta">(${statsObj.cllMoves}m)</small>` : ""}</td>
      <td>${formatCfopSplitMs(statsObj.putdownMs)}</td>
      <td>${formatPauseSummary(pauseCnt, pauseMsVal)}</td>
    </tr>
  `;
}

export function renderLogActions(sv, num, origIdx) {
  const hasReplay = Array.isArray(sv.moves) && sv.moves.length > 0;
  return `<div class="layer-log-actions">
    ${hasReplay ? `<button type="button" class="btn-replay-solve" data-index="${origIdx}" data-num="${num}" aria-label="Replay solve ${num}" data-tooltip="Replay solve #${num}">${ICON_PLAY}</button>` : ""}
    <button type="button" class="btn-reattempt-solve" data-index="${origIdx}" data-num="${num}" aria-label="Reattempt solve ${num}" data-tooltip="Reattempt scramble">${ICON_RESET_ANGLE}</button>
    <button type="button" class="btn-del-solve" data-index="${origIdx}" data-num="${num}" aria-label="Delete solve ${num}" data-tooltip="Delete solve #${num}">&times;</button>
  </div>`;
}

export function selectLogRow(solve, metricOpts) {
  return { cubeMsVal: getSolveCubeMs(solve), tpsStr: computeDisplayTps(solve, metricOpts) };
}
