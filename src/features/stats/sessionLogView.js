// Paginated Full Session Solve Log, CFOP Averages, and OLL/PLL Case Performance View

import { getSolveTargetLabel } from '../../data/algRegistry.js';
import { cllCases } from '../../data/cllData.js';
import { ollCases } from '../../data/ollData.js';
import { pllCases } from '../../data/pllData.js';
import {
  initCfopAnalyzer,
  ensureSolveCfop,
  computeCfopAverages,
  isCfopAnalyzerReady
} from '../../cfopAnalyzer.js';
import {
  initTwoByTwoAnalyzer,
  isTwoByTwoAnalyzerReady,
  ensureSolveTwoByTwo,
  computeTwoByTwoAverages
} from '../../twoByTwoAnalyzer.js';
import {
  prewarmOllPllSvgs,
  isOllPllSvgsPrewarmed,
  prewarmCllSvgs,
  isCllSvgsPrewarmed
} from '../../caseVisualizer.js';
import { getSolveTime } from '../../services/solveStats.js';
import { inferSolveTimingMode, normalizeSessionTimingMode } from '../../services/syncMerge.js';
import { LOG_PAGE_SIZE_OPTIONS, MAX_DISPLAY_SOLVES } from '../../state/appStore.js';
import {
  escapeHtml,
  renderSolveDateClockHtml,
  formatSolveTime,
  formatSolveDisplay,
  formatCfopSplitMs
} from '../../services/htmlUtils.js';
import { renderOllPllCasesBreakdownHtml, renderCllCasesBreakdownHtml, renderFirstLayerBreakdownHtml } from '../solve/cfopBreakdownRenderer.js';
import { renderStatsChartsHtml } from './statsChartsView.js';
import { renderCfopGoalCoachHtml } from './cfopGoalCoach.js';
import { ICON_PLAY, ICON_RESET_ANGLE } from '../../ui/transportIcons.js';
import {
  formatPauseSummary,
  getSolveCubeMs,
  computeDisplayTps,
  buildSessionAnalyticsCacheKey,
  renderTwoByTwoLayerCellHtml,
  renderTwoByTwoCllCellHtml,
  renderCollapsedSubwidgetShell,
  renderPhaseDeltaCellHtml,
  renderInlineDeltaHtml,
  renderCfopStatRowHtml,
  renderTwoStatRowHtml
} from './sessionLogHelpers.js';
import { createSessionLogEventBinder } from './sessionLogEvents.js';

