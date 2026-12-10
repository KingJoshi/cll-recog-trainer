// Container-level delegated event handling + minimal-mock fallback for SessionLogView

import { getSolveTargetLabel, PUZZLES } from '../../data/algRegistry.js';
import {
  reanalyzeCfopSolvesAsync,
  reanalyzeTwoByTwoSolvesAsync
} from '../../workers/solverWorkerClient.js';
import { getSolveFingerprint } from '../../services/syncMerge.js';
import { recordTombstone } from '../../services/syncStorage.js';
import { BAD_FIRST_LAYER_LIMIT_OPTIONS } from '../../twoByTwoAnalyzer.js';
import { LOG_PAGE_SIZE_OPTIONS } from '../../state/appStore.js';
import { planSessionSplitByTarget } from '../../state/sessionStore.js';
import { showToast } from '../../ui/toastService.js';
import { formatSolveDisplay } from '../../services/htmlUtils.js';
import { sanitizeCfopGoalSec } from './cfopGoalCoach.js';

export function createSessionLogEventBinder({
  appStore,
  modalManager,
  solveReplayViewer,
  getSolveDetailModal = () => null,
  getSolvePanel = () => null,
  getSessionModal = () => null,
  onStartAlgDrill = null,
  onOpenCaseSolves = null,
  onRender = null,
  viewState
} = {}) {
  const delegatedContainers = new WeakSet();
  const containerCtxMap = new WeakMap();

  function openCaseSolvesFromEl(el, activeCtx) {
    if (!el || typeof onOpenCaseSolves !== "function") return;
    const caseId = el.dataset.caseSolvesId;
    if (!caseId) return;
    const rawPuzzle = el.dataset.caseSolvesPuzzle || activeCtx.s.currentPuzzle;
    const targetPuzzle = activeCtx.s.currentPuzzle === "333oh" && rawPuzzle === "333" ? "333oh" : rawPuzzle;
    onOpenCaseSolves({
      puzzleId: targetPuzzle,
      trackId: el.dataset.caseSolvesTrack || activeCtx.s.currentTrackId,
      caseId,
      caseLabel: el.dataset.caseSolvesLabel || caseId,
      caseName: el.dataset.caseSolvesName || caseId,
      svgCaseId: el.dataset.caseSolvesSvg || caseId,
      solveEntries: activeCtx.allIndexed.map(e => ({ solve: e.s, solveNum: e.num }))
    });
  }

  function applyCustomGoal(rawVal, activeCtx, container) {
    const nextGoal = sanitizeCfopGoalSec(rawVal, 0);
    if (!nextGoal) return;
    activeCtx.s.cfopGoalSec = nextGoal;
    appStore.saveSettings();
    onRender?.(container);
  }

  async function runSelectedReanalyze(activeCtx, container) {
    const selectedSolves = [...viewState.selectedReanalyzeIndices]
      .filter(idx => activeCtx.analyzableOrigIdxSet.has(idx))
      .map(idx => activeCtx.allSessSolves[idx])
      .filter(Boolean);
    if (selectedSolves.length === 0) return;
    const res = activeCtx.is2x2Puzzle
      ? await reanalyzeTwoByTwoSolvesAsync(selectedSolves, activeCtx.twoByTwoOpts)
      : await reanalyzeCfopSolvesAsync(selectedSolves, activeCtx.metricOpts);
    viewState.reanalyzeSelectMode = false;
    viewState.selectedReanalyzeIndices.clear();
    appStore.saveSessions?.();
    getSolvePanel()?.renderSolvePanel?.();
    onRender?.(container);
    showToast(`Re-analyzed ${res.updated} solve${res.updated === 1 ? "" : "s"}.`, "success", 2400);
  }

  async function runSplitSession(activeCtx, container) {
    const curSess = activeCtx.sess;
    const curS = activeCtx.s;
    const puzzle = curSess.puzzle || curS.currentPuzzle || "222";
    const puzzleShortName = PUZZLES[puzzle]?.shortName || puzzle;
    const plan = planSessionSplitByTarget(curS.sessions, curSess.id, {
      puzzleShortName,
      getPuzzleShortName: (pid) => PUZZLES[pid]?.shortName || pid,
      getTargetLabel: (t, pid) => getSolveTargetLabel(pid || puzzle, t)
    });
    if (!plan.canSplit) return;
    const destLines = plan.destinations
      .map(d => `- Move ${d.count} ${d.puzzleLabel ? `${d.puzzleLabel} ` : ""}"${d.targetLabel}${d.timingLabel ? ` · ${d.timingLabel}` : ""}" solve${d.count === 1 ? "" : "s"} -> ${d.action === "merge" ? "existing session" : "new session"} "${d.sessionName}"`)
      .join("\n");
    const ok = await modalManager.confirmDialog({
      title: "Split Mixed Session",
      message: `"${curSess.name}" contains solves from multiple ${plan.hasTimingSplit && plan.hasTargetSplit ? "targets and timing modes" : (plan.hasTimingSplit ? "timing modes (With Timer vs No Timer)" : "targets or puzzles")}.\n\nKeep ${plan.keepCount} "${plan.keepTargetLabel}${plan.keepTimingLabel ? ` · ${plan.keepTimingLabel}` : ""}" solve${plan.keepCount === 1 ? "" : "s"} in "${curSess.name}":\n${destLines}`,
      confirmLabel: `Split ${plan.movedCount} Solve${plan.movedCount === 1 ? "" : "s"}`
    });
    if (!ok) return;
    const res = appStore.splitSessionByTarget(curSess.id);
    if (!res?.canSplit) return;
    viewState.sessionLogFilter = "all";
    curS.sessionLogPage = 1;
    getSessionModal()?.populateSessionSelect?.();
    getSolvePanel()?.renderSolvePanel?.();
    onRender?.(container);
    showToast(`Split ${res.movedCount} solve${res.movedCount === 1 ? "" : "s"} into ${res.destinations.length} target session${res.destinations.length === 1 ? "" : "s"}.`, "success", 3200);
  }

  async function deleteSolveAtIndex(activeCtx, idx, numStr, container) {
    const solve = activeCtx.allSessSolves[idx];
    if (!solve) return;
    const ok = await modalManager.confirmDialog({
      title: "Delete Solve",
      message: `Delete solve #${numStr} (${formatSolveDisplay(solve)})?`,
      confirmLabel: "Delete",
      danger: true
    });
    if (!ok) return;
    const [removed] = activeCtx.allSessSolves.splice(idx, 1);
    const fp = getSolveFingerprint(removed);
    if (fp) recordTombstone("solves", fp);
    if (activeCtx.s.lastSolve === solve || (activeCtx.s.lastSolve && activeCtx.s.lastSolve.at === solve.at)) {
      activeCtx.s.lastSolve = activeCtx.allSessSolves.length ? activeCtx.allSessSolves[activeCtx.allSessSolves.length - 1] : null;
    }
    appStore.setSolves(activeCtx.allSessSolves);
    getSessionModal()?.populateSessionSelect?.();
    getSolvePanel()?.renderSolvePanel?.();
    onRender?.(container);
  }

  function setFirstLayerBadLimit(rawVal, container) {
    const nextLimit = Number(rawVal);
    if (!BAD_FIRST_LAYER_LIMIT_OPTIONS.includes(nextLimit) || nextLimit === viewState.firstLayerBadLimit) return;
    viewState.firstLayerBadLimit = nextLimit;
    onRender?.(container);
  }

  function setFirstLayerBadSort(nextSort, container) {
    const clean = nextSort === "time" ? "time" : "moves";
    if (clean === viewState.firstLayerBadSort) return;
    viewState.firstLayerBadSort = clean;
    onRender?.(container);
  }

  function toggleFirstLayerBadShowHidden(container) {
    viewState.firstLayerBadShowHidden = !viewState.firstLayerBadShowHidden;
    onRender?.(container);
  }

  function unhideAllFirstLayerBad(activeCtx, container) {
    const now = Date.now();
    let restored = 0;
    for (const sv of (activeCtx?.allSessSolves || [])) {
      if (sv && sv.hideBadFirstLayer) {
        delete sv.hideBadFirstLayer;
        sv.updatedAt = now;
        restored++;
      }
    }
    viewState.firstLayerBadShowHidden = false;
    if (restored > 0) {
      appStore.saveSessions?.();
      showToast(`Restored ${restored} solve${restored === 1 ? "" : "s"} to bad solves list.`, "info", 2200);
    }
    onRender?.(container);
  }

  function toggleHideFirstLayerSolve(activeCtx, origIdx, solveNum, action, container) {
    const solve = activeCtx?.allSessSolves?.[origIdx];
    if (!solve) return;
    const shouldHide = action !== "unhide";
    if (shouldHide) {
      solve.hideBadFirstLayer = true;
    } else {
      delete solve.hideBadFirstLayer;
    }
    solve.updatedAt = Date.now();
    appStore.saveSessions?.();
    showToast(
      shouldHide
        ? `Hidden solve #${solveNum || origIdx + 1} from bad list.`
        : `Restored solve #${solveNum || origIdx + 1} to bad list.`,
      "info",
      2200
    );
    onRender?.(container);
  }

  function inspectFirstLayerBadSolve(activeCtx, origIdx, solveNum) {
    const solve = activeCtx?.allSessSolves?.[origIdx];
    if (!solve) return;
    getSolveDetailModal()?.open?.(solve, solveNum, { focusBetterLayer: true });
  }

  function handleCollapseToggle(key, card, btn, curS, container) {
    if (!key || !card) return;
    let nextOpen = true;
    if (key === "solveLog") nextOpen = curS.solveLogOpen = !curS.solveLogOpen;
    else if (key === "charts") nextOpen = curS.chartsStatsOpen = !curS.chartsStatsOpen;
    else if (key === "goalCoach") nextOpen = curS.goalCoachOpen = !curS.goalCoachOpen;
    else if (key === "cfopSummary") nextOpen = curS.cfopSummaryOpen = !curS.cfopSummaryOpen;
    else if (key === "ollCases") nextOpen = curS.ollCasesStatsOpen = !curS.ollCasesStatsOpen;
    else if (key === "pllCases") nextOpen = curS.pllCasesStatsOpen = !curS.pllCasesStatsOpen;
    else if (key === "firstLayerBreakdown") nextOpen = curS.firstLayerStatsOpen = !(curS.firstLayerStatsOpen !== false);
    card.classList.toggle("is-collapsed", !nextOpen);
    btn.setAttribute("aria-expanded", String(nextOpen));
    appStore.saveSettings();
    if (nextOpen && card.dataset.deferredBody === "true") {
      onRender?.(container);
    }
  }

  function bindContainerEvents(container, ctx) {
    containerCtxMap.set(container, ctx);

    // Real DOM containers use container-level event delegation (eliminates 25+ listener loops per render).
    // Minimal test container mocks without addEventListener still receive direct bindings via fallback below.
    if (typeof container.addEventListener === "function") {
      if (!delegatedContainers.has(container)) {
        delegatedContainers.add(container);

        container.addEventListener("click", async (e) => {
          const activeCtx = containerCtxMap.get(container);
          if (!activeCtx) return;
          const target = e?.target;
          const closest = (sel) => (typeof target?.closest === "function" ? target.closest(sel) : null);

          const dateClockBtn = closest(".btn-solve-date-clock");
          if (dateClockBtn) {
            e.stopPropagation();
            const wrap = dateClockBtn.closest(".solve-date-clock-wrap");
            if (!wrap) return;
            const wasOpen = wrap.classList.contains("is-open");
            container.querySelectorAll(".solve-date-clock-wrap.is-open").forEach(other => {
              if (other !== wrap) other.classList.remove("is-open");
            });
            wrap.classList.toggle("is-open", !wasOpen);
            return;
          }

          const replayBtn = closest(".btn-replay-solve");
          if (replayBtn) {
            e.stopPropagation();
            const solve = activeCtx.allSessSolves[Number(replayBtn.dataset.index)];
            if (solve) solveReplayViewer.open(solve, `Solve #${replayBtn.dataset.num} (${activeCtx.sess.name})`);
            return;
          }

          const reattemptBtn = closest(".btn-reattempt-solve");
          if (reattemptBtn) {
            e.stopPropagation();
            const solve = activeCtx.allSessSolves[Number(reattemptBtn.dataset.index)];
            if (solve?.scramble) getSolvePanel()?.reattemptScramble?.(solve.scramble, `solve #${reattemptBtn.dataset.num}`);
            return;
          }

          const delBtn = closest(".btn-del-solve");
          if (delBtn) {
            e.stopPropagation();
            await deleteSolveAtIndex(activeCtx, Number(delBtn.dataset.index), delBtn.dataset.num, container);
            return;
          }

          if (closest(".reanalyze-row-cb") || closest("#reanalyzeSelectPageCb")) {
            e.stopPropagation();
            return;
          }

          const metricBtn = closest("[data-cfop-metric]");
          if (metricBtn) {
            e.stopPropagation();
            const nextMetric = metricBtn.dataset.cfopMetric;
            if (!nextMetric || nextMetric === viewState.cfopAvgMetric) return;
            viewState.cfopAvgMetric = nextMetric;
            onRender?.(container);
            return;
          }

          const goalBtn = closest("[data-cfop-goal]");
          if (goalBtn) {
            e.stopPropagation();
            const nextGoal = sanitizeCfopGoalSec(goalBtn.dataset.cfopGoal, 0);
            if (!nextGoal || nextGoal === Number(activeCtx.s.cfopGoalSec)) return;
            activeCtx.s.cfopGoalSec = nextGoal;
            appStore.saveSettings();
            onRender?.(container);
            return;
          }

          if (closest("[data-cfop-goal-input]")) {
            e.stopPropagation();
            return;
          }

          const goalApplyBtn = closest("[data-cfop-goal-apply]");
          if (goalApplyBtn) {
            e.stopPropagation();
            const customGoalInput = container.querySelector("[data-cfop-goal-input]");
            applyCustomGoal(customGoalInput?.value, activeCtx, container);
            return;
          }

          const ollModeBtn = closest("[data-oll-mode]");
          if (ollModeBtn) {
            e.stopPropagation();
            const nextOllMode = ollModeBtn.dataset.ollMode === "2look" ? "2look" : "full";
            if (nextOllMode === (activeCtx.s.ollMode || activeCtx.s.llAnalyticsMode || "full")) return;
            const genBefore = viewState.renderGen;
            appStore.setOllMode?.(nextOllMode);
            if (viewState.renderGen === genBefore) onRender?.(container);
            return;
          }

          const pllModeBtn = closest("[data-pll-mode]");
          if (pllModeBtn) {
            e.stopPropagation();
            const nextPllMode = pllModeBtn.dataset.pllMode === "2look" ? "2look" : "full";
            if (nextPllMode === (activeCtx.s.pllMode || activeCtx.s.llAnalyticsMode || "full")) return;
            const genBefore = viewState.renderGen;
            appStore.setPllMode?.(nextPllMode);
            if (viewState.renderGen === genBefore) onRender?.(container);
            return;
          }

          const twoMethodBtn = closest("[data-two-method]");
          if (twoMethodBtn) {
            e.stopPropagation();
            const nextMethod = twoMethodBtn.dataset.twoMethod;
            if (!nextMethod || nextMethod === (activeCtx.s.twoByTwoMethod || "cll")) return;
            const genBefore = viewState.renderGen;
            appStore.setTwoByTwoMethod?.(nextMethod);
            if (viewState.renderGen === genBefore) onRender?.(container);
            return;
          }

          const flSortBtn = closest("[data-fl-bad-sort]");
          if (flSortBtn) {
            e.stopPropagation();
            setFirstLayerBadSort(flSortBtn.dataset.flBadSort, container);
            return;
          }

          if (closest("[data-fl-bad-toggle-hidden]")) {
            e.stopPropagation();
            toggleFirstLayerBadShowHidden(container);
            return;
          }

          if (closest("[data-fl-bad-unhide-all]")) {
            e.stopPropagation();
            unhideAllFirstLayerBad(activeCtx, container);
            return;
          }

          const flScopeBtn = closest("[data-fl-scope]");
          if (flScopeBtn) {
            e.stopPropagation();
            const nextScope = flScopeBtn.dataset.flScope === "all" ? "all" : "last100";
            if (viewState.firstLayerScope !== nextScope) {
              viewState.firstLayerScope = nextScope;
              onRender?.(container);
            }
            return;
          }

          const flHideBtn = closest("[data-fl-hide-index]");
          if (flHideBtn) {
            e.stopPropagation();
            toggleHideFirstLayerSolve(
              activeCtx,
              Number(flHideBtn.dataset.flHideIndex),
              flHideBtn.dataset.flHideNum,
              flHideBtn.dataset.flHideAction,
              container
            );
            return;
          }

          const flInspectEl = closest("[data-fl-inspect-index]");
          if (flInspectEl) {
            e.stopPropagation();
            inspectFirstLayerBadSolve(
              activeCtx,
              Number(flInspectEl.dataset.flInspectIndex),
              flInspectEl.dataset.flInspectNum
            );
            return;
          }

          const collapseBtn = closest("[data-stats-collapse]");
          if (collapseBtn) {
            handleCollapseToggle(
              collapseBtn.dataset.statsCollapse,
              collapseBtn.closest(".stats-subwidget"),
              collapseBtn,
              activeCtx.s,
              container
            );
            return;
          }

          const logSortTh = closest("th[data-log-sort]");
          if (logSortTh) {
            const col = logSortTh.dataset.logSort;
            if (!col) return;
            if (viewState.sessionLogSort.col === col) {
              viewState.sessionLogSort.dir = viewState.sessionLogSort.dir === "asc" ? "desc" : "asc";
            } else {
              viewState.sessionLogSort.col = col;
              viewState.sessionLogSort.dir = (col === "num" || col === "at") ? "desc" : "asc";
            }
            activeCtx.s.sessionLogPage = 1;
            onRender?.(container);
            return;
          }

          const bdSortTh = closest("th[data-breakdown-sort]");
          if (bdSortTh) {
            const trackId = bdSortTh.dataset.breakdownTrack || "oll";
            const col = bdSortTh.dataset.breakdownSort;
            if (!col) return;
            const defaultCol = activeCtx.hasLast100Breakdown ? "last100MedianMs" : "medianMs";
            const cur = viewState.ollPllBreakdownSort[trackId] || { col: null, dir: "desc" };
            const effectiveCurCol = cur.col || defaultCol;
            if (effectiveCurCol === col) {
              cur.col = col;
              cur.dir = cur.dir === "asc" ? "desc" : "asc";
            } else {
              cur.col = col;
              cur.dir = (col === "shortName" || col === "group" || col === "bestMs" || col === "delta100Ms") ? "asc" : "desc";
            }
            viewState.ollPllBreakdownSort[trackId] = cur;
            onRender?.(container);
            return;
          }

          const tagBtn = closest(".cfop-case-tag-btn");
          if (tagBtn) {
            e.stopPropagation();
            const caseId = tagBtn.dataset.caseTagId;
            if (!caseId) return;
            appStore.cycleCaseTag(caseId);
            onRender?.(container);
            return;
          }

          const drillCaseBtn = closest(".cfop-drill-case-btn");
          if (drillCaseBtn) {
            e.stopPropagation();
            const puzzleId = drillCaseBtn.dataset.drillPuzzle || activeCtx.s.currentPuzzle;
            const trackId = drillCaseBtn.dataset.drillTrack || activeCtx.s.currentTrackId;
            const caseId = drillCaseBtn.dataset.drillCaseId;
            if (!caseId || typeof onStartAlgDrill !== "function") return;
            const targetPuzzle = activeCtx.s.currentPuzzle === "333oh" && puzzleId === "333" ? "333oh" : puzzleId;
            onStartAlgDrill({ puzzleId: targetPuzzle, trackId, caseIds: [caseId] });
            return;
          }

          const caseSolvesBtn = closest(".cfop-case-solves-btn");
          if (caseSolvesBtn) {
            e.stopPropagation();
            openCaseSolvesFromEl(caseSolvesBtn, activeCtx);
            return;
          }

          const drillWeakestBtn = closest(".cfop-drill-weakest-btn");
          if (drillWeakestBtn) {
            e.stopPropagation();
            const puzzleId = drillWeakestBtn.dataset.drillWeakestPuzzle || activeCtx.s.currentPuzzle;
            const trackId = drillWeakestBtn.dataset.drillWeakestTrack || activeCtx.s.currentTrackId;
            const rawIds = String(drillWeakestBtn.dataset.drillWeakestIds || "").split(",").map(x => x.trim()).filter(Boolean);
            if (rawIds.length === 0 || typeof onStartAlgDrill !== "function") return;
            const targetPuzzle = activeCtx.s.currentPuzzle === "333oh" && puzzleId === "333" ? "333oh" : puzzleId;
            onStartAlgDrill({ puzzleId: targetPuzzle, trackId, caseIds: rawIds });
            return;
          }

          const caseRow = closest(".cfop-case-row-clickable");
          if (caseRow) {
            openCaseSolvesFromEl(caseRow, activeCtx);
            return;
          }

          const subfilterBtn = closest(".stats-subfilter-btn");
          if (subfilterBtn) {
            viewState.sessionLogFilter = subfilterBtn.dataset.logFilter || "all";
            activeCtx.s.sessionLogPage = 1;
            onRender?.(container);
            return;
          }

          if (closest("#toggleHistoryCapBtn")) {
            viewState.showAllHistory = !viewState.showAllHistory;
            activeCtx.s.sessionLogPage = 1;
            onRender?.(container);
            return;
          }

          if (closest("#toggleReanalyzeSelectBtn")) {
            viewState.reanalyzeSelectMode = !viewState.reanalyzeSelectMode;
            if (!viewState.reanalyzeSelectMode) viewState.selectedReanalyzeIndices.clear();
            onRender?.(container);
            return;
          }

          if (closest("#reanalyzeCancelBtn")) {
            viewState.reanalyzeSelectMode = false;
            viewState.selectedReanalyzeIndices.clear();
            onRender?.(container);
            return;
          }

          if (closest("#reanalyzeSelectAllBtn")) {
            for (const entry of activeCtx.analyzableEntries) {
              viewState.selectedReanalyzeIndices.add(entry.origIdx);
            }
            onRender?.(container);
            return;
          }

          if (closest("#reanalyzeClearBtn")) {
            viewState.selectedReanalyzeIndices.clear();
            onRender?.(container);
            return;
          }

          if (closest("#reanalyzeRunSelectedBtn")) {
            await runSelectedReanalyze(activeCtx, container);
            return;
          }

          if (closest("#splitSessionByTargetBtn")) {
            await runSplitSession(activeCtx, container);
            return;
          }

          if (closest("#logPageFirstBtn")) {
            if (activeCtx.s.sessionLogPage > 1) { activeCtx.s.sessionLogPage = 1; onRender?.(container); }
            return;
          }
          if (closest("#logPagePrevBtn")) {
            if (activeCtx.s.sessionLogPage > 1) { activeCtx.s.sessionLogPage--; onRender?.(container); }
            return;
          }
          if (closest("#logPageNextBtn")) {
            if (activeCtx.s.sessionLogPage < activeCtx.totalPages) { activeCtx.s.sessionLogPage++; onRender?.(container); }
            return;
          }
          if (closest("#logPageLastBtn")) {
            if (activeCtx.s.sessionLogPage < activeCtx.totalPages) { activeCtx.s.sessionLogPage = activeCtx.totalPages; onRender?.(container); }
            return;
          }

          const logRow = closest(".layer-log-row");
          if (logRow) {
            if (closest(".btn-del-solve, .btn-reattempt-solve, .btn-replay-solve, .solve-date-clock-wrap, .reanalyze-row-cb")) return;
            const origIdx = Number(logRow.dataset.index);
            if (activeCtx.showCbCol) {
              if (activeCtx.analyzableOrigIdxSet.has(origIdx)) {
                if (viewState.selectedReanalyzeIndices.has(origIdx)) viewState.selectedReanalyzeIndices.delete(origIdx);
                else viewState.selectedReanalyzeIndices.add(origIdx);
                onRender?.(container);
              }
              return;
            }
            const solve = activeCtx.allSessSolves[origIdx];
            if (solve) getSolveDetailModal()?.open?.(solve, logRow.dataset.num);
          }
        });

        container.addEventListener("change", (e) => {
          const activeCtx = containerCtxMap.get(container);
          if (!activeCtx) return;
          const target = e?.target;
          if (!target) return;

          if (target.id === "reanalyzeSelectPageCb") {
            const wantSelect = typeof target.checked === "boolean" ? target.checked : !activeCtx.isPageAllSelected;
            for (const idx of activeCtx.pageAnalyzableOrigIndices) {
              if (wantSelect) viewState.selectedReanalyzeIndices.add(idx);
              else viewState.selectedReanalyzeIndices.delete(idx);
            }
            onRender?.(container);
            return;
          }

          if (target.classList?.contains("reanalyze-row-cb")) {
            e.stopPropagation();
            const origIdx = Number(target.dataset?.origIdx);
            if (!activeCtx.analyzableOrigIdxSet.has(origIdx)) return;
            const checked = typeof target.checked === "boolean" ? target.checked : !viewState.selectedReanalyzeIndices.has(origIdx);
            if (checked) viewState.selectedReanalyzeIndices.add(origIdx);
            else viewState.selectedReanalyzeIndices.delete(origIdx);
            onRender?.(container);
            return;
          }

          if (target.id === "firstLayerBadLimitSelect") {
            setFirstLayerBadLimit(target.value, container);
            return;
          }

          if (target.id === "sessionLogPageSizeSelect") {
            const sz = Number(target.value);
            if (LOG_PAGE_SIZE_OPTIONS.includes(sz)) {
              activeCtx.s.sessionLogPageSize = sz;
              activeCtx.s.sessionLogPage = 1;
              appStore.saveSettings();
              getSolvePanel()?.renderSolvePanel?.();
              onRender?.(container);
            }
          }
        });

        container.addEventListener("keydown", (e) => {
          const activeCtx = containerCtxMap.get(container);
          if (!activeCtx) return;
          if (e.key === "Enter" && e.target?.matches?.("[data-cfop-goal-input]")) {
            e.preventDefault();
            e.stopPropagation();
            applyCustomGoal(e.target.value, activeCtx, container);
          }
        });

        container.addEventListener("mouseout", (e) => {
          const wrap = typeof e?.target?.closest === "function" ? e.target.closest(".solve-date-clock-wrap.is-open") : null;
          if (!wrap) return;
          if (e.relatedTarget && typeof wrap.contains === "function" && wrap.contains(e.relatedTarget)) return;
          wrap.classList.remove("is-open");
          const btn = wrap.querySelector?.(".btn-solve-date-clock");
          if (btn && typeof document !== "undefined" && document.activeElement === btn) btn.blur();
        });
      }
      return;
    }

    const {
      s,
      sess,
      allSessSolves,
      analyzableOrigIdxSet,
      analyzableEntries,
      pageAnalyzableOrigIndices,
      isPageAllSelected,
      totalPages,
      showCbCol
    } = ctx;

    container.querySelectorAll("[data-cfop-metric]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextMetric = btn.dataset.cfopMetric;
        if (!nextMetric || nextMetric === viewState.cfopAvgMetric) return;
        viewState.cfopAvgMetric = nextMetric;
        onRender?.(container);
      });
    });

    container.querySelectorAll("[data-cfop-goal]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextGoal = sanitizeCfopGoalSec(btn.dataset.cfopGoal, 0);
        if (!nextGoal || nextGoal === Number(s.cfopGoalSec)) return;
        s.cfopGoalSec = nextGoal;
        appStore.saveSettings();
        onRender?.(container);
      });
    });

    const customGoalInput = container.querySelector("[data-cfop-goal-input]");
    if (customGoalInput) {
      customGoalInput.addEventListener("click", (e) => e.stopPropagation());
      customGoalInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.stopPropagation();
          applyCustomGoal(customGoalInput.value, ctx, container);
        }
      });
    }
    container.querySelector("[data-cfop-goal-apply]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      applyCustomGoal(customGoalInput?.value, ctx, container);
    });

    container.querySelectorAll("[data-oll-mode]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextOllMode = btn.dataset.ollMode === "2look" ? "2look" : "full";
        if (nextOllMode === (s.ollMode || s.llAnalyticsMode || "full")) return;
        const genBefore = viewState.renderGen;
        appStore.setOllMode?.(nextOllMode);
        if (viewState.renderGen === genBefore) onRender?.(container);
      });
    });

    container.querySelectorAll("[data-pll-mode]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextPllMode = btn.dataset.pllMode === "2look" ? "2look" : "full";
        if (nextPllMode === (s.pllMode || s.llAnalyticsMode || "full")) return;
        const genBefore = viewState.renderGen;
        appStore.setPllMode?.(nextPllMode);
        if (viewState.renderGen === genBefore) onRender?.(container);
      });
    });

    container.querySelectorAll("[data-two-method]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextMethod = btn.dataset.twoMethod;
        if (!nextMethod || nextMethod === (s.twoByTwoMethod || "cll")) return;
        const genBefore = viewState.renderGen;
        appStore.setTwoByTwoMethod?.(nextMethod);
        if (viewState.renderGen === genBefore) onRender?.(container);
      });
    });

    container.querySelector("#firstLayerBadLimitSelect")?.addEventListener("change", (e) => {
      setFirstLayerBadLimit(e.target?.value, container);
    });
    container.querySelectorAll("[data-fl-bad-sort]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        setFirstLayerBadSort(btn.dataset.flBadSort, container);
      });
    });
    container.querySelector("[data-fl-bad-toggle-hidden]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFirstLayerBadShowHidden(container);
    });
    container.querySelector("[data-fl-bad-unhide-all]")?.addEventListener("click", (e) => {
      e.stopPropagation();
      unhideAllFirstLayerBad(ctx, container);
    });
    container.querySelectorAll("[data-fl-hide-index]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleHideFirstLayerSolve(ctx, Number(btn.dataset.flHideIndex), btn.dataset.flHideNum, btn.dataset.flHideAction, container);
      });
    });
    container.querySelectorAll(".first-layer-bad-row").forEach(row => {
      row.addEventListener("click", (e) => {
        if (e.target?.closest?.("[data-fl-hide-index]")) return;
        inspectFirstLayerBadSolve(ctx, Number(row.dataset.flInspectIndex), row.dataset.flInspectNum);
      });
    });
    container.querySelectorAll(".first-layer-bad-inspect-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        inspectFirstLayerBadSolve(ctx, Number(btn.dataset.flInspectIndex), btn.dataset.flInspectNum);
      });
    });

    container.querySelectorAll("[data-stats-collapse]").forEach(btn => {
      btn.addEventListener("click", () => {
        handleCollapseToggle(btn.dataset.statsCollapse, btn.closest(".stats-subwidget"), btn, s, container);
      });
    });

    container.querySelectorAll("th[data-log-sort]").forEach(th => {
      th.addEventListener("click", () => {
        const col = th.dataset.logSort;
        if (!col) return;
        if (viewState.sessionLogSort.col === col) {
          viewState.sessionLogSort.dir = viewState.sessionLogSort.dir === "asc" ? "desc" : "asc";
        } else {
          viewState.sessionLogSort.col = col;
          viewState.sessionLogSort.dir = (col === "num" || col === "at") ? "desc" : "asc";
        }
        s.sessionLogPage = 1;
        onRender?.(container);
      });
    });

    container.querySelectorAll("[data-fl-scope]").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const nextScope = btn.dataset.flScope === "all" ? "all" : "last100";
        if (viewState.firstLayerScope !== nextScope) {
          viewState.firstLayerScope = nextScope;
          onRender?.(container);
        }
      });
    });

    container.querySelectorAll("th[data-breakdown-sort]").forEach(th => {
      th.addEventListener("click", () => {
        const trackId = th.dataset.breakdownTrack || "oll";
        const col = th.dataset.breakdownSort;
        if (!col) return;
        const defaultCol = ctx.hasLast100Breakdown ? "last100MedianMs" : "medianMs";
        const cur = viewState.ollPllBreakdownSort[trackId] || { col: null, dir: "desc" };
        const effectiveCurCol = cur.col || defaultCol;
        if (effectiveCurCol === col) {
          cur.col = col;
          cur.dir = cur.dir === "asc" ? "desc" : "asc";
        } else {
          cur.col = col;
          cur.dir = (col === "shortName" || col === "group" || col === "bestMs" || col === "delta100Ms") ? "asc" : "desc";
        }
        viewState.ollPllBreakdownSort[trackId] = cur;
        onRender?.(container);
      });
    });

    container.querySelectorAll(".cfop-case-tag-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const caseId = btn.dataset.caseTagId;
        if (!caseId) return;
        appStore.cycleCaseTag(caseId);
        onRender?.(container);
      });
    });

    container.querySelectorAll(".cfop-drill-case-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const puzzleId = btn.dataset.drillPuzzle || s.currentPuzzle;
        const trackId = btn.dataset.drillTrack || s.currentTrackId;
        const caseId = btn.dataset.drillCaseId;
        if (!caseId || typeof onStartAlgDrill !== "function") return;
        const targetPuzzle = s.currentPuzzle === "333oh" && puzzleId === "333" ? "333oh" : puzzleId;
        onStartAlgDrill({ puzzleId: targetPuzzle, trackId, caseIds: [caseId] });
      });
    });

    container.querySelectorAll(".cfop-case-solves-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        openCaseSolvesFromEl(btn, ctx);
      });
    });

    container.querySelectorAll(".cfop-case-row-clickable").forEach(row => {
      row.addEventListener("click", (e) => {
        if (e.target?.closest?.(".cfop-drill-case-btn, .cfop-case-tag-btn, .cfop-case-solves-btn")) return;
        openCaseSolvesFromEl(row, ctx);
      });
    });

    container.querySelectorAll(".cfop-drill-weakest-btn").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const puzzleId = btn.dataset.drillWeakestPuzzle || s.currentPuzzle;
        const trackId = btn.dataset.drillWeakestTrack || s.currentTrackId;
        const rawIds = String(btn.dataset.drillWeakestIds || "").split(",").map(x => x.trim()).filter(Boolean);
        if (rawIds.length === 0 || typeof onStartAlgDrill !== "function") return;
        const targetPuzzle = s.currentPuzzle === "333oh" && puzzleId === "333" ? "333oh" : puzzleId;
        onStartAlgDrill({ puzzleId: targetPuzzle, trackId, caseIds: rawIds });
      });
    });

    container.querySelectorAll(".stats-subfilter-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        viewState.sessionLogFilter = btn.dataset.logFilter || "all";
        s.sessionLogPage = 1;
        onRender?.(container);
      });
    });

    container.querySelector("#toggleHistoryCapBtn")?.addEventListener("click", () => {
      viewState.showAllHistory = !viewState.showAllHistory;
      s.sessionLogPage = 1;
      onRender?.(container);
    });

    container.querySelector("#toggleReanalyzeSelectBtn")?.addEventListener("click", () => {
      viewState.reanalyzeSelectMode = !viewState.reanalyzeSelectMode;
      if (!viewState.reanalyzeSelectMode) viewState.selectedReanalyzeIndices.clear();
      onRender?.(container);
    });

    container.querySelector("#reanalyzeCancelBtn")?.addEventListener("click", () => {
      viewState.reanalyzeSelectMode = false;
      viewState.selectedReanalyzeIndices.clear();
      onRender?.(container);
    });

    container.querySelector("#reanalyzeSelectAllBtn")?.addEventListener("click", () => {
      for (const entry of analyzableEntries) {
        viewState.selectedReanalyzeIndices.add(entry.origIdx);
      }
      onRender?.(container);
    });

    container.querySelector("#reanalyzeClearBtn")?.addEventListener("click", () => {
      viewState.selectedReanalyzeIndices.clear();
      onRender?.(container);
    });

    container.querySelector("#reanalyzeSelectPageCb")?.addEventListener("change", (e) => {
      const wantSelect = typeof e?.target?.checked === "boolean" ? e.target.checked : !isPageAllSelected;
      for (const idx of pageAnalyzableOrigIndices) {
        if (wantSelect) viewState.selectedReanalyzeIndices.add(idx);
        else viewState.selectedReanalyzeIndices.delete(idx);
      }
      onRender?.(container);
    });

    container.querySelectorAll(".reanalyze-row-cb").forEach(cb => {
      cb.addEventListener("click", (e) => e.stopPropagation());
      cb.addEventListener("change", (e) => {
        e.stopPropagation();
        const origIdx = Number(cb.dataset.origIdx);
        if (!analyzableOrigIdxSet.has(origIdx)) return;
        const checked = typeof cb.checked === "boolean" ? cb.checked : !viewState.selectedReanalyzeIndices.has(origIdx);
        if (checked) viewState.selectedReanalyzeIndices.add(origIdx);
        else viewState.selectedReanalyzeIndices.delete(origIdx);
        onRender?.(container);
      });
    });

    container.querySelector("#reanalyzeRunSelectedBtn")?.addEventListener("click", () => runSelectedReanalyze(ctx, container));
    container.querySelector("#splitSessionByTargetBtn")?.addEventListener("click", () => runSplitSession(ctx, container));

    const pageSizeSelect = container.querySelector("#sessionLogPageSizeSelect");
    pageSizeSelect?.addEventListener("change", () => {
      const sz = Number(pageSizeSelect.value);
      if (LOG_PAGE_SIZE_OPTIONS.includes(sz)) {
        s.sessionLogPageSize = sz;
        s.sessionLogPage = 1;
        appStore.saveSettings();
        getSolvePanel()?.renderSolvePanel?.();
        onRender?.(container);
      }
    });

    container.querySelector("#logPageFirstBtn")?.addEventListener("click", () => { if (s.sessionLogPage > 1) { s.sessionLogPage = 1; onRender?.(container); } });
    container.querySelector("#logPagePrevBtn")?.addEventListener("click", () => { if (s.sessionLogPage > 1) { s.sessionLogPage--; onRender?.(container); } });
    container.querySelector("#logPageNextBtn")?.addEventListener("click", () => { if (s.sessionLogPage < totalPages) { s.sessionLogPage++; onRender?.(container); } });
    container.querySelector("#logPageLastBtn")?.addEventListener("click", () => { if (s.sessionLogPage < totalPages) { s.sessionLogPage = totalPages; onRender?.(container); } });

    container.querySelectorAll(".layer-log-row").forEach(row => {
      row.addEventListener("click", (e) => {
        if (e.target.closest(".btn-del-solve, .btn-reattempt-solve, .btn-replay-solve, .solve-date-clock-wrap, .reanalyze-row-cb")) return;
        const origIdx = Number(row.dataset.index);
        if (showCbCol) {
          if (analyzableOrigIdxSet.has(origIdx)) {
            if (viewState.selectedReanalyzeIndices.has(origIdx)) viewState.selectedReanalyzeIndices.delete(origIdx);
            else viewState.selectedReanalyzeIndices.add(origIdx);
            onRender?.(container);
          }
          return;
        }
        const solve = allSessSolves[origIdx];
        if (solve) getSolveDetailModal()?.open?.(solve, row.dataset.num);
      });
    });

    container.querySelectorAll(".solve-date-clock-wrap").forEach(wrap => {
      const btn = wrap.querySelector(".btn-solve-date-clock");
      btn?.addEventListener("click", (e) => {
        e.stopPropagation();
        const wasOpen = wrap.classList.contains("is-open");
        container.querySelectorAll(".solve-date-clock-wrap.is-open").forEach(other => {
          if (other !== wrap) other.classList.remove("is-open");
        });
        wrap.classList.toggle("is-open", !wasOpen);
      });
      wrap.addEventListener("mouseleave", () => {
        wrap.classList.remove("is-open");
        if (btn && typeof document !== "undefined" && document.activeElement === btn) btn.blur();
      });
    });

    container.querySelectorAll(".btn-replay-solve").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const solve = allSessSolves[Number(btn.dataset.index)];
        if (solve) solveReplayViewer.open(solve, `Solve #${btn.dataset.num} (${sess.name})`);
      });
    });

    container.querySelectorAll(".btn-reattempt-solve").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const solve = allSessSolves[Number(btn.dataset.index)];
        if (solve?.scramble) getSolvePanel()?.reattemptScramble?.(solve.scramble, `solve #${btn.dataset.num}`);
      });
    });

    container.querySelectorAll(".btn-del-solve").forEach(btn => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        return deleteSolveAtIndex(ctx, Number(btn.dataset.index), btn.dataset.num, container);
      });
    });
  }

  return { bindContainerEvents };
}
