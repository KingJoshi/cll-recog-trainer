// Per-Case Solve Timing & Pause Statistics Table

import { getTrack } from '../../data/algRegistry.js';
import { cllCases } from '../../data/cllData.js';
import { ollCases } from '../../data/ollData.js';
import { pllCases } from '../../data/pllData.js';
import {
  initCfopAnalyzer,
  ensureSolveCfop,
  computeMedian,
  computeTrimmedMean,
  isCfopAnalyzerReady
} from '../../cfopAnalyzer.js';
import {
  initTwoByTwoAnalyzer,
  ensureSolveTwoByTwo,
  isTwoByTwoAnalyzerReady
} from '../../twoByTwoAnalyzer.js';
import {
  getCachedCaseSvg,
  prewarmOllPllSvgs,
  isOllPllSvgsPrewarmed,
  prewarmCllSvgs,
  isCllSvgsPrewarmed
} from '../../caseVisualizer.js';
import { getSolveTime, computeMedianDelta, computeMedianFloat, minOf, maxOf } from '../../services/solveStats.js';
import { escapeHtml, formatSolveTime, formatCfopSplitMs } from '../../services/htmlUtils.js';

export function createCaseSolveStatsView({ appStore, onStartAlgDrill = null, onOpenCaseSolves = null } = {}) {
  const sortState = { col: null, dir: "desc" };

  function render(container) {
    if (!container) return;

    const { currentPuzzle, currentTrackId } = appStore.state;
    const is222 = currentPuzzle === "222";

    if (is222) {
      if (!isTwoByTwoAnalyzerReady()) {
        initTwoByTwoAnalyzer().then(() => {
          if (appStore.state.statsType === "cll") render(container);
        });
      }
      if (!isCllSvgsPrewarmed()) {
        prewarmCllSvgs(cllCases).then(() => {
          if (appStore.state.statsType === "cll") render(container);
        });
      }
    } else {
      if (!isCfopAnalyzerReady()) {
        initCfopAnalyzer().then(() => {
          if (appStore.state.statsType === "cll") render(container);
        });
      }
      if (!isOllPllSvgsPrewarmed()) {
        prewarmOllPllSvgs(ollCases, pllCases).then(() => {
          if (appStore.state.statsType === "cll") render(container);
        });
      }
    }

    const track = getTrack(currentPuzzle, currentTrackId);
    const trackCases = track?.cases || [];
    const trackCaseIds = trackCases.map(c => c.id);
    const caseOrderMap = new Map(trackCaseIds.map((id, i) => [id, i]));
    const caseMap = track?.caseById || new Map(trackCases.map(c => [c.id, c]));

    const currentSess = appStore.getActiveSession();
    const currentSolves = currentSess.solves || [];
    const hasLast100 = currentSolves.length > 100;
    const recentStartIdx = Math.max(0, currentSolves.length - 100);
    const cfopOpts = {
      turnMetric: appStore.state.turnMetric,
      doubleTurnDelayMs: appStore.state.doubleTurnDelayMs
    };
    const twoByTwoOpts = {
      twoByTwoMethod: appStore.state.twoByTwoMethod || "cll",
      layerTargetFaces: appStore.state.layerTargetFaces,
      ...cfopOpts
    };

    const caseSolves = new Map();
    const recentCaseSolves = new Map();
    const addCaseRecord = (targetMap, caseId, msVal, pauseCount = 0, pauseMs = 0) => {
      if (!caseId || !Number.isFinite(msVal) || msVal <= 0) return;
      if (!targetMap.has(caseId)) {
        targetMap.set(caseId, { times: [], pauseCounts: [], pauseMsList: [] });
      }
      const rec = targetMap.get(caseId);
      rec.times.push(msVal);
      rec.pauseCounts.push(pauseCount);
      rec.pauseMsList.push(pauseMs);
    };

    for (let idx = 0; idx < currentSolves.length; idx++) {
      const s = currentSolves[idx];
      if (s.penalty === "DNF" || s.penalty === -1) continue;
      const cfop = is222 ? null : ensureSolveCfop(s, cfopOpts);
      const two = is222 ? ensureSolveTwoByTwo(s, twoByTwoOpts) : null;
      const isTrackMatch = s.track ? s.track === currentTrackId : true;
      const isRecent = hasLast100 && idx >= recentStartIdx;

      const recordBoth = (caseId, msVal, pauseCount = 0, pauseMs = 0) => {
        addCaseRecord(caseSolves, caseId, msVal, pauseCount, pauseMs);
        if (isRecent) addCaseRecord(recentCaseSolves, caseId, msVal, pauseCount, pauseMs);
      };

      if (s.id && caseMap.has(s.id) && isTrackMatch) {
        const pauses = is222 ? two?.pauses : cfop?.pauses;
        recordBoth(s.id, getSolveTime(s), pauses?.totalCount || 0, pauses?.totalMs || 0);
      } else if (is222 && currentTrackId === "cll" && two?.cllCase?.id && caseMap.has(two.cllCase.id)) {
        recordBoth(two.cllCase.id, two.cllCase.ms, two.cllCase.pauseCount || 0, two.cllCase.pauseMs || 0);
      } else if (is222 && (currentTrackId === "eg1" || currentTrackId === "eg2") && two?.egCase?.id && caseMap.has(two.egCase.id)) {
        recordBoth(two.egCase.id, two.egCase.ms, two.egCase.pauseCount || 0, two.egCase.pauseMs || 0);
      } else if (cfop) {
        if (currentTrackId === "oll" && cfop.ollCase?.id && caseMap.has(cfop.ollCase.id)) {
          recordBoth(cfop.ollCase.id, cfop.ollCase.ms, cfop.ollCase.pauseCount || 0, cfop.ollCase.pauseMs || 0);
        } else if (currentTrackId === "pll" && cfop.pllCase?.id && caseMap.has(cfop.pllCase.id)) {
          recordBoth(cfop.pllCase.id, cfop.pllCase.ms, cfop.pllCase.pauseCount || 0, cfop.pllCase.pauseMs || 0);
        }
      }
    }

    const casesWithTimes = trackCaseIds.filter(id => caseSolves.has(id));
    const isOllTrack = (currentPuzzle === "333" || currentPuzzle === "333oh") && currentTrackId === "oll";
    const isPllTrack = (currentPuzzle === "333" || currentPuzzle === "333oh") && currentTrackId === "pll";
    const isCllTrack = is222 && currentTrackId === "cll";
    const showCubeSvgCol = isOllTrack || isPllTrack || isCllTrack;
    const showGroupCol = !isPllTrack;

    let resolvedSortCol = sortState.col || (hasLast100 ? "last100Median" : "median");
    if (!hasLast100 && (resolvedSortCol === "last100Median" || resolvedSortCol === "delta100Ms")) {
      resolvedSortCol = "median";
    }

    const sortCols = [
      { key: "case", label: "Case" },
      ...(showCubeSvgCol ? [{ key: "cube", label: "Cube", unsortable: true }] : []),
      ...(showGroupCol ? [{ key: "name", label: isOllTrack ? "Group" : "Name / Group" }] : []),
      { key: "attempts", label: "Attempts" },
      { key: "best", label: "Best", title: "Best time" },
      ...(hasLast100 ? [
        { key: "last100Median", label: "Last 100 Med", title: "Median time in the last 100 solves (default sort)" },
        { key: "delta100Ms", label: "vs Session", title: "Last 100 median vs overall session median (click to sort by change)" },
        { key: "median", label: "Session Med", title: "Overall session median time" }
      ] : [
        { key: "median", label: "Median", title: "Median time (1st priority)" }
      ]),
      { key: "trimMean", label: "TrimMean 10%", title: "Trimmed mean (excludes top & bottom 10%)" },
      { key: "worst", label: "Worst", title: "Worst time" },
      { key: "medianPauseCount", label: "Pauses (Med)", title: "Median pauses per solve" },
      { key: "medianPauseMs", label: "Pause Time (Med)", title: "Median pause duration per solve" }
    ];

    let html = '<table class="solve-stats-table"><thead><tr>';
    sortCols.forEach(col => {
      if (col.unsortable) {
        html += `<th scope="col">${col.label}</th>`;
        return;
      }
      const isSorted = resolvedSortCol === col.key;
      const arrow = isSorted ? (sortState.dir === "asc" ? " ▲" : " ▼") : "";
      html += `<th scope="col" class="sortable" data-sort="${col.key}" title="${col.title || ("Sort by " + col.label)}">${col.label}<span class="sort-icon">${arrow}</span></th>`;
    });
    html += "</tr></thead><tbody>";

    if (casesWithTimes.length === 0) {
      html += `<tr><td colspan="${sortCols.length}" class="empty-stats" style="padding: 24px 12px; text-align: center;">
        <p style="margin-bottom: 4px; font-weight: 600;">No ${escapeHtml(track?.shortName || "")} case solves recorded in session "${escapeHtml(currentSess.name)}".</p>
        <p style="font-size: 0.85rem; color: var(--muted); margin: 0;">Complete ${is222 ? "2x2" : "3x3 CFOP"} solves with your Smart Cube or time solves with Target set to <strong>${escapeHtml(track?.shortName || "")}</strong> to build per-case statistics.</p>
      </td></tr></tbody></table>`;
      container.innerHTML = html;
      attachSortListeners(container);
      return;
    }

    const caseStatsList = casesWithTimes.map(id => {
      const rec = caseSolves.get(id);
      const times = rec.times;
      const attempts = times.length;
      const best = minOf(times);
      const worst = maxOf(times);
      const median = computeMedian(times);
      const trimMean = computeTrimmedMean(times, 0.10);
      const recentRec = hasLast100 ? recentCaseSolves.get(id) : null;
      const last100Median = recentRec && recentRec.times.length > 0 ? computeMedian(recentRec.times) : null;
      const last100Attempts = recentRec ? recentRec.times.length : 0;
      const delta100 = last100Median != null ? computeMedianDelta(last100Median, median) : null;
      const delta100Ms = delta100 ? delta100.deltaMs : null;
      const medianPauseCount = computeMedianFloat(rec.pauseCounts, 1) ?? 0;
      const medianPauseMs = computeMedian(rec.pauseMsList) ?? 0;
      const caseObj = caseMap.get(id);
      const name = isOllTrack
        ? (caseObj?.group || id)
        : (caseObj ? (caseObj.name || caseObj.group || id) : id);
      return { id, name, attempts, best, worst, median, last100Median, last100Attempts, delta100, delta100Ms, trimMean, medianPauseCount, medianPauseMs };
    });

    caseStatsList.sort((a, b) => {
      let valA = a[resolvedSortCol];
      let valB = b[resolvedSortCol];
      if (resolvedSortCol === "case") {
        valA = caseOrderMap.get(a.id) ?? 0;
        valB = caseOrderMap.get(b.id) ?? 0;
      } else if (resolvedSortCol === "delta100Ms" || resolvedSortCol === "last100Median") {
        const aOk = typeof valA === "number" && Number.isFinite(valA);
        const bOk = typeof valB === "number" && Number.isFinite(valB);
        if (!aOk && !bOk) return (b.median || 0) - (a.median || 0);
        if (!aOk) return 1;
        if (!bOk) return -1;
      }
      if (valA < valB) return sortState.dir === "asc" ? -1 : 1;
      if (valA > valB) return sortState.dir === "asc" ? 1 : -1;
      return 0;
    });

    const weakestCaseIds = [...caseStatsList]
      .sort((a, b) => hasLast100
        ? ((b.last100Median ?? b.median ?? 0) - (a.last100Median ?? a.median ?? 0))
        : ((b.median || 0) - (a.median || 0)))
      .slice(0, 5)
      .map(x => x.id);

    caseStatsList.forEach(stat => {
      const svgDiagram = showCubeSvgCol
        ? getCachedCaseSvg(isCllTrack ? "222" : "333", isCllTrack ? "cll" : (isOllTrack ? "oll" : "pll"), stat.id)
        : "";
      const caseBtnHtml = typeof onStartAlgDrill === "function"
        ? `<button type="button" class="stats-case-drill-btn" data-stats-drill-case="${escapeHtml(stat.id)}" title="Click to drill ${escapeHtml(stat.id)}"><strong>${escapeHtml(stat.id)}</strong></button>`
        : `<strong>${escapeHtml(stat.id)}</strong>`;
      const attemptsHtml = typeof onOpenCaseSolves === "function"
        ? `<button type="button" class="cfop-case-solves-btn" data-stats-case-solves="${escapeHtml(stat.id)}" data-case-solves-name="${escapeHtml(stat.name)}" title="Inspect all ${stat.attempts} solve${stat.attempts === 1 ? "" : "s"} for ${escapeHtml(stat.id)}">${stat.attempts} <span aria-hidden="true">&#x2197;</span></button>`
        : `${stat.attempts}`;
      const renderLast100Cols = (lastMed, sessMed, lastAttempts, d) => {
        if (!hasLast100) return `<td><strong>${formatSolveTime(sessMed)}</strong></td>`;
        const l100Td = lastMed != null
          ? `<td title="${escapeHtml(`Median in last 100 solves (${lastAttempts} solve${lastAttempts === 1 ? "" : "s"})`)}"><strong>${formatSolveTime(lastMed)}</strong> <small class="cfop-sub-meta">(${lastAttempts})</small></td>`
          : `<td><span class="cfop-muted-dash" title="Not seen in the last 100 solves">-</span></td>`;
        let vsSessTd;
        if (d) {
          const tone = d.direction === "same" ? "neutral" : (d.direction === "faster" ? "better" : "worse");
          const pctText = d.formattedPct && d.direction !== "same" ? ` (${d.formattedPct})` : "";
          const tip = `Last 100 median (${formatSolveTime(lastMed)}, ${lastAttempts} solve${lastAttempts === 1 ? "" : "s"}) vs Session median (${formatSolveTime(sessMed)}): ${d.formattedDelta}${pctText}`;
          vsSessTd = `<td class="cfop-delta-cell cfop-delta-${tone}" title="${escapeHtml(tip)}"><span class="cfop-delta-badge cfop-delta-${tone}">${escapeHtml(d.formattedDelta)}${escapeHtml(pctText)}</span></td>`;
        } else {
          vsSessTd = `<td><span class="cfop-muted-dash" title="Not seen in the last 100 solves">-</span></td>`;
        }
        return `${l100Td}${vsSessTd}<td>${formatSolveTime(sessMed)}</td>`;
      };

      html += `<tr class="${typeof onOpenCaseSolves === "function" ? "cfop-case-row-clickable" : ""}" data-stats-case-solves="${escapeHtml(stat.id)}" data-case-solves-name="${escapeHtml(stat.name)}">
        <th scope="row">${caseBtnHtml}</th>
        ${showCubeSvgCol ? `<td class="case-svg-cell"><div class="case-table-svg">${svgDiagram}</div></td>` : ""}
        ${showGroupCol ? `<td class="case-stat-name-cell">${escapeHtml(stat.name)}</td>` : ""}
        <td>${attemptsHtml}</td>
        <td>${formatSolveTime(stat.best)}</td>
        ${renderLast100Cols(stat.last100Median, stat.median, stat.last100Attempts, stat.delta100)}
        <td><strong>${formatSolveTime(stat.trimMean)}</strong></td>
        <td>${formatSolveTime(stat.worst)}</td>
        <td>${stat.medianPauseCount}</td>
        <td>${formatCfopSplitMs(stat.medianPauseMs)}</td>
      </tr>`;
    });

    html += "</tbody>";

    if (caseStatsList.length > 1) {
      const allTimes = [];
      const allRecentTimes = [];
      const allPauseCounts = [];
      const allPauseMs = [];
      casesWithTimes.forEach(id => {
        const rec = caseSolves.get(id);
        if (rec) {
          for (const t of rec.times) allTimes.push(t);
          for (const pc of rec.pauseCounts) allPauseCounts.push(pc);
          for (const pm of rec.pauseMsList) allPauseMs.push(pm);
        }
        const recentRec = hasLast100 ? recentCaseSolves.get(id) : null;
        if (recentRec) {
          for (const t of recentRec.times) allRecentTimes.push(t);
        }
      });
      const totalAttempts = allTimes.length;
      const totalMedian = computeMedian(allTimes);
      const totalLast100Med = hasLast100 && allRecentTimes.length > 0 ? computeMedian(allRecentTimes) : null;
      const totalDelta100 = totalLast100Med != null ? computeMedianDelta(totalLast100Med, totalMedian) : null;
      let totalColsHtml;
      if (!hasLast100) {
        totalColsHtml = `<td><strong>${formatSolveTime(totalMedian)}</strong></td>`;
      } else {
        const l100Td = totalLast100Med != null
          ? `<td><strong>${formatSolveTime(totalLast100Med)}</strong> <small class="cfop-sub-meta">(${allRecentTimes.length})</small></td>`
          : `<td>-</td>`;
        let vsSessTd = `<td>-</td>`;
        if (totalDelta100) {
          const tone = totalDelta100.direction === "same" ? "neutral" : (totalDelta100.direction === "faster" ? "better" : "worse");
          const pctText = totalDelta100.formattedPct && totalDelta100.direction !== "same" ? ` (${totalDelta100.formattedPct})` : "";
          vsSessTd = `<td class="cfop-delta-cell cfop-delta-${tone}"><span class="cfop-delta-badge cfop-delta-${tone}">${escapeHtml(totalDelta100.formattedDelta)}${escapeHtml(pctText)}</span></td>`;
        }
        totalColsHtml = `${l100Td}${vsSessTd}<td>${formatSolveTime(totalMedian)}</td>`;
      }
      html += `<tfoot><tr>
        <th scope="row">Total</th>
        ${showCubeSvgCol ? "<td></td>" : ""}
        ${showGroupCol ? `<td class="case-stat-name-cell">${caseStatsList.length} cases</td>` : ""}
        <td>${totalAttempts}</td>
        <td>${formatSolveTime(minOf(allTimes))}</td>
        ${totalColsHtml}
        <td><strong>${formatSolveTime(computeTrimmedMean(allTimes, 0.10))}</strong></td>
        <td>${formatSolveTime(maxOf(allTimes))}</td>
        <td>${computeMedianFloat(allPauseCounts, 1) ?? 0}</td>
        <td>${formatCfopSplitMs(computeMedian(allPauseMs) ?? 0)}</td>
      </tr></tfoot>`;
    }

    html += "</table>";
    if (typeof onStartAlgDrill === "function" && weakestCaseIds.length > 0) {
      html = `
        <div class="stats-weakest-bar">
          <span class="stats-weakest-hint">Click any case row ID to drill it, or drill your slowest cases together:</span>
          <button type="button" class="cfop-drill-weakest-btn" data-stats-drill-weakest="${escapeHtml(weakestCaseIds.join(","))}">⚡ Drill Weakest (${weakestCaseIds.length})</button>
        </div>
      ` + html;
    }
    container.innerHTML = html;
    attachSortListeners(container, hasLast100 ? "last100Median" : "median");
    if (typeof onOpenCaseSolves === "function") {
      const openStatsCaseSolves = (el) => {
        const id = el?.dataset?.statsCaseSolves;
        if (!id) return;
        onOpenCaseSolves({
          puzzleId: currentPuzzle,
          trackId: currentTrackId,
          caseId: id,
          caseLabel: id,
          caseName: el.dataset.caseSolvesName || id,
          svgCaseId: id,
          solves: currentSolves
        });
      };
      container.querySelectorAll("button[data-stats-case-solves]").forEach(btn => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          openStatsCaseSolves(btn);
        });
      });
      container.querySelectorAll("tr[data-stats-case-solves]").forEach(row => {
        row.addEventListener("click", (e) => {
          if (e.target?.closest?.("[data-stats-drill-case], button[data-stats-case-solves]")) return;
          openStatsCaseSolves(row);
        });
      });
    }
    if (typeof onStartAlgDrill === "function") {
      container.querySelectorAll("[data-stats-drill-case]").forEach(btn => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          const id = btn.dataset.statsDrillCase;
          if (id) onStartAlgDrill({ puzzleId: currentPuzzle, trackId: currentTrackId, caseIds: [id] });
        });
      });
      container.querySelector("[data-stats-drill-weakest]")?.addEventListener("click", (e) => {
        const ids = String(e.currentTarget.dataset.statsDrillWeakest || "").split(",").filter(Boolean);
        if (ids.length > 0) onStartAlgDrill({ puzzleId: currentPuzzle, trackId: currentTrackId, caseIds: ids });
      });
    }
  }

  function attachSortListeners(container, activeDefaultCol = "median") {
    container.querySelectorAll("th.sortable").forEach(th => {
      th.addEventListener("click", () => {
        const col = th.dataset.sort;
        if (!col) return;
        const effectiveCurCol = sortState.col || activeDefaultCol;
        if (effectiveCurCol === col) {
          sortState.col = col;
          sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
        } else {
          sortState.col = col;
          sortState.dir = ["case", "name", "best", "delta100Ms", "trimMean", "worst"].includes(col) ? "asc" : "desc";
        }
        render(container);
      });
    });
  }

  return { render };
}