export function createSessionLogView({
  appStore,
  modalManager,
  solveReplayViewer,
  getSolveDetailModal = () => null,
  getSolvePanel = () => null,
  getSessionModal = () => null,
  onStartAlgDrill = null,
  onOpenCaseSolves = null
} = {}) {
  const viewState = {
    sessionLogFilter: "all", // "all" | "target:<targetId>"
    showAllHistory: false,
    cfopAvgMetric: "median", // "median" | "trim" | "mean" | "all"
    firstLayerScope: "auto", // "auto" | "last100" | "all"
    firstLayerBadLimit: 10,
    firstLayerBadSort: "moves",
    firstLayerBadShowHidden: false,
    reanalyzeSelectMode: false,
    selectedReanalyzeIndices: new Set(),
    sessionLogSort: { col: "num", dir: "desc" },
    ollPllBreakdownSort: {
      oll: { col: null, dir: "desc" },
      pll: { col: null, dir: "desc" },
      cll: { col: null, dir: "desc" }
    },
    renderGen: 0
  };
  let lastReanalyzeContextKey = "";
  let analyticsCache = { key: null, data: null };
  let chartsCache = { key: null, html: "" };
  const eventBinder = createSessionLogEventBinder({
    appStore,
    modalManager,
    solveReplayViewer,
    getSolveDetailModal,
    getSolvePanel,
    getSessionModal,
    onStartAlgDrill,
    onOpenCaseSolves,
    onRender: (targetContainer) => render(targetContainer),
    viewState
  });

  function render(container) {
    if (!container) return;
    viewState.renderGen += 1;
    const s = appStore.state;
    const is3x3Puzzle = s.currentPuzzle === "333" || s.currentPuzzle === "333oh";
    const is2x2Puzzle = s.currentPuzzle === "222";
    const twoByTwoMethod = s.twoByTwoMethod || "cll";
    const metricOpts = {
      turnMetric: s.turnMetric,
      doubleTurnDelayMs: s.doubleTurnDelayMs
    };
    const twoByTwoOpts = { twoByTwoMethod, layerTargetFaces: s.layerTargetFaces, ...metricOpts };
    const isAdvanced = Boolean(s.advancedMode);

    if (is3x3Puzzle && !isCfopAnalyzerReady()) {
      initCfopAnalyzer().then(() => {
        if (s.statsType === "log" || s.statsType === "solve") render(container);
      });
    }
    if (is3x3Puzzle && !isOllPllSvgsPrewarmed()) {
      prewarmOllPllSvgs(ollCases, pllCases).then(() => {
        if (s.statsType === "log" || s.statsType === "solve") render(container);
      });
    }
    if (is2x2Puzzle && !isTwoByTwoAnalyzerReady()) {
      initTwoByTwoAnalyzer().then(() => {
        if (s.statsType === "log" || s.statsType === "solve") render(container);
      });
    }
    if (is2x2Puzzle && !isCllSvgsPrewarmed()) {
      prewarmCllSvgs(cllCases).then(() => {
        if (s.statsType === "log" || s.statsType === "solve") render(container);
      });
    }

    const sess = appStore.getActiveSession();
    const allSessSolves = sess.solves || [];
    const reanalyzeContextKey = `${sess?.id || ""}:${s.currentPuzzle || ""}`;
    if (lastReanalyzeContextKey && lastReanalyzeContextKey !== reanalyzeContextKey) {
      viewState.reanalyzeSelectMode = false;
      viewState.selectedReanalyzeIndices.clear();
    }
    lastReanalyzeContextKey = reanalyzeContextKey;

    if (allSessSolves.length === 0) {
      const emptyExtra = is3x3Puzzle
        ? ", CFOP step splits, and OLL/PLL case analytics"
        : (is2x2Puzzle ? ", 1st Layer splits, and CLL case analytics" : "");
      container.innerHTML = `
        <div class="empty-stats" style="text-align: center; padding: 24px;">
          <p>No solves recorded in <strong>${escapeHtml(sess.name)}</strong> yet.</p>
          <p style="color: var(--muted); font-size: 0.9rem;">Time your solves in the <strong>Solve</strong> tab to build your session history${emptyExtra}.</p>
        </div>
      `;
      return;
    }

    const isCapped = allSessSolves.length > MAX_DISPLAY_SOLVES && !viewState.showAllHistory;
    const windowOffset = isCapped ? (allSessSolves.length - MAX_DISPLAY_SOLVES) : 0;
    const sessSolves = isCapped ? allSessSolves.slice(windowOffset) : allSessSolves;
    const sessPuzzle = sess.puzzle || s.currentPuzzle;

    const analyticsKey = buildSessionAnalyticsCacheKey({
      sess,
      sessPuzzle,
      sessSolves,
      windowOffset,
      sessionLogFilter: viewState.sessionLogFilter,
      isAdvanced,
      is2x2Puzzle,
      twoByTwoMethod,
      layerTargetFaces: s.layerTargetFaces,
      metricOpts,
      cfopReady: isCfopAnalyzerReady(),
      twoByTwoReady: isTwoByTwoAnalyzerReady()
    });

    let cached = analyticsCache.key === analyticsKey ? analyticsCache.data : null;
    if (!cached) {
      const targetCounts = new Map();
      const timingCounts = new Map();
      const defaultSessTiming = normalizeSessionTimingMode(sess.timingMode) || "timer";
      for (const sv of sessSolves) {
        const tgt = sv?.target || "full";
        targetCounts.set(tgt, (targetCounts.get(tgt) || 0) + 1);
        const tm = inferSolveTimingMode(sv, defaultSessTiming);
        timingCounts.set(tm, (timingCounts.get(tm) || 0) + 1);
      }
      const targetBuckets = [...targetCounts.entries()]
        .map(([targetId, tCount]) => ({
          targetId,
          label: getSolveTargetLabel(sessPuzzle, targetId),
          count: tCount
        }))
        .sort((a, b) => b.count - a.count);

      const hasMixedTimings = timingCounts.size >= 2;
      let filterTarget = null;
      let filterTiming = null;
      if (viewState.sessionLogFilter.startsWith("target:")) {
        const requested = viewState.sessionLogFilter.slice("target:".length);
        if (targetCounts.has(requested)) filterTarget = requested;
        else viewState.sessionLogFilter = "all";
      } else if (viewState.sessionLogFilter.startsWith("timing:")) {
        const requested = viewState.sessionLogFilter.slice("timing:".length);
        if (hasMixedTimings && timingCounts.has(requested)) filterTiming = requested;
        else viewState.sessionLogFilter = "all";
      } else if (viewState.sessionLogFilter !== "all") {
        viewState.sessionLogFilter = "all";
      }

      const indexedWindow = sessSolves.map((sv, i) => ({
        sv,
        windowNum: windowOffset + i + 1,
        origIdx: windowOffset + i
      }));
      const filteredEntries = indexedWindow.filter((e) => {
        if (filterTarget && (e.sv?.target || "full") !== filterTarget) return false;
        if (filterTiming && inferSolveTimingMode(e.sv, defaultSessTiming) !== filterTiming) return false;
        return true;
      });
      const displaySolves = filteredEntries.map(e => e.sv);

      const analysisCache = new Map();
      if (is3x3Puzzle) {
        for (const sv of displaySolves) {
          if (sv && !analysisCache.has(sv)) analysisCache.set(sv, ensureSolveCfop(sv, metricOpts));
        }
      } else if (is2x2Puzzle) {
        for (const sv of displaySolves) {
          if (sv && !analysisCache.has(sv)) analysisCache.set(sv, ensureSolveTwoByTwo(sv, twoByTwoOpts));
        }
      }

      const count = displaySolves.length;
      const allIndexed = filteredEntries.map((e, idx) => ({
        s: e.sv,
        num: filterTarget ? (idx + 1) : e.windowNum,
        origIdx: e.origIdx
      }));

      const newestFirstSolves = [...allIndexed].reverse().map(r => r.s);
      const computeAvgWindow = (list) => (is2x2Puzzle ? computeTwoByTwoAverages(list, twoByTwoOpts) : computeCfopAverages(list, metricOpts));
      const last5Avg = displaySolves.length >= 5 ? computeAvgWindow(newestFirstSolves.slice(0, 5)) : null;
      const last12Avg = displaySolves.length >= 12 ? computeAvgWindow(newestFirstSolves.slice(0, 12)) : null;
      const last100Avg = displaySolves.length >= 100 ? computeAvgWindow(newestFirstSolves.slice(0, 100)) : null;
      const sessionAvg = computeAvgWindow(displaySolves);
      const hasLast100Comparison = Boolean(count > 100 && last100Avg?.median && sessionAvg?.median);

      const distinctPuzzles = new Set(sessSolves.map(sv => sv?.puzzle || sessPuzzle));
      const hasMultipleTargets = targetBuckets.length >= 2 || distinctPuzzles.size >= 2 || hasMixedTimings;
      const isAnalyzableSolve = (sv) => Boolean((is2x2Puzzle || is3x3Puzzle) && sv && Array.isArray(sv.moves) && sv.moves.length > 0);
      const analyzableEntries = filteredEntries.filter(e => isAnalyzableSolve(e.sv));
      const analyzableOrigIdxSet = new Set(analyzableEntries.map(e => e.origIdx));

      const cfopScopes = [];
      if (is3x3Puzzle && isAdvanced) {
        if (last5Avg) cfopScopes.push({ id: "last5", title: "Last 5", meta: "(5 solves)", avg: last5Avg, rowClass: "" });
        if (last12Avg) cfopScopes.push({ id: "last12", title: "Last 12", meta: "(12 solves)", avg: last12Avg, rowClass: "" });
        if (last100Avg) cfopScopes.push({ id: "last100", title: "Last 100", meta: "(100 solves)", avg: last100Avg, rowClass: "cfop-trim-highlight-row" });
        cfopScopes.push({
          id: "session",
          title: "Session",
          meta: `(${count.toLocaleString()} ${count === 1 ? "solve" : "solves"})`,
          avg: sessionAvg,
          rowClass: last100Avg ? "" : "cfop-session-avg-row"
        });
      }

      cached = {
        targetBuckets,
        timingCounts,
        hasMixedTimings,
        filterTarget,
        filterTiming,
        filteredEntries,
        displaySolves,
        count,
        allIndexed,
        analysisCache,
        newestFirstSolves,
        last5Avg,
        last12Avg,
        last100Avg,
        sessionAvg,
        hasLast100Comparison,
        distinctPuzzles,
        hasMultipleTargets,
        analyzableEntries,
        analyzableOrigIdxSet,
        cfopScopes
      };
      analyticsCache = { key: analyticsKey, data: cached };
    }

    const {
      targetBuckets,
      timingCounts,
      hasMixedTimings,
      filterTarget,
      filterTiming,
      filteredEntries,
      displaySolves,
      count,
      allIndexed,
      analysisCache,
      last5Avg,
      last12Avg,
      last100Avg,
      sessionAvg,
      hasLast100Comparison,
      hasMultipleTargets,
      analyzableEntries,
      analyzableOrigIdxSet,
      cfopScopes
    } = cached;

    const getCfop = (sv) => {
      if (!sv || !is3x3Puzzle) return null;
      if (!analysisCache.has(sv)) analysisCache.set(sv, ensureSolveCfop(sv, metricOpts));
      return analysisCache.get(sv);
    };
    const getTwo = (sv) => {
      if (!sv || !is2x2Puzzle) return null;
      if (!analysisCache.has(sv)) analysisCache.set(sv, ensureSolveTwoByTwo(sv, twoByTwoOpts));
      return analysisCache.get(sv);
    };

    const getLogSortValue = (entry, col) => {
      const sv = entry.s;
      if (col === "num") return entry.num;
      if (col === "at") return sv.at || entry.num;
      if (col === "ms") return getSolveTime(sv);
      if (col === "cubeMs") {
        const cm = getSolveCubeMs(sv);
        return cm != null ? cm : Infinity;
      }
      if (col === "id") return String(sv.id || sv.target || "").toLowerCase();
      if (col === "inspectionMs") return sv.inspectionMs != null ? sv.inspectionMs : Infinity;
      if (col === "pickupMs") return sv.pickupMs != null ? sv.pickupMs : Infinity;
      if (col === "putdownMs") return sv.putdownMs != null ? sv.putdownMs : Infinity;
      if (is2x2Puzzle) {
        const two = getTwo(sv);
        const sp2 = two?.splits || {};
        if (col === "layer") {
          const val = two?.method === "ortega" ? (sp2.face ?? sp2.layer) : (sp2.layer ?? sp2.face);
          return val != null ? val : Infinity;
        }
        if (col === "cll") {
          const val = two?.method === "ortega"
            ? ((sp2.oll != null || sp2.pbl != null) ? ((sp2.oll || 0) + (sp2.pbl || 0)) : null)
            : ((two?.method === "eg1" || two?.method === "eg2") ? sp2.eg : sp2.cll);
          return val != null ? val : Infinity;
        }
        if (col === "pauseMs") return two?.pauses?.totalMs != null ? two.pauses.totalMs : Infinity;
        return entry.num;
      }
      const cfop = getCfop(sv);
      const sp = cfop?.splits || {};
      if (col in sp) return sp[col] != null ? sp[col] : Infinity;
      if (col === "pauseMs") return cfop?.pauses?.totalMs != null ? cfop.pauses.totalMs : Infinity;
      return entry.num;
    };

    const sortCol = viewState.sessionLogSort.col || "num";
    const sortDir = viewState.sessionLogSort.dir || "desc";
    const allReversed = (sortCol === "num" && sortDir === "desc")
      ? [...allIndexed].reverse()
      : [...allIndexed].sort((a, b) => {
          const vA = getLogSortValue(a, sortCol);
          const vB = getLogSortValue(b, sortCol);
          if (vA === Infinity && vB === Infinity) return b.num - a.num;
          if (vA === Infinity) return 1;
          if (vB === Infinity) return -1;
          if (vA < vB) return sortDir === "asc" ? -1 : 1;
          if (vA > vB) return sortDir === "asc" ? 1 : -1;
          return b.num - a.num;
        });

    const logSortArrow = (col) => viewState.sessionLogSort.col === col ? (viewState.sessionLogSort.dir === "asc" ? " ▲" : " ▼") : "";
    const pageSize = LOG_PAGE_SIZE_OPTIONS.includes(Number(s.sessionLogPageSize)) ? Number(s.sessionLogPageSize) : 12;
    const totalPages = Math.max(1, Math.ceil(allReversed.length / pageSize));
    if (s.sessionLogPage > totalPages) s.sessionLogPage = totalPages;
    if (s.sessionLogPage < 1) s.sessionLogPage = 1;

    const startIdx = (s.sessionLogPage - 1) * pageSize;
    const endIdx = Math.min(allReversed.length, startIdx + pageSize);
    const pageRows = allReversed.slice(startIdx, endIdx);
    const pageSolves = pageRows.map(r => r.s);
    const pageAvg = is2x2Puzzle ? computeTwoByTwoAverages(pageSolves, twoByTwoOpts) : computeCfopAverages(pageSolves, metricOpts);

    const activeFilterLabel = filterTarget
      ? getSolveTargetLabel(sessPuzzle, filterTarget)
      : (filterTiming === "timer" ? "With Timer" : (filterTiming === "cube" ? "No Timer" : "All Solves"));
    const isAnalyzableSolve = (sv) => Boolean((is2x2Puzzle || is3x3Puzzle) && sv && Array.isArray(sv.moves) && sv.moves.length > 0);
    for (const idx of [...viewState.selectedReanalyzeIndices]) {
      if (!analyzableOrigIdxSet.has(idx)) viewState.selectedReanalyzeIndices.delete(idx);
    }
    if (analyzableEntries.length === 0) {
      viewState.reanalyzeSelectMode = false;
      viewState.selectedReanalyzeIndices.clear();
    }
    const showCbCol = viewState.reanalyzeSelectMode && (is2x2Puzzle || is3x3Puzzle) && analyzableEntries.length > 0;
    const selectedCount = viewState.selectedReanalyzeIndices.size;
    const analyzableCount = analyzableEntries.length;
    const pageAnalyzableOrigIndices = pageRows.filter(r => isAnalyzableSolve(r.s)).map(r => r.origIdx);
    const isPageAllSelected = pageAnalyzableOrigIndices.length > 0
      && pageAnalyzableOrigIndices.every(idx => viewState.selectedReanalyzeIndices.has(idx));

    const capControlHtml = allSessSolves.length > MAX_DISPLAY_SOLVES
      ? `<button type="button" id="toggleHistoryCapBtn" class="stats-subfilter-action-btn" title="Show up to ${MAX_DISPLAY_SOLVES.toLocaleString()} most recent solves for speed, or expand all ${allSessSolves.length.toLocaleString()} stored solves">${isCapped ? `Latest ${MAX_DISPLAY_SOLVES.toLocaleString()} of ${allSessSolves.length.toLocaleString()} &middot; Show All` : `Showing all ${allSessSolves.length.toLocaleString()} &middot; Cap at ${MAX_DISPLAY_SOLVES.toLocaleString()}`}</button>`
      : "";
    const splitBtnHtml = hasMultipleTargets
      ? `<button type="button" id="splitSessionByTargetBtn" class="stats-subfilter-action-btn stats-split-session-btn" title="${hasMixedTimings ? "Split mixed timed/no-timer and target solves into their own dedicated sessions" : "Move solves with different targets out of this mixed session into their own dedicated sessions"}">✂️ ${hasMixedTimings ? "Split Mixed" : "Split by Target"}</button>`
      : "";
    const reanalyzeToggleBtnHtml = analyzableCount > 0
      ? `<button type="button" id="toggleReanalyzeSelectBtn" class="stats-subfilter-action-btn ${showCbCol ? "active" : ""}" aria-pressed="${showCbCol ? "true" : "false"}" title="Select solves to re-run phase &amp; case analysis">&#x21BB; Re-analyze</button>`
      : "";

    const timingFilterBtnsHtml = hasMixedTimings
      ? [
          { id: "timer", label: "⏱ With Timer", count: timingCounts.get("timer") || 0 },
          { id: "cube", label: "🧊 No Timer", count: timingCounts.get("cube") || 0 }
        ].map(b => {
          const filterKey = `timing:${b.id}`;
          return `<button type="button" class="stats-subfilter-btn ${viewState.sessionLogFilter === filterKey ? "active" : ""}" data-log-filter="${filterKey}">${b.label} (${b.count.toLocaleString()})</button>`;
        }).join("")
      : "";

    let html = `
      <div class="stats-subfilter-bar">
        <span class="stats-subfilter-label">Filter:</span>
        <button type="button" class="stats-subfilter-btn ${viewState.sessionLogFilter === "all" ? "active" : ""}" data-log-filter="all">All (${sessSolves.length.toLocaleString()})</button>
        ${timingFilterBtnsHtml}
        ${targetBuckets.map(b => {
          const filterKey = `target:${b.targetId}`;
          return `<button type="button" class="stats-subfilter-btn ${viewState.sessionLogFilter === filterKey ? "active" : ""}" data-log-filter="${escapeHtml(filterKey)}">${escapeHtml(b.label)} (${b.count.toLocaleString()})</button>`;
        }).join("")}
        ${(capControlHtml || splitBtnHtml || reanalyzeToggleBtnHtml) ? `<span class="stats-subfilter-actions">${reanalyzeToggleBtnHtml}${capControlHtml}${splitBtnHtml}</span>` : ""}
      </div>
    `;

    if (isAdvanced && displaySolves.length >= 2) {
      if (s.chartsStatsOpen === false) {
        html += renderCollapsedSubwidgetShell({
          widgetKey: "charts",
          cardClass: "charts-stats-card",
          collapseKey: "charts",
          title: "Performance Trends &amp; Distributions",
          hint: "Progress, histogram & phase split"
        });
      } else {
        const chartsKey = `${analyticsKey}|${Boolean(s.darkMode)}`;
        if (chartsCache.key !== chartsKey) {
          chartsCache = {
            key: chartsKey,
            html: renderStatsChartsHtml(displaySolves, {
              is3x3: is3x3Puzzle,
              isOpen: s.chartsStatsOpen,
              cfopScopes
            })
          };
        }
        html += chartsCache.html;
      }
    }

    if (is3x3Puzzle && isAdvanced && displaySolves.length >= 3) {
      if (s.goalCoachOpen === false) {
        html += renderCollapsedSubwidgetShell({
          widgetKey: "goalCoach",
          cardClass: "cfop-goal-coach-card",
          collapseKey: "goalCoach",
          title: `Sub-${escapeHtml(String(s.cfopGoalSec || 12))}s Goal Coach &amp; Bottleneck Detector`,
          hint: "Target pace & weak cases"
        });
      } else {
        html += renderCfopGoalCoachHtml(displaySolves, {
          goalSec: s.cfopGoalSec || 12,
          isOpen: s.goalCoachOpen,
          llAnalyticsMode: s.llAnalyticsMode || "full",
          ollMode: s.ollMode || s.llAnalyticsMode || "full",
          pllMode: s.pllMode || s.llAnalyticsMode || "full",
          ...metricOpts
        });
      }
    }

    if (is3x3Puzzle && isAdvanced) {

      const metricLabels = {
        median: "Median",
        trim: "TrimMean 10%",
        mean: "Mean",
        all: "Median, TrimMean 10%, Mean"
      };
      const metricHeading = metricLabels[viewState.cfopAvgMetric] || "Median";

      let cfopRowsHtml = cfopScopes.map(scope => {
        const rows = [];
        if (viewState.cfopAvgMetric === "median" || viewState.cfopAvgMetric === "all") {
          const label = viewState.cfopAvgMetric === "all" ? `${scope.title} &middot; Median` : scope.title;
          rows.push(renderCfopStatRowHtml(label, scope.meta, scope.avg.median, scope.avg.median?.pauseCount, scope.avg.median?.pauseMs, viewState.cfopAvgMetric === "all" ? "cfop-trim-highlight-row" : scope.rowClass));
        }
        if (viewState.cfopAvgMetric === "trim" || viewState.cfopAvgMetric === "all") {
          const label = viewState.cfopAvgMetric === "all" ? `${scope.title} &middot; Trim10%` : scope.title;
          const meta = viewState.cfopAvgMetric === "all" ? "(-top/bot 10%)" : scope.meta;
          rows.push(renderCfopStatRowHtml(label, meta, scope.avg.trimMean, scope.avg.trimMean?.pauseCount, scope.avg.trimMean?.pauseMs, viewState.cfopAvgMetric === "trim" ? scope.rowClass : ""));
        }
        if (viewState.cfopAvgMetric === "mean" || viewState.cfopAvgMetric === "all") {
          const label = viewState.cfopAvgMetric === "all" ? `${scope.title} &middot; Mean` : scope.title;
          rows.push(renderCfopStatRowHtml(label, scope.meta, scope.avg, scope.avg.avgPauseCount, scope.avg.avgPauseMs, scope.rowClass));
        }
        return rows.join("");
      }).join("");

      if (hasLast100Comparison) {
        const rMed = last100Avg.median;
        const sMed = sessionAvg.median;
        const pauseExtra = (rMed.pauseCount != null && sMed.pauseCount != null)
          ? ` · Pauses: ${rMed.pauseCount} vs ${sMed.pauseCount}`
          : "";
        cfopRowsHtml += `
          <tr class="cfop-delta-row">
            <td class="cfop-avg-scope-cell"><strong>Last 100 vs Session</strong> <small class="cfop-sub-meta">(Med &Delta;)</small></td>
            ${renderPhaseDeltaCellHtml(rMed.totalMs, sMed.totalMs, {
              recentLabel: rMed.totalMs != null ? formatSolveTime(rMed.totalMs) : null,
              sessionLabel: sMed.totalMs != null ? formatSolveTime(sMed.totalMs) : null
            })}
            ${renderPhaseDeltaCellHtml(rMed.cubeMs, sMed.cubeMs)}
            ${renderPhaseDeltaCellHtml(rMed.inspectionMs, sMed.inspectionMs, { neutralTone: true })}
            ${renderPhaseDeltaCellHtml(rMed.pickupMs, sMed.pickupMs)}
            ${renderPhaseDeltaCellHtml(rMed.cross, sMed.cross)}
            ${renderPhaseDeltaCellHtml(rMed.f2l1, sMed.f2l1)}
            ${renderPhaseDeltaCellHtml(rMed.f2l2, sMed.f2l2)}
            ${renderPhaseDeltaCellHtml(rMed.f2l3, sMed.f2l3)}
            ${renderPhaseDeltaCellHtml(rMed.f2l4, sMed.f2l4)}
            ${renderPhaseDeltaCellHtml(rMed.f2lTotal, sMed.f2lTotal)}
            ${renderPhaseDeltaCellHtml(rMed.oll, sMed.oll)}
            ${renderPhaseDeltaCellHtml(rMed.pll, sMed.pll)}
            ${renderPhaseDeltaCellHtml(rMed.putdownMs, sMed.putdownMs)}
            ${renderPhaseDeltaCellHtml(rMed.pauseMs, sMed.pauseMs, { extraTooltip: pauseExtra })}
          </tr>
        `;
      }

      html += `
        <div class="cfop-averages-summary-card stats-subwidget ${s.cfopSummaryOpen ? "" : "is-collapsed"}" data-stats-widget="cfopSummary">
          <div class="cfop-averages-head stats-subwidget-head">
            <button type="button" class="stats-subwidget-toggle" data-stats-collapse="cfopSummary" aria-expanded="${s.cfopSummaryOpen ? "true" : "false"}">
              <span class="chevron" aria-hidden="true"></span>
              <span class="cfop-averages-title">CFOP Phase &amp; Pause Stats &mdash; ${metricHeading} (${escapeHtml(sess.name)} &middot; ${escapeHtml(activeFilterLabel)} &middot; ${count.toLocaleString()})</span>
              <span class="cfop-averages-hint">Last 5 &middot; Last 12 &middot; Last 100 &middot; Session &middot; Pauses &ge;0.40s</span>
            </button>
            <div class="cfop-metric-pills" role="group" aria-label="CFOP summary metric">
              ${[
                { id: "median", label: "Median" },
                { id: "trim", label: "Trim 10%" },
                { id: "mean", label: "Mean" },
                { id: "all", label: "All" }
              ].map(opt => `<button type="button" class="cfop-metric-pill ${viewState.cfopAvgMetric === opt.id ? "active" : ""}" data-cfop-metric="${opt.id}" aria-pressed="${viewState.cfopAvgMetric === opt.id ? "true" : "false"}">${opt.label}</button>`).join("")}
            </div>
          </div>
          <div class="stats-subwidget-body">
            <div class="cfop-table-scroll">
              <table class="layer-log-table cfop-avg-comparison-table">
                <thead>
                  <tr>
                    <th scope="col" class="cfop-avg-scope-cell">${viewState.cfopAvgMetric === "all" ? "Scope / Metric" : "Scope"}</th>
                    <th scope="col">Total</th>
                    <th scope="col" title="Pure smart cube solving time (first turn → solved)">Cube</th>
                    <th scope="col" title="WCA inspection duration before timer start">Insp</th>
                    <th scope="col" title="Time from timer start to first smart cube turn">Pick-up</th>
                    <th scope="col">Cross</th>
                    <th scope="col">F2L 1</th>
                    <th scope="col">F2L 2</th>
                    <th scope="col">F2L 3</th>
                    <th scope="col">F2L 4</th>
                    <th scope="col">F2L &Sigma;</th>
                    <th scope="col">OLL</th>
                    <th scope="col">PLL</th>
                    <th scope="col" title="Time from smart cube solved to timer stop">Put-down</th>
                    <th scope="col">Pauses</th>
                  </tr>
                </thead>
                <tbody>
                  ${cfopRowsHtml}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } else if (is2x2Puzzle && isAdvanced) {
      const twoScopes = [];
      if (last5Avg) twoScopes.push({ id: "last5", title: "Last 5", meta: "(5 solves)", avg: last5Avg, rowClass: "" });
      if (last12Avg) twoScopes.push({ id: "last12", title: "Last 12", meta: "(12 solves)", avg: last12Avg, rowClass: "" });
      if (last100Avg) twoScopes.push({ id: "last100", title: "Last 100", meta: "(100 solves)", avg: last100Avg, rowClass: "cfop-trim-highlight-row" });
      twoScopes.push({
        id: "session",
        title: "Session",
        meta: `(${count.toLocaleString()} ${count === 1 ? "solve" : "solves"})`,
        avg: sessionAvg,
        rowClass: last100Avg ? "" : "cfop-session-avg-row"
      });

      const metricLabels = {
        median: "Median",
        trim: "TrimMean 10%",
        mean: "Mean",
        all: "Median, TrimMean 10%, Mean"
      };
      const metricHeading = metricLabels[viewState.cfopAvgMetric] || "Median";

      let twoRowsHtml = twoScopes.map(scope => {
        const rows = [];
        if (viewState.cfopAvgMetric === "median" || viewState.cfopAvgMetric === "all") {
          const label = viewState.cfopAvgMetric === "all" ? `${scope.title} &middot; Median` : scope.title;
          rows.push(renderTwoStatRowHtml(label, scope.meta, scope.avg.median, scope.avg.median?.pauseCount, scope.avg.median?.pauseMs, { rowClass: viewState.cfopAvgMetric === "all" ? "cfop-trim-highlight-row" : scope.rowClass, twoByTwoMethod }));
        }
        if (viewState.cfopAvgMetric === "trim" || viewState.cfopAvgMetric === "all") {
          const label = viewState.cfopAvgMetric === "all" ? `${scope.title} &middot; Trim10%` : scope.title;
          const meta = viewState.cfopAvgMetric === "all" ? "(-top/bot 10%)" : scope.meta;
          rows.push(renderTwoStatRowHtml(label, meta, scope.avg.trimMean, scope.avg.trimMean?.pauseCount, scope.avg.trimMean?.pauseMs, { rowClass: viewState.cfopAvgMetric === "trim" ? scope.rowClass : "", twoByTwoMethod }));
        }
        if (viewState.cfopAvgMetric === "mean" || viewState.cfopAvgMetric === "all") {
          const label = viewState.cfopAvgMetric === "all" ? `${scope.title} &middot; Mean` : scope.title;
          rows.push(renderTwoStatRowHtml(label, scope.meta, scope.avg, scope.avg.avgPauseCount, scope.avg.avgPauseMs, { rowClass: scope.rowClass, twoByTwoMethod }));
        }
        return rows.join("");
      }).join("");

      if (hasLast100Comparison) {
        const rMed = last100Avg.median;
        const sMed = sessionAvg.median;
        const pickTwoLayerMs = (obj) => twoByTwoMethod === "ortega"
          ? (obj?.face ?? obj?.layer)
          : (obj?.layer ?? obj?.face);
        const pickTwoLlMs = (obj) => obj?.cll != null
          ? obj.cll
          : ((obj?.oll != null || obj?.pbl != null) ? ((obj?.oll || 0) + (obj?.pbl || 0)) : null);
        const layerMovesExtra = (rMed.layerMoves != null && sMed.layerMoves != null)
          ? ` · Moves: ${rMed.layerMoves}m vs ${sMed.layerMoves}m`
          : "";
        const llMovesExtra = (rMed.cllMoves != null && sMed.cllMoves != null)
          ? ` · Moves: ${rMed.cllMoves}m vs ${sMed.cllMoves}m`
          : "";
        const pauseExtra = (rMed.pauseCount != null && sMed.pauseCount != null)
          ? ` · Pauses: ${rMed.pauseCount} vs ${sMed.pauseCount}`
          : "";
        twoRowsHtml += `
          <tr class="cfop-delta-row">
            <td class="cfop-avg-scope-cell"><strong>Last 100 vs Session</strong> <small class="cfop-sub-meta">(Med &Delta;)</small></td>
            ${renderPhaseDeltaCellHtml(rMed.totalMs, sMed.totalMs, {
              recentLabel: rMed.totalMs != null ? formatSolveTime(rMed.totalMs) : null,
              sessionLabel: sMed.totalMs != null ? formatSolveTime(sMed.totalMs) : null
            })}
            ${renderPhaseDeltaCellHtml(rMed.cubeMs, sMed.cubeMs)}
            ${renderPhaseDeltaCellHtml(rMed.inspectionMs, sMed.inspectionMs, { neutralTone: true })}
            ${renderPhaseDeltaCellHtml(rMed.pickupMs, sMed.pickupMs)}
            ${renderPhaseDeltaCellHtml(pickTwoLayerMs(rMed), pickTwoLayerMs(sMed), { extraTooltip: layerMovesExtra })}
            ${renderPhaseDeltaCellHtml(pickTwoLlMs(rMed), pickTwoLlMs(sMed), { extraTooltip: llMovesExtra })}
            ${renderPhaseDeltaCellHtml(rMed.putdownMs, sMed.putdownMs)}
            ${renderPhaseDeltaCellHtml(rMed.pauseMs, sMed.pauseMs, { extraTooltip: pauseExtra })}
          </tr>
        `;
      }

      const twoSummaryTitle = twoByTwoMethod === "ortega" ? "2x2 Phase &amp; Pause Stats" : "2x2 CLL Phase &amp; Pause Stats";
      const layerColLabel = twoByTwoMethod === "ortega" ? "1st Face" : "1st Layer";
      const llColLabel = twoByTwoMethod === "ortega" ? "OLL+PBL" : (twoByTwoMethod === "auto" ? "CLL / LL" : "CLL");

      html += `
        <div class="cfop-averages-summary-card stats-subwidget ${s.cfopSummaryOpen ? "" : "is-collapsed"}" data-stats-widget="cfopSummary">
          <div class="cfop-averages-head stats-subwidget-head">
            <button type="button" class="stats-subwidget-toggle" data-stats-collapse="cfopSummary" aria-expanded="${s.cfopSummaryOpen ? "true" : "false"}">
              <span class="chevron" aria-hidden="true"></span>
              <span class="cfop-averages-title">${twoSummaryTitle} &mdash; ${metricHeading} (${escapeHtml(sess.name)} &middot; ${escapeHtml(activeFilterLabel)} &middot; ${count.toLocaleString()})</span>
              <span class="cfop-averages-hint">Last 5 &middot; Last 12 &middot; Last 100 &middot; Session &middot; Pauses &ge;0.40s</span>
            </button>
            <div class="cfop-metric-pills" role="group" aria-label="2x2 summary metric">
              ${[
                { id: "median", label: "Median" },
                { id: "trim", label: "Trim 10%" },
                { id: "mean", label: "Mean" },
                { id: "all", label: "All" }
              ].map(opt => `<button type="button" class="cfop-metric-pill ${viewState.cfopAvgMetric === opt.id ? "active" : ""}" data-cfop-metric="${opt.id}" aria-pressed="${viewState.cfopAvgMetric === opt.id ? "true" : "false"}">${opt.label}</button>`).join("")}
            </div>
          </div>
          <div class="stats-subwidget-body">
            <div class="cfop-table-scroll">
              <table class="layer-log-table cfop-avg-comparison-table">
                <thead>
                  <tr>
                    <th scope="col" class="cfop-avg-scope-cell">${viewState.cfopAvgMetric === "all" ? "Scope / Metric" : "Scope"}</th>
                    <th scope="col">Total</th>
                    <th scope="col" title="Pure smart cube solving time (first turn → solved)">Cube</th>
                    <th scope="col" title="WCA inspection duration before timer start">Insp</th>
                    <th scope="col" title="Time from timer start to first smart cube turn">Pick-up</th>
                    <th scope="col">${layerColLabel}</th>
                    <th scope="col">${llColLabel}</th>
                    <th scope="col" title="Time from smart cube solved to timer stop">Put-down</th>
                    <th scope="col">Pauses</th>
                  </tr>
                </thead>
                <tbody>
                  ${twoRowsHtml}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    }

    const solveLogHint = is3x3Puzzle
      ? "Click any column header to sort · Tap any row for full CFOP breakdown &amp; 3D replay"
      : (is2x2Puzzle
          ? "Click any column header to sort · Tap any row for full 1st Layer &amp; CLL breakdown &amp; 3D replay"
          : "Click any column header to sort · Tap any row for solve details");

    html += `
      <div class="stats-subwidget stats-subwidget-log ${s.solveLogOpen ? "" : "is-collapsed"}" data-stats-widget="solveLog">
        <div class="layer-log-header layer-log-header-bar stats-subwidget-head">
          <button type="button" class="stats-subwidget-toggle" data-stats-collapse="solveLog" aria-expanded="${s.solveLogOpen ? "true" : "false"}">
            <span class="chevron" aria-hidden="true"></span>
            <span class="layer-log-title-wrap">
              <span class="layer-log-title">Solve Log &mdash; ${escapeHtml(sess.name)} (${allReversed.length.toLocaleString()}${isCapped ? ` of ${allSessSolves.length.toLocaleString()} total` : ""})</span>
              <span class="layer-log-hint">${solveLogHint}</span>
            </span>
          </button>
          <div class="layer-log-pagination-controls">
            <label class="pagination-size-group" for="sessionLogPageSizeSelect">
              <span class="pagination-size-label">Show:</span>
              <select id="sessionLogPageSizeSelect" class="pagination-size-select" aria-label="Items per page">
                ${LOG_PAGE_SIZE_OPTIONS.map(sz => `<option value="${sz}" ${pageSize === sz ? "selected" : ""}>${sz}</option>`).join("")}
              </select>
            </label>
            <span class="pagination-status-text">
              <strong>${allReversed.length ? startIdx + 1 : 0}&ndash;${endIdx}</strong> of <strong>${allReversed.length}</strong> (${s.sessionLogPage}/${totalPages})
            </span>
            <div class="pagination-nav-group" role="group" aria-label="Page navigation">
              <button type="button" class="btn btn-xs pagination-nav-btn" id="logPageFirstBtn" ${s.sessionLogPage <= 1 ? "disabled" : ""} title="First page">|&lt;</button>
              <button type="button" class="btn btn-xs pagination-nav-btn" id="logPagePrevBtn" ${s.sessionLogPage <= 1 ? "disabled" : ""} title="Previous page">&lt;</button>
              <button type="button" class="btn btn-xs pagination-nav-btn" id="logPageNextBtn" ${s.sessionLogPage >= totalPages ? "disabled" : ""} title="Next page">&gt;</button>
              <button type="button" class="btn btn-xs pagination-nav-btn" id="logPageLastBtn" ${s.sessionLogPage >= totalPages ? "disabled" : ""} title="Final page">&gt;|</button>
            </div>
          </div>
        </div>
        <div class="stats-subwidget-body">
          ${showCbCol ? `
            <div class="reanalyze-selection-bar">
              <span class="reanalyze-selection-info">
                <strong>${selectedCount}</strong> of ${analyzableCount} analyzable solve${analyzableCount === 1 ? "" : "s"} selected
              </span>
              <div class="reanalyze-selection-actions">
                <button type="button" id="reanalyzeSelectAllBtn" class="btn btn-xs">Select All (${analyzableCount})</button>
                <button type="button" id="reanalyzeClearBtn" class="btn btn-xs" ${selectedCount === 0 ? "disabled" : ""}>Clear</button>
                <button type="button" id="reanalyzeRunSelectedBtn" class="btn btn-xs btn-primary" ${selectedCount === 0 ? "disabled" : ""}>&#x21BB; Re-analyze Selected (${selectedCount})</button>
                <button type="button" id="reanalyzeCancelBtn" class="btn btn-xs">Done</button>
              </div>
            </div>
          ` : ""}
    `;

    const cbThHtml = showCbCol
      ? `<th scope="col" class="reanalyze-cb-col" title="Select/deselect all analyzable solves on this page"><input type="checkbox" id="reanalyzeSelectPageCb" ${isPageAllSelected ? "checked" : ""} aria-label="Select all solves on page"></th>`
      : "";
    const cbRowTdHtml = (sv, num, origIdx) => {
      if (!showCbCol) return "";
      const canSelect = isAnalyzableSolve(sv);
      const checked = canSelect && viewState.selectedReanalyzeIndices.has(origIdx);
      return `<td class="reanalyze-cb-col"><input type="checkbox" class="reanalyze-row-cb" data-orig-idx="${origIdx}" ${checked ? "checked" : ""} ${canSelect ? "" : "disabled"} aria-label="Select solve ${num} for re-analysis"></td>`;
    };
    const rowSelClass = (sv, origIdx) => (showCbCol && isAnalyzableSolve(sv) && viewState.selectedReanalyzeIndices.has(origIdx) ? " is-reanalyze-selected" : "");

    if (is3x3Puzzle && !isAdvanced) {
      html += `
        <div class="cfop-table-scroll">
          <table class="layer-log-table cfop-solve-log-table is-basic-log">
            <thead>
              <tr>
                ${cbThHtml}
                <th scope="col" class="sortable" data-log-sort="num" style="width: 42px;">#<span class="sort-icon">${logSortArrow("num")}</span></th>
                <th scope="col" class="sortable" data-log-sort="ms">Time<span class="sort-icon">${logSortArrow("ms")}</span></th>
                <th scope="col" class="sortable" data-log-sort="cross">Cross<span class="sort-icon">${logSortArrow("cross")}</span></th>
                <th scope="col" class="sortable" data-log-sort="f2lTotal">F2L<span class="sort-icon">${logSortArrow("f2lTotal")}</span></th>
                <th scope="col" class="sortable" data-log-sort="oll">OLL<span class="sort-icon">${logSortArrow("oll")}</span></th>
                <th scope="col" class="sortable" data-log-sort="pll">PLL<span class="sort-icon">${logSortArrow("pll")}</span></th>
                <th scope="col" style="width: 78px;">Actions</th>
              </tr>
            </thead>
            <tbody>
      `;

      if (pageRows.length === 0) {
        html += `<tr><td colspan="${showCbCol ? 8 : 7}" class="empty-stats" style="text-align: center; padding: 20px;">No solves match filter "${escapeHtml(viewState.sessionLogFilter)}".</td></tr>`;
      } else {
        pageRows.forEach(({ s: sv, num, origIdx }) => {
          const cfop = ensureSolveCfop(sv, metricOpts);
          const sp = cfop?.splits || {};
          const ollText = sp.oll != null
            ? formatCfopSplitMs(sp.oll)
            : (sv.target === "oll" && sv.id ? escapeHtml(sv.id) : "-");
          const pllText = sp.pll != null
            ? formatCfopSplitMs(sp.pll)
            : (sv.target === "pll" && sv.id ? escapeHtml(sv.id) : "-");
          const hasReplay = Array.isArray(sv.moves) && sv.moves.length > 0;
          html += `
            <tr class="layer-log-row${rowSelClass(sv, origIdx)}" data-index="${origIdx}" data-num="${num}" title="${showCbCol ? "Click to toggle selection" : "Click for solve breakdown"}">
              ${cbRowTdHtml(sv, num, origIdx)}
              <td>${num}</td>
              <td class="layer-time-cell"><strong>${formatSolveDisplay(sv)}</strong></td>
              <td>${formatCfopSplitMs(sp.cross)}</td>
              <td><strong>${formatCfopSplitMs(sp.f2lTotal)}</strong></td>
              <td>${ollText}</td>
              <td>${pllText}</td>
              <td>
                <div class="layer-log-actions">
                  ${hasReplay ? `<button type="button" class="btn-replay-solve" data-index="${origIdx}" data-num="${num}" aria-label="Replay solve ${num}" data-tooltip="Replay solve #${num}">${ICON_PLAY}</button>` : ""}
                  <button type="button" class="btn-reattempt-solve" data-index="${origIdx}" data-num="${num}" aria-label="Reattempt solve ${num}" data-tooltip="Reattempt scramble">${ICON_RESET_ANGLE}</button>
                  <button type="button" class="btn-del-solve" data-index="${origIdx}" data-num="${num}" aria-label="Delete solve ${num}" data-tooltip="Delete solve #${num}">&times;</button>
                </div>
              </td>
            </tr>
          `;
        });
      }

      html += `
            </tbody>
            <tfoot>
              <tr class="cfop-tfoot-page-avg cfop-trim-highlight-row">
                ${showCbCol ? "<td></td>" : ""}
                <th scope="row">Med</th>
                <td><strong>${pageAvg.median?.totalMs != null ? formatSolveTime(pageAvg.median.totalMs) : "-"}</strong></td>
                <td>${formatCfopSplitMs(pageAvg.median?.cross)}</td>
                <td><strong>${formatCfopSplitMs(pageAvg.median?.f2lTotal)}</strong></td>
                <td>${formatCfopSplitMs(pageAvg.median?.oll)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.pll)}</td>
                <td><small class="cfop-sub-meta">Page (${pageSolves.length})</small></td>
              </tr>
              ${hasLast100Comparison ? `
                <tr class="cfop-tfoot-last100 cfop-delta-row">
                  ${showCbCol ? "<td></td>" : ""}
                  <th scope="row" title="Last 100 median vs Session median">L100</th>
                  <td><div class="cfop-cell-stack"><strong>${last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : "-"}</strong>${renderInlineDeltaHtml(last100Avg.median.totalMs, sessionAvg.median.totalMs, {
                    label: "Total",
                    recentLabel: last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : null,
                    sessionLabel: sessionAvg.median.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : null
                  })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.cross)}</span>${renderInlineDeltaHtml(last100Avg.median.cross, sessionAvg.median.cross, { label: "Cross" })}</div></td>
                  <td><div class="cfop-cell-stack"><strong>${formatCfopSplitMs(last100Avg.median.f2lTotal)}</strong>${renderInlineDeltaHtml(last100Avg.median.f2lTotal, sessionAvg.median.f2lTotal, { label: "F2L" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.oll)}</span>${renderInlineDeltaHtml(last100Avg.median.oll, sessionAvg.median.oll, { label: "OLL" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.pll)}</span>${renderInlineDeltaHtml(last100Avg.median.pll, sessionAvg.median.pll, { label: "PLL" })}</div></td>
                  <td><small class="cfop-sub-meta">vs All</small></td>
                </tr>
              ` : ""}
              <tr class="cfop-tfoot-session-avg">
                <th scope="row">All</th>
                <td colspan="${showCbCol ? 7 : 6}">
                  <strong>Median:</strong> ${sessionAvg.median?.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : "-"} &bull;
                  <strong>Trim 10%:</strong> ${sessionAvg.trimMean?.totalMs != null ? formatSolveTime(sessionAvg.trimMean.totalMs) : "-"}
                  <small class="cfop-sub-meta">(${count.toLocaleString()} solves in session)</small>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        </div>
      </div>
      `;
    } else if (is3x3Puzzle) {
      html += `
        <div class="cfop-table-scroll">
          <table class="layer-log-table cfop-solve-log-table">
            <thead>
              <tr>
                ${cbThHtml}
                <th scope="col" class="sortable" data-log-sort="num" style="width: 42px;">#<span class="sort-icon">${logSortArrow("num")}</span></th>
                <th scope="col" class="sortable" data-log-sort="ms">Time<span class="sort-icon">${logSortArrow("ms")}</span></th>
                <th scope="col" class="sortable" data-log-sort="cubeMs" title="Pure smart cube solving time (first turn → solved)">Cube<span class="sort-icon">${logSortArrow("cubeMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="inspectionMs" title="Inspection time before timer start">Insp<span class="sort-icon">${logSortArrow("inspectionMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="pickupMs" title="Timer start → first smart cube turn">Pick-up<span class="sort-icon">${logSortArrow("pickupMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="cross">Cross<span class="sort-icon">${logSortArrow("cross")}</span></th>
                <th scope="col" class="sortable" data-log-sort="f2l1">F2L 1<span class="sort-icon">${logSortArrow("f2l1")}</span></th>
                <th scope="col" class="sortable" data-log-sort="f2l2">F2L 2<span class="sort-icon">${logSortArrow("f2l2")}</span></th>
                <th scope="col" class="sortable" data-log-sort="f2l3">F2L 3<span class="sort-icon">${logSortArrow("f2l3")}</span></th>
                <th scope="col" class="sortable" data-log-sort="f2l4">F2L 4<span class="sort-icon">${logSortArrow("f2l4")}</span></th>
                <th scope="col" class="sortable" data-log-sort="f2lTotal">F2L &Sigma;<span class="sort-icon">${logSortArrow("f2lTotal")}</span></th>
                <th scope="col" class="sortable" data-log-sort="oll">OLL<span class="sort-icon">${logSortArrow("oll")}</span></th>
                <th scope="col" class="sortable" data-log-sort="pll">PLL<span class="sort-icon">${logSortArrow("pll")}</span></th>
                <th scope="col" class="sortable" data-log-sort="putdownMs" title="Smart cube solved → timer stopped">Put-down<span class="sort-icon">${logSortArrow("putdownMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="pauseMs" title="Pauses ≥0.40s">Pauses<span class="sort-icon">${logSortArrow("pauseMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="at" style="width: 52px; text-align: center;">Date<span class="sort-icon">${logSortArrow("at")}</span></th>
                <th scope="col" style="width: 78px;">Actions</th>
              </tr>
            </thead>
            <tbody>
      `;

      if (pageRows.length === 0) {
        html += `<tr><td colspan="${showCbCol ? 18 : 17}" class="empty-stats" style="text-align: center; padding: 20px;">No solves match filter "${escapeHtml(viewState.sessionLogFilter)}".</td></tr>`;
      } else {
        pageRows.forEach(({ s: sv, num, origIdx }) => {
          const cfop = getCfop(sv);
          const sp = cfop?.splits || {};
          const ollCase = cfop?.ollCase;
          const pllCase = cfop?.pllCase;
          const pauses = cfop?.pauses;
          const ollCellHtml = sp.oll != null
            ? `<div class="cfop-cell-stack"><span class="cfop-split-val">${formatCfopSplitMs(sp.oll)}</span>${ollCase?.shortName ? `<span class="badge badge-oll-case" title="${escapeHtml(ollCase.name)}">${escapeHtml(ollCase.shortName)}</span>` : ""}</div>`
            : (sv.target === "oll" && sv.id ? `<span class="badge badge-oll-case">${escapeHtml(sv.id)}</span>` : "-");
          const pllCellHtml = sp.pll != null
            ? `<div class="cfop-cell-stack"><span class="cfop-split-val">${formatCfopSplitMs(sp.pll)}</span>${pllCase?.shortName ? `<span class="badge badge-pll-case" title="${escapeHtml(pllCase.name)}">${escapeHtml(pllCase.shortName)}</span>` : ""}</div>`
            : (sv.target === "pll" && sv.id ? `<span class="badge badge-pll-case">${escapeHtml(sv.id)}</span>` : "-");
          const pauseCellHtml = pauses
            ? `<span class="${pauses.totalCount > 0 ? "pause-cell-warn" : "pause-cell-clean"}">${pauses.totalCount} <small>(${formatCfopSplitMs(pauses.totalMs)})</small></span>`
            : "-";
          const hasReplay = Array.isArray(sv.moves) && sv.moves.length > 0;
          const cubeMsVal = getSolveCubeMs(sv);
          const tpsStr = computeDisplayTps(sv, metricOpts);
          html += `
            <tr class="layer-log-row${rowSelClass(sv, origIdx)}" data-index="${origIdx}" data-num="${num}" title="${showCbCol ? "Click to toggle selection" : "Click for full CFOP breakdown"}">
              ${cbRowTdHtml(sv, num, origIdx)}
              <td>${num}</td>
              <td class="layer-time-cell"><div class="cfop-cell-stack"><strong>${formatSolveDisplay(sv)}</strong>${tpsStr ? `<small class="cfop-sub-meta">${tpsStr} TPS</small>` : ""}</div></td>
              <td><strong>${formatCfopSplitMs(cubeMsVal)}</strong></td>
              <td>${formatCfopSplitMs(sv.inspectionMs)}</td>
              <td>${formatCfopSplitMs(sv.pickupMs)}</td>
              <td>${formatCfopSplitMs(sp.cross)}</td>
              <td>${formatCfopSplitMs(sp.f2l1)}</td>
              <td>${formatCfopSplitMs(sp.f2l2)}</td>
              <td>${formatCfopSplitMs(sp.f2l3)}</td>
              <td>${formatCfopSplitMs(sp.f2l4)}</td>
              <td><strong>${formatCfopSplitMs(sp.f2lTotal)}</strong></td>
              <td>${ollCellHtml}</td>
              <td>${pllCellHtml}</td>
              <td>${formatCfopSplitMs(sv.putdownMs)}</td>
              <td>${pauseCellHtml}</td>
              <td class="layer-date-cell">${renderSolveDateClockHtml(sv.at)}</td>
              <td>
                <div class="layer-log-actions">
                  ${hasReplay ? `<button type="button" class="btn-replay-solve" data-index="${origIdx}" data-num="${num}" aria-label="Replay solve ${num}" data-tooltip="Replay solve #${num}">${ICON_PLAY}</button>` : ""}
                  <button type="button" class="btn-reattempt-solve" data-index="${origIdx}" data-num="${num}" aria-label="Reattempt solve ${num}" data-tooltip="Reattempt scramble">${ICON_RESET_ANGLE}</button>
                  <button type="button" class="btn-del-solve" data-index="${origIdx}" data-num="${num}" aria-label="Delete solve ${num}" data-tooltip="Delete solve #${num}">&times;</button>
                </div>
              </td>
            </tr>
          `;
        });
      }

      html += `
            </tbody>
            <tfoot>
              <tr class="cfop-tfoot-page-avg cfop-trim-highlight-row">
                ${showCbCol ? "<td></td>" : ""}
                <th scope="row">Med</th>
                <td><div class="cfop-cell-stack"><strong>${pageAvg.median?.totalMs != null ? formatSolveTime(pageAvg.median.totalMs) : "-"}</strong><small class="cfop-sub-meta">Page (${pageSolves.length})</small></div></td>
                <td><strong>${formatCfopSplitMs(pageAvg.median?.cubeMs)}</strong></td>
                <td>${formatCfopSplitMs(pageAvg.median?.inspectionMs)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.pickupMs)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.cross)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.f2l1)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.f2l2)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.f2l3)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.f2l4)}</td>
                <td><strong>${formatCfopSplitMs(pageAvg.median?.f2lTotal)}</strong></td>
                <td>${formatCfopSplitMs(pageAvg.median?.oll)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.pll)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.putdownMs)}</td>
                <td>${formatPauseSummary(pageAvg.median?.pauseCount, pageAvg.median?.pauseMs)}</td>
                <td colspan="2"><small class="cfop-sub-meta">Page Median</small></td>
              </tr>
              <tr class="cfop-tfoot-page-avg">
                ${showCbCol ? "<td></td>" : ""}
                <th scope="row">Trim</th>
                <td><div class="cfop-cell-stack"><strong>${pageAvg.trimMean?.totalMs != null ? formatSolveTime(pageAvg.trimMean.totalMs) : "-"}</strong><small class="cfop-sub-meta">Trim10%</small></div></td>
                <td><strong>${formatCfopSplitMs(pageAvg.trimMean?.cubeMs)}</strong></td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.inspectionMs)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.pickupMs)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.cross)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.f2l1)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.f2l2)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.f2l3)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.f2l4)}</td>
                <td><strong>${formatCfopSplitMs(pageAvg.trimMean?.f2lTotal)}</strong></td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.oll)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.pll)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.putdownMs)}</td>
                <td>${formatPauseSummary(pageAvg.trimMean?.pauseCount, pageAvg.trimMean?.pauseMs)}</td>
                <td colspan="2"><small class="cfop-sub-meta">Page Trim 10%</small></td>
              </tr>
              ${hasLast100Comparison ? `
                <tr class="cfop-tfoot-last100 cfop-delta-row">
                  ${showCbCol ? "<td></td>" : ""}
                  <th scope="row" title="Last 100 median vs Session median">L100</th>
                  <td><div class="cfop-cell-stack"><strong>${last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : "-"}</strong>${renderInlineDeltaHtml(last100Avg.median.totalMs, sessionAvg.median.totalMs, {
                    label: "Total",
                    recentLabel: last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : null,
                    sessionLabel: sessionAvg.median.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : null
                  })}</div></td>
                  <td><div class="cfop-cell-stack"><strong>${formatCfopSplitMs(last100Avg.median.cubeMs)}</strong>${renderInlineDeltaHtml(last100Avg.median.cubeMs, sessionAvg.median.cubeMs, { label: "Cube" })}</div></td>
                  <td><small class="cfop-sub-meta">${formatCfopSplitMs(last100Avg.median.inspectionMs)}</small></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.pickupMs)}</span>${renderInlineDeltaHtml(last100Avg.median.pickupMs, sessionAvg.median.pickupMs, { label: "Pick-up" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.cross)}</span>${renderInlineDeltaHtml(last100Avg.median.cross, sessionAvg.median.cross, { label: "Cross" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.f2l1)}</span>${renderInlineDeltaHtml(last100Avg.median.f2l1, sessionAvg.median.f2l1, { label: "F2L 1" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.f2l2)}</span>${renderInlineDeltaHtml(last100Avg.median.f2l2, sessionAvg.median.f2l2, { label: "F2L 2" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.f2l3)}</span>${renderInlineDeltaHtml(last100Avg.median.f2l3, sessionAvg.median.f2l3, { label: "F2L 3" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.f2l4)}</span>${renderInlineDeltaHtml(last100Avg.median.f2l4, sessionAvg.median.f2l4, { label: "F2L 4" })}</div></td>
                  <td><div class="cfop-cell-stack"><strong>${formatCfopSplitMs(last100Avg.median.f2lTotal)}</strong>${renderInlineDeltaHtml(last100Avg.median.f2lTotal, sessionAvg.median.f2lTotal, { label: "F2L" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.oll)}</span>${renderInlineDeltaHtml(last100Avg.median.oll, sessionAvg.median.oll, { label: "OLL" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.pll)}</span>${renderInlineDeltaHtml(last100Avg.median.pll, sessionAvg.median.pll, { label: "PLL" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.putdownMs)}</span>${renderInlineDeltaHtml(last100Avg.median.putdownMs, sessionAvg.median.putdownMs, { label: "Put-down" })}</div></td>
                  <td><div class="cfop-cell-stack">${formatPauseSummary(last100Avg.median.pauseCount, last100Avg.median.pauseMs)}${renderInlineDeltaHtml(last100Avg.median.pauseMs, sessionAvg.median.pauseMs, { label: "Pauses" })}</div></td>
                  <td colspan="2"><small class="cfop-sub-meta">Last 100 vs All</small></td>
                </tr>
              ` : ""}
              <tr class="cfop-tfoot-session-avg">
                <th scope="row">All</th>
                <td colspan="${showCbCol ? 17 : 16}">
                  <strong>Median:</strong> ${sessionAvg.median?.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : "-"} &bull;
                  <strong>Trim 10%:</strong> ${sessionAvg.trimMean?.totalMs != null ? formatSolveTime(sessionAvg.trimMean.totalMs) : "-"}
                  <small class="cfop-sub-meta">(${count} solves in session)</small>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        </div>
      </div>
      `;
      if (isAdvanced) {
        html += renderOllPllCasesBreakdownHtml(displaySolves, {
          ollOpen: s.ollCasesStatsOpen,
          pllOpen: s.pllCasesStatsOpen,
          sortStateByTrack: viewState.ollPllBreakdownSort,
          caseTags: s.caseTags || {},
          llAnalyticsMode: s.llAnalyticsMode || "full",
          ollMode: s.ollMode || s.llAnalyticsMode || "full",
          pllMode: s.pllMode || s.llAnalyticsMode || "full",
          ...metricOpts
        });
      }
    } else if (is2x2Puzzle && !isAdvanced) {
      const layerHdr = twoByTwoMethod === "ortega" ? "1st Face" : "1st Layer";
      const llHdr = twoByTwoMethod === "ortega" ? "OLL+PBL" : "CLL";
      html += `
        <div class="cfop-table-scroll">
          <table class="layer-log-table cfop-solve-log-table is-basic-log">
            <thead>
              <tr>
                ${cbThHtml}
                <th scope="col" class="sortable" data-log-sort="num" style="width: 42px;">#<span class="sort-icon">${logSortArrow("num")}</span></th>
                <th scope="col" class="sortable" data-log-sort="ms">Time<span class="sort-icon">${logSortArrow("ms")}</span></th>
                <th scope="col" class="sortable" data-log-sort="layer">${layerHdr}<span class="sort-icon">${logSortArrow("layer")}</span></th>
                <th scope="col" class="sortable" data-log-sort="cll">${llHdr}<span class="sort-icon">${logSortArrow("cll")}</span></th>
                <th scope="col" style="width: 78px;">Actions</th>
              </tr>
            </thead>
            <tbody>
      `;

      if (pageRows.length === 0) {
        html += `<tr><td colspan="${showCbCol ? 6 : 5}" class="empty-stats" style="text-align: center; padding: 20px;">No solves match filter "${escapeHtml(viewState.sessionLogFilter)}".</td></tr>`;
      } else {
        pageRows.forEach(({ s: sv, num, origIdx }) => {
          const two = ensureSolveTwoByTwo(sv, twoByTwoOpts);
          const hasReplay = Array.isArray(sv.moves) && sv.moves.length > 0;
          html += `
            <tr class="layer-log-row${rowSelClass(sv, origIdx)}" data-index="${origIdx}" data-num="${num}" title="${showCbCol ? "Click to toggle selection" : "Click for solve breakdown"}">
              ${cbRowTdHtml(sv, num, origIdx)}
              <td>${num}</td>
              <td class="layer-time-cell"><strong>${formatSolveDisplay(sv)}</strong></td>
              <td>${renderTwoByTwoLayerCellHtml(two, sv, { compact: true })}</td>
              <td>${renderTwoByTwoCllCellHtml(two, sv, { compact: true })}</td>
              <td>
                <div class="layer-log-actions">
                  ${hasReplay ? `<button type="button" class="btn-replay-solve" data-index="${origIdx}" data-num="${num}" aria-label="Replay solve ${num}" data-tooltip="Replay solve #${num}">${ICON_PLAY}</button>` : ""}
                  <button type="button" class="btn-reattempt-solve" data-index="${origIdx}" data-num="${num}" aria-label="Reattempt solve ${num}" data-tooltip="Reattempt scramble">${ICON_RESET_ANGLE}</button>
                  <button type="button" class="btn-del-solve" data-index="${origIdx}" data-num="${num}" aria-label="Delete solve ${num}" data-tooltip="Delete solve #${num}">&times;</button>
                </div>
              </td>
            </tr>
          `;
        });
      }

      const pageLayerMed = twoByTwoMethod === "ortega"
        ? (pageAvg.median?.face ?? pageAvg.median?.layer)
        : (pageAvg.median?.layer ?? pageAvg.median?.face);
      const pageLlMed = pageAvg.median?.cll != null
        ? pageAvg.median.cll
        : ((pageAvg.median?.oll != null || pageAvg.median?.pbl != null) ? ((pageAvg.median?.oll || 0) + (pageAvg.median?.pbl || 0)) : null);
      const pickBasicTwoLayerMed = (obj) => twoByTwoMethod === "ortega" ? (obj?.face ?? obj?.layer) : (obj?.layer ?? obj?.face);
      const pickBasicTwoLlMed = (obj) => obj?.cll != null ? obj.cll : ((obj?.oll != null || obj?.pbl != null) ? ((obj?.oll || 0) + (obj?.pbl || 0)) : null);
      const last100LayerMed = hasLast100Comparison ? pickBasicTwoLayerMed(last100Avg.median) : null;
      const sessionLayerMed = hasLast100Comparison ? pickBasicTwoLayerMed(sessionAvg.median) : null;
      const last100LlMed = hasLast100Comparison ? pickBasicTwoLlMed(last100Avg.median) : null;
      const sessionLlMed = hasLast100Comparison ? pickBasicTwoLlMed(sessionAvg.median) : null;

      html += `
            </tbody>
            <tfoot>
              <tr class="cfop-tfoot-page-avg cfop-trim-highlight-row">
                ${showCbCol ? "<td></td>" : ""}
                <th scope="row">Med</th>
                <td><strong>${pageAvg.median?.totalMs != null ? formatSolveTime(pageAvg.median.totalMs) : "-"}</strong></td>
                <td>${formatCfopSplitMs(pageLayerMed)}</td>
                <td>${formatCfopSplitMs(pageLlMed)}</td>
                <td><small class="cfop-sub-meta">Page (${pageSolves.length})</small></td>
              </tr>
              ${hasLast100Comparison ? `
                <tr class="cfop-tfoot-last100 cfop-delta-row">
                  ${showCbCol ? "<td></td>" : ""}
                  <th scope="row" title="Last 100 median vs Session median">L100</th>
                  <td><div class="cfop-cell-stack"><strong>${last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : "-"}</strong>${renderInlineDeltaHtml(last100Avg.median.totalMs, sessionAvg.median.totalMs, {
                    label: "Total",
                    recentLabel: last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : null,
                    sessionLabel: sessionAvg.median.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : null
                  })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100LayerMed)}</span>${renderInlineDeltaHtml(last100LayerMed, sessionLayerMed, { label: layerHdr })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100LlMed)}</span>${renderInlineDeltaHtml(last100LlMed, sessionLlMed, { label: llHdr })}</div></td>
                  <td><small class="cfop-sub-meta">vs All</small></td>
                </tr>
              ` : ""}
              <tr class="cfop-tfoot-session-avg">
                <th scope="row">All</th>
                <td colspan="${showCbCol ? 5 : 4}">
                  <strong>Median:</strong> ${sessionAvg.median?.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : "-"} &bull;
                  <strong>Trim 10%:</strong> ${sessionAvg.trimMean?.totalMs != null ? formatSolveTime(sessionAvg.trimMean.totalMs) : "-"}
                  <small class="cfop-sub-meta">(${count.toLocaleString()} solves in session)</small>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        </div>
      </div>
      `;
    } else if (is2x2Puzzle) {
      const layerHdr = twoByTwoMethod === "ortega" ? "1st Face" : "1st Layer";
      const llHdr = twoByTwoMethod === "ortega" ? "OLL+PBL" : (twoByTwoMethod === "auto" ? "CLL / LL" : "CLL");
      html += `
        <div class="cfop-table-scroll">
          <table class="layer-log-table cfop-solve-log-table">
            <thead>
              <tr>
                ${cbThHtml}
                <th scope="col" class="sortable" data-log-sort="num" style="width: 42px;">#<span class="sort-icon">${logSortArrow("num")}</span></th>
                <th scope="col" class="sortable" data-log-sort="ms">Time<span class="sort-icon">${logSortArrow("ms")}</span></th>
                <th scope="col" class="sortable" data-log-sort="cubeMs" title="Pure smart cube solving time (first turn → solved)">Cube<span class="sort-icon">${logSortArrow("cubeMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="inspectionMs" title="Inspection time before timer start">Insp<span class="sort-icon">${logSortArrow("inspectionMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="pickupMs" title="Timer start → first smart cube turn">Pick-up<span class="sort-icon">${logSortArrow("pickupMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="layer">${layerHdr}<span class="sort-icon">${logSortArrow("layer")}</span></th>
                <th scope="col" class="sortable" data-log-sort="cll">${llHdr}<span class="sort-icon">${logSortArrow("cll")}</span></th>
                <th scope="col" class="sortable" data-log-sort="putdownMs" title="Smart cube solved → timer stopped">Put-down<span class="sort-icon">${logSortArrow("putdownMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="pauseMs" title="Pauses ≥0.40s">Pauses<span class="sort-icon">${logSortArrow("pauseMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="at" style="width: 52px; text-align: center;">Date<span class="sort-icon">${logSortArrow("at")}</span></th>
                <th scope="col" style="width: 78px;">Actions</th>
              </tr>
            </thead>
            <tbody>
      `;

      if (pageRows.length === 0) {
        html += `<tr><td colspan="${showCbCol ? 12 : 11}" class="empty-stats" style="text-align: center; padding: 20px;">No solves match filter "${escapeHtml(viewState.sessionLogFilter)}".</td></tr>`;
      } else {
        pageRows.forEach(({ s: sv, num, origIdx }) => {
          const two = getTwo(sv);
          const pauses = two?.pauses;
          const pauseCellHtml = pauses
            ? `<span class="${pauses.totalCount > 0 ? "pause-cell-warn" : "pause-cell-clean"}">${pauses.totalCount} <small>(${formatCfopSplitMs(pauses.totalMs)})</small></span>`
            : "-";
          const hasReplay = Array.isArray(sv.moves) && sv.moves.length > 0;
          const cubeMsVal = getSolveCubeMs(sv);
          const tpsStr = computeDisplayTps(sv, metricOpts);
          html += `
            <tr class="layer-log-row${rowSelClass(sv, origIdx)}" data-index="${origIdx}" data-num="${num}" title="${showCbCol ? "Click to toggle selection" : "Click for full 1st Layer & CLL breakdown"}">
              ${cbRowTdHtml(sv, num, origIdx)}
              <td>${num}</td>
              <td class="layer-time-cell"><div class="cfop-cell-stack"><strong>${formatSolveDisplay(sv)}</strong>${tpsStr ? `<small class="cfop-sub-meta">${tpsStr} TPS</small>` : ""}</div></td>
              <td><strong>${formatCfopSplitMs(cubeMsVal)}</strong></td>
              <td>${formatCfopSplitMs(sv.inspectionMs)}</td>
              <td>${formatCfopSplitMs(sv.pickupMs)}</td>
              <td>${renderTwoByTwoLayerCellHtml(two, sv, { compact: false })}</td>
              <td>${renderTwoByTwoCllCellHtml(two, sv, { compact: false })}</td>
              <td>${formatCfopSplitMs(sv.putdownMs)}</td>
              <td>${pauseCellHtml}</td>
              <td class="layer-date-cell">${renderSolveDateClockHtml(sv.at)}</td>
              <td>
                <div class="layer-log-actions">
                  ${hasReplay ? `<button type="button" class="btn-replay-solve" data-index="${origIdx}" data-num="${num}" aria-label="Replay solve ${num}" data-tooltip="Replay solve #${num}">${ICON_PLAY}</button>` : ""}
                  <button type="button" class="btn-reattempt-solve" data-index="${origIdx}" data-num="${num}" aria-label="Reattempt solve ${num}" data-tooltip="Reattempt scramble">${ICON_RESET_ANGLE}</button>
                  <button type="button" class="btn-del-solve" data-index="${origIdx}" data-num="${num}" aria-label="Delete solve ${num}" data-tooltip="Delete solve #${num}">&times;</button>
                </div>
              </td>
            </tr>
          `;
        });
      }

      const pickLayerVal = (obj) => twoByTwoMethod === "ortega" ? (obj?.face ?? obj?.layer) : (obj?.layer ?? obj?.face);
      const pickLlVal = (obj) => obj?.cll != null ? obj.cll : ((obj?.oll != null || obj?.pbl != null) ? ((obj?.oll || 0) + (obj?.pbl || 0)) : null);

      html += `
            </tbody>
            <tfoot>
              <tr class="cfop-tfoot-page-avg cfop-trim-highlight-row">
                ${showCbCol ? "<td></td>" : ""}
                <th scope="row">Med</th>
                <td><div class="cfop-cell-stack"><strong>${pageAvg.median?.totalMs != null ? formatSolveTime(pageAvg.median.totalMs) : "-"}</strong><small class="cfop-sub-meta">Page (${pageSolves.length})</small></div></td>
                <td><strong>${formatCfopSplitMs(pageAvg.median?.cubeMs)}</strong></td>
                <td>${formatCfopSplitMs(pageAvg.median?.inspectionMs)}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.pickupMs)}</td>
                <td>${formatCfopSplitMs(pickLayerVal(pageAvg.median))}${pageAvg.median?.layerMoves != null ? ` <small class="cfop-sub-meta">(${pageAvg.median.layerMoves}m)</small>` : ""}</td>
                <td>${formatCfopSplitMs(pickLlVal(pageAvg.median))}${pageAvg.median?.cllMoves != null ? ` <small class="cfop-sub-meta">(${pageAvg.median.cllMoves}m)</small>` : ""}</td>
                <td>${formatCfopSplitMs(pageAvg.median?.putdownMs)}</td>
                <td>${formatPauseSummary(pageAvg.median?.pauseCount, pageAvg.median?.pauseMs)}</td>
                <td colspan="2"><small class="cfop-sub-meta">Page Median</small></td>
              </tr>
              <tr class="cfop-tfoot-page-avg">
                ${showCbCol ? "<td></td>" : ""}
                <th scope="row">Trim</th>
                <td><div class="cfop-cell-stack"><strong>${pageAvg.trimMean?.totalMs != null ? formatSolveTime(pageAvg.trimMean.totalMs) : "-"}</strong><small class="cfop-sub-meta">Trim10%</small></div></td>
                <td><strong>${formatCfopSplitMs(pageAvg.trimMean?.cubeMs)}</strong></td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.inspectionMs)}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.pickupMs)}</td>
                <td>${formatCfopSplitMs(pickLayerVal(pageAvg.trimMean))}</td>
                <td>${formatCfopSplitMs(pickLlVal(pageAvg.trimMean))}</td>
                <td>${formatCfopSplitMs(pageAvg.trimMean?.putdownMs)}</td>
                <td>${formatPauseSummary(pageAvg.trimMean?.pauseCount, pageAvg.trimMean?.pauseMs)}</td>
                <td colspan="2"><small class="cfop-sub-meta">Page Trim 10%</small></td>
              </tr>
              ${hasLast100Comparison ? `
                <tr class="cfop-tfoot-last100 cfop-delta-row">
                  ${showCbCol ? "<td></td>" : ""}
                  <th scope="row" title="Last 100 median vs Session median">L100</th>
                  <td><div class="cfop-cell-stack"><strong>${last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : "-"}</strong>${renderInlineDeltaHtml(last100Avg.median.totalMs, sessionAvg.median.totalMs, {
                    label: "Total",
                    recentLabel: last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : null,
                    sessionLabel: sessionAvg.median.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : null
                  })}</div></td>
                  <td><div class="cfop-cell-stack"><strong>${formatCfopSplitMs(last100Avg.median.cubeMs)}</strong>${renderInlineDeltaHtml(last100Avg.median.cubeMs, sessionAvg.median.cubeMs, { label: "Cube" })}</div></td>
                  <td><small class="cfop-sub-meta">${formatCfopSplitMs(last100Avg.median.inspectionMs)}</small></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.pickupMs)}</span>${renderInlineDeltaHtml(last100Avg.median.pickupMs, sessionAvg.median.pickupMs, { label: "Pick-up" })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(pickLayerVal(last100Avg.median))}</span>${renderInlineDeltaHtml(pickLayerVal(last100Avg.median), pickLayerVal(sessionAvg.median), { label: layerHdr })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(pickLlVal(last100Avg.median))}</span>${renderInlineDeltaHtml(pickLlVal(last100Avg.median), pickLlVal(sessionAvg.median), { label: llHdr })}</div></td>
                  <td><div class="cfop-cell-stack"><span>${formatCfopSplitMs(last100Avg.median.putdownMs)}</span>${renderInlineDeltaHtml(last100Avg.median.putdownMs, sessionAvg.median.putdownMs, { label: "Put-down" })}</div></td>
                  <td><div class="cfop-cell-stack">${formatPauseSummary(last100Avg.median.pauseCount, last100Avg.median.pauseMs)}${renderInlineDeltaHtml(last100Avg.median.pauseMs, sessionAvg.median.pauseMs, { label: "Pauses" })}</div></td>
                  <td colspan="2"><small class="cfop-sub-meta">Last 100 vs All</small></td>
                </tr>
              ` : ""}
              <tr class="cfop-tfoot-session-avg">
                <th scope="row">All</th>
                <td colspan="${showCbCol ? 11 : 10}">
                  <strong>Median:</strong> ${sessionAvg.median?.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : "-"} &bull;
                  <strong>Trim 10%:</strong> ${sessionAvg.trimMean?.totalMs != null ? formatSolveTime(sessionAvg.trimMean.totalMs) : "-"}
                  <small class="cfop-sub-meta">(${count} solves in session)</small>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        </div>
      </div>
      `;
      if (s.firstLayerStatsOpen === false) {
        html += renderCollapsedSubwidgetShell({
          widgetKey: "firstLayerBreakdown",
          cardClass: "first-layer-stats-card",
          collapseKey: "firstLayerBreakdown",
          title: twoByTwoMethod === "ortega" ? "1st Face Breakdown (by Color &amp; Moves)" : "1st Layer Breakdown (by Color &amp; Moves)",
          hint: "Color distribution, moves & histogram"
        });
      } else {
        html += renderFirstLayerBreakdownHtml(displaySolves, {
          isOpen: true,
          twoByTwoMethod,
          layerTargetFaces: s.layerTargetFaces,
          solveEntries: filteredEntries,
          badLimit: viewState.firstLayerBadLimit,
          badSort: viewState.firstLayerBadSort,
          badShowHidden: viewState.firstLayerBadShowHidden,
          scope: viewState.firstLayerScope,
          ...metricOpts
        });
      }
      html += renderCllCasesBreakdownHtml(displaySolves, {
        cllOpen: s.ollCasesStatsOpen,
        sortStateByTrack: viewState.ollPllBreakdownSort,
        caseTags: s.caseTags || {},
        twoByTwoMethod,
        layerTargetFaces: s.layerTargetFaces,
        ...metricOpts
      });
    } else if (!isAdvanced) {
      html += `
        <div class="cfop-table-scroll">
          <table class="layer-log-table standard-solve-log-table is-basic-log">
            <thead>
              <tr>
                <th scope="col" class="sortable" data-log-sort="num" style="width: 44px;">#<span class="sort-icon">${logSortArrow("num")}</span></th>
                <th scope="col" class="sortable" data-log-sort="ms" style="width: 110px;">Time<span class="sort-icon">${logSortArrow("ms")}</span></th>
                <th scope="col" class="sortable" data-log-sort="id" style="width: 140px;">Case / Target<span class="sort-icon">${logSortArrow("id")}</span></th>
                <th scope="col">Scramble</th>
                <th scope="col" style="width: 84px;">Actions</th>
              </tr>
            </thead>
            <tbody>
      `;

      if (pageRows.length === 0) {
        html += `<tr><td colspan="5" class="empty-stats" style="text-align: center; padding: 20px;">No solves match filter "${escapeHtml(viewState.sessionLogFilter)}".</td></tr>`;
      } else {
        pageRows.forEach(({ s: sv, num, origIdx }) => {
          const targetBadge = sv.id
            ? `<span class="badge">${escapeHtml(sv.id)}</span>`
            : `<span class="badge badge-subtle">${escapeHtml(getSolveTargetLabel(sv.puzzle || s.currentPuzzle, sv.target))}</span>`;
          const hasReplay = Array.isArray(sv.moves) && sv.moves.length > 0;
          html += `
            <tr class="layer-log-row" data-index="${origIdx}" data-num="${num}" title="Click to view solve details">
              <td>${num}</td>
              <td class="layer-time-cell"><strong>${formatSolveDisplay(sv)}</strong></td>
              <td>${targetBadge}</td>
              <td class="standard-log-scramble-cell"><code>${escapeHtml(sv.scramble || "-")}</code></td>
              <td>
                <div class="layer-log-actions">
                  ${hasReplay ? `<button type="button" class="btn-replay-solve" data-index="${origIdx}" data-num="${num}" aria-label="Replay solve ${num}" data-tooltip="Replay solve #${num}">${ICON_PLAY}</button>` : ""}
                  <button type="button" class="btn-reattempt-solve" data-index="${origIdx}" data-num="${num}" aria-label="Reattempt solve ${num}" data-tooltip="Reattempt scramble">${ICON_RESET_ANGLE}</button>
                  <button type="button" class="btn-del-solve" data-index="${origIdx}" data-num="${num}" aria-label="Delete solve ${num}" data-tooltip="Delete solve #${num}">&times;</button>
                </div>
              </td>
            </tr>
          `;
        });
      }

      html += `
            </tbody>
            <tfoot>
              <tr class="cfop-tfoot-page-avg">
                <th scope="row">Page</th>
                <td colspan="4">
                  <strong>Median:</strong> ${pageAvg.median?.totalMs != null ? formatSolveTime(pageAvg.median.totalMs) : "-"} &bull;
                  <strong>Trim 10%:</strong> ${pageAvg.trimMean?.totalMs != null ? formatSolveTime(pageAvg.trimMean.totalMs) : "-"}
                  <small class="cfop-sub-meta">(${pageSolves.length} solves on page)</small>
                </td>
              </tr>
              ${hasLast100Comparison ? `
                <tr class="cfop-tfoot-last100 cfop-delta-row">
                  <th scope="row">Last 100</th>
                  <td colspan="4">
                    <strong>Median:</strong> ${last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : "-"}
                    ${renderInlineDeltaHtml(last100Avg.median.totalMs, sessionAvg.median.totalMs, {
                      label: "Total",
                      recentLabel: last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : null,
                      sessionLabel: sessionAvg.median.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : null
                    })}
                    <small class="cfop-sub-meta">(vs Session median ${sessionAvg.median.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : "-"})</small>
                  </td>
                </tr>
              ` : ""}
              <tr class="cfop-tfoot-session-avg">
                <th scope="row">All</th>
                <td colspan="4">
                  <strong>Median:</strong> ${sessionAvg.median?.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : "-"} &bull;
                  <strong>Trim 10%:</strong> ${sessionAvg.trimMean?.totalMs != null ? formatSolveTime(sessionAvg.trimMean.totalMs) : "-"}
                  <small class="cfop-sub-meta">(${count.toLocaleString()} solves in session)</small>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        </div>
      </div>
      `;
    } else {
      html += `
        <div class="cfop-table-scroll">
          <table class="layer-log-table standard-solve-log-table">
            <thead>
              <tr>
                <th scope="col" class="sortable" data-log-sort="num" style="width: 44px;">#<span class="sort-icon">${logSortArrow("num")}</span></th>
                <th scope="col" class="sortable" data-log-sort="ms" style="width: 110px;">Time<span class="sort-icon">${logSortArrow("ms")}</span></th>
                <th scope="col" class="sortable" data-log-sort="cubeMs" style="width: 78px;" title="Pure smart cube solving time (first turn → solved)">Cube<span class="sort-icon">${logSortArrow("cubeMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="inspectionMs" style="width: 72px;" title="Inspection time before timer start">Insp<span class="sort-icon">${logSortArrow("inspectionMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="pickupMs" style="width: 78px;" title="Timer start → first smart cube turn">Pick-up<span class="sort-icon">${logSortArrow("pickupMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="putdownMs" style="width: 78px;" title="Smart cube solved → timer stopped">Put-down<span class="sort-icon">${logSortArrow("putdownMs")}</span></th>
                <th scope="col" class="sortable" data-log-sort="id" style="width: 140px;">Case / Target<span class="sort-icon">${logSortArrow("id")}</span></th>
                <th scope="col">Scramble</th>
                <th scope="col" class="sortable" data-log-sort="at" style="width: 56px; text-align: center;">Date<span class="sort-icon">${logSortArrow("at")}</span></th>
                <th scope="col" style="width: 84px;">Actions</th>
              </tr>
            </thead>
            <tbody>
      `;

      if (pageRows.length === 0) {
        html += `<tr><td colspan="10" class="empty-stats" style="text-align: center; padding: 20px;">No solves match filter "${escapeHtml(viewState.sessionLogFilter)}".</td></tr>`;
      } else {
        pageRows.forEach(({ s: sv, num, origIdx }) => {
          const targetBadge = sv.id
            ? `<span class="badge">${escapeHtml(sv.id)}</span>`
            : `<span class="badge badge-subtle">${escapeHtml(getSolveTargetLabel(sv.puzzle || s.currentPuzzle, sv.target))}</span>`;
          const hasReplay = Array.isArray(sv.moves) && sv.moves.length > 0;
          const cubeMsVal = getSolveCubeMs(sv);
          const tpsStr = computeDisplayTps(sv, metricOpts);
          html += `
            <tr class="layer-log-row" data-index="${origIdx}" data-num="${num}" title="Click to view solve details">
              <td>${num}</td>
              <td class="layer-time-cell"><div class="cfop-cell-stack"><strong>${formatSolveDisplay(sv)}</strong>${tpsStr ? `<small class="cfop-sub-meta">${tpsStr} TPS</small>` : ""}</div></td>
              <td><strong>${formatCfopSplitMs(cubeMsVal)}</strong></td>
              <td>${formatCfopSplitMs(sv.inspectionMs)}</td>
              <td>${formatCfopSplitMs(sv.pickupMs)}</td>
              <td>${formatCfopSplitMs(sv.putdownMs)}</td>
              <td>${targetBadge}</td>
              <td class="standard-log-scramble-cell"><code>${escapeHtml(sv.scramble || "-")}</code></td>
              <td class="layer-date-cell">${renderSolveDateClockHtml(sv.at)}</td>
              <td>
                <div class="layer-log-actions">
                  ${hasReplay ? `<button type="button" class="btn-replay-solve" data-index="${origIdx}" data-num="${num}" aria-label="Replay solve ${num}" data-tooltip="Replay solve #${num}">${ICON_PLAY}</button>` : ""}
                  <button type="button" class="btn-reattempt-solve" data-index="${origIdx}" data-num="${num}" aria-label="Reattempt solve ${num}" data-tooltip="Reattempt scramble">${ICON_RESET_ANGLE}</button>
                  <button type="button" class="btn-del-solve" data-index="${origIdx}" data-num="${num}" aria-label="Delete solve ${num}" data-tooltip="Delete solve #${num}">&times;</button>
                </div>
              </td>
            </tr>
          `;
        });
      }

      html += `
            </tbody>
            <tfoot>
              <tr class="cfop-tfoot-page-avg">
                <th scope="row">Page</th>
                <td colspan="9">
                  <strong>Median:</strong> ${pageAvg.median?.totalMs != null ? formatSolveTime(pageAvg.median.totalMs) : "-"} &bull;
                  <strong>Trim 10%:</strong> ${pageAvg.trimMean?.totalMs != null ? formatSolveTime(pageAvg.trimMean.totalMs) : "-"}
                  <small class="cfop-sub-meta">(${pageSolves.length} solves on page)</small>
                </td>
              </tr>
              ${hasLast100Comparison ? `
                <tr class="cfop-tfoot-last100 cfop-delta-row">
                  <th scope="row">Last 100</th>
                  <td colspan="9">
                    <strong>Median:</strong> ${last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : "-"}
                    ${renderInlineDeltaHtml(last100Avg.median.totalMs, sessionAvg.median.totalMs, {
                      label: "Total",
                      recentLabel: last100Avg.median.totalMs != null ? formatSolveTime(last100Avg.median.totalMs) : null,
                      sessionLabel: sessionAvg.median.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : null
                    })}
                    <small class="cfop-sub-meta">(vs Session median ${sessionAvg.median.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : "-"})</small>
                  </td>
                </tr>
              ` : ""}
              <tr class="cfop-tfoot-session-avg">
                <th scope="row">All</th>
                <td colspan="9">
                  <strong>Median:</strong> ${sessionAvg.median?.totalMs != null ? formatSolveTime(sessionAvg.median.totalMs) : "-"} &bull;
                  <strong>Trim 10%:</strong> ${sessionAvg.trimMean?.totalMs != null ? formatSolveTime(sessionAvg.trimMean.totalMs) : "-"}
                  <small class="cfop-sub-meta">(${count} solves in session)</small>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        </div>
      </div>
      `;
    }

    container.innerHTML = html;

    const ctx = {
      container,
      s,
      sess,
      allSessSolves,
      analyzableOrigIdxSet,
      analyzableEntries,
      pageAnalyzableOrigIndices,
      isPageAllSelected,
      allIndexed,
      totalPages,
      hasLast100Breakdown: displaySolves.length > 100,
      showCbCol,
      is2x2Puzzle,
      twoByTwoOpts,
      metricOpts
    };
    eventBinder.bindContainerEvents(container, ctx);
  }
  return { render };
}
