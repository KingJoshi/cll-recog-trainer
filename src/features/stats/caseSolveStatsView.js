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
import { getSolveTime, computeMedianDelta } from '../../services/solveStats.js';
import { escapeHtml, formatSolveTime, formatCfopSplitMs } from '../../services/htmlUtils.js';

export function createCaseSolveStatsView({ appStore, onStartAlgDrill = null, onOpenCaseSolves = null } = {}) {
  const sortState = { col: "median", dir: "desc" };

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
    const caseMap = track?.caseById || new Map();

    const currentSess = appStore.getActiveSession();
    const currentSolves = currentSess.solves || [];
    const hasLast100 = currentSolves.length > 100;
    const recentStartIdx = Math.max(0, currentSolves.length - 100);
    const twoByTwoOpts = {
      twoByTwoMethod: appStore.state.twoByTwoMethod || "cll",
      layerTargetFaces: appStore.state.layerTargetFaces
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
      const cfop = is222 ? null : ensureSolveCfop(s);
      const two = is222 ? ensureSolveTwoByTwo(s, twoByTwoOpts) : null;
      const isTrackMatch = s.track ? s.track === currentTrackId : true;
      const isRecent = hasLast100 && idx >= recentStartIdx;

      const recordBoth = (caseId, msVal, pauseCount = 0, pauseMs = 0) => {
        addCaseRecord(caseSolves, caseId, msVal, pauseCount, pauseMs);
        if (isRecent) addCaseRecord(recentCaseSolves, caseId, msVal, pauseCount, pauseMs);
      };

      if (s.id && trackCaseIds.includes(s.id) && isTrackMatch) {
        const pauses = is222 ? two?.pauses : cfop?.pauses;
        recordBoth(s.id, getSolveTime(s), pauses?.totalCount || 0, pauses?.totalMs || 0);
      } else if (is222 && currentTrackId === "cll" && two?.cllCase?.id && trackCaseIds.includes(two.cllCase.id)) {
        recordBoth(two.cllCase.id, two.cllCase.ms, two.cllCase.pauseCount || 0, two.cllCase.pauseMs || 0);
      } else if (cfop) {
        if (currentTrackId === "oll" && cfop.ollCase?.id && trackCaseIds.includes(cfop.ollCase.id)) {
          recordBoth(cfop.ollCase.id, cfop.ollCase.ms, cfop.ollCase.pauseCount || 0, cfop.ollCase.pauseMs || 0);
        } else if (currentTrackId === "pll" && cfop.pllCase?.id && trackCaseIds.includes(cfop.pllCase.id)) {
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

    const sortCols = [
      { key: "case", label: "Case" },
      ...(showCubeSvgCol ? [{ key: "cube", label: "Cube", unsortable: true }] : []),
      ...(showGroupCol ? [{ key: "name", label: isOllTrack ? "Group" : "Name / Group" }] : []),
      { key: "attempts", label: "Attempts" },
      { key: "best", label: "Best", title: "Best time" },
      { key: "median", label: "Median", title: "Median time (1st priority)" },
      ...(hasLast100 ? [{ key: "delta100Ms", label: "Last 100", title: "Median in the last 100 solves vs overall session median (click to sort by change)" }] : []),
      { key: "trimMean", label: "TrimMean 10%", title: "Trimmed mean (excludes top & bottom 10%)" },
      { key: "mean", label: "Mean", title: "Arithmetic mean time" },
      { key: "worst", label: "Worst", title: "Worst time" },
      { key: "avgPauseCount", label: "Avg Pauses", title: "Average pauses per solve" },
      { key: "avgPauseMs", label: "Avg Pause Time", title: "Average pause duration per solve" }
    ];

    let html = '<table class="solve-stats-table"><thead><tr>';
    sortCols.forEach(col => {
      if (col.unsortable) {
        html += `<th scope="col">${col.label}</th>`;
        return;
      }
      const isSorted = sortState.col === col.key;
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
      const best = Math.min(...times);
      const worst = Math.max(...times);
      const mean = Math.round(times.reduce((sum, t) => sum + t, 0) / attempts);
      const median = computeMedian(times);
      const trimMean = computeTrimmedMean(times, 0.10);
      const recentRec = hasLast100 ? recentCaseSolves.get(id) : null;
      const last100Median = recentRec && recentRec.times.length > 0 ? computeMedian(recentRec.times) : null;
      const last100Attempts = recentRec ? recentRec.times.length : 0;
      const delta100 = last100Median != null ? computeMedianDelta(last100Median, median) : null;
      const delta100Ms = delta100 ? delta100.deltaMs : null;
      const avgPauseCount = rec.pauseCounts.length
        ? Number((rec.pauseCounts.reduce((a, b) => a + b, 0) / rec.pauseCounts.length).toFixed(1))
        : 0;
      const avgPauseMs = rec.pauseMsList.length
        ? Math.round(rec.pauseMsList.reduce((a, b) => a + b, 0) / rec.pauseMsList.length)
        : 0;
      const caseObj = caseMap.get(id);
      const name = isOllTrack
        ? (caseObj?.group || id)
        : (caseObj ? (caseObj.name || caseObj.group || id) : id);
      return { id, name, attempts, best, worst, mean, median, last100Median, last100Attempts, delta100, delta100Ms, trimMean, avgPauseCount, avgPauseMs };
    });

    caseStatsList.sort((a, b) => {
      let valA = a[sortState.col];
      let valB = b[sortState.col];
      if (sortState.col === "case") {
        valA = trackCaseIds.indexOf(a.id);
        valB = trackCaseIds.indexOf(b.id);
      } else if (sortState.col === "delta100Ms") {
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
      .sort((a, b) => (b.median || 0) - (a.median || 0))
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
      const renderLast100Td = (lastMed, sessMed, lastAttempts) => {
        if (!hasLast100) return "";
        const d = lastMed != null ? computeMedianDelta(lastMed, sessMed) : null;
        if (!d) return `<td><span class="cfop-muted-dash" title="Not seen in the last 100 solves">-</span></td>`;
        const tone = d.direction === "same" ? "neutral" : (d.direction === "faster" ? "better" : "worse");
        const pctText = d.formattedPct && d.direction !== "same" ? ` (${d.formattedPct})` : "";
        const tip = `Last 100 median (${formatSolveTime(lastMed)}, ${lastAttempts} solve${lastAttempts === 1 ? "" : "s"}) vs Session median (${formatSolveTime(sessMed)}): ${d.formattedDelta}${pctText}`;
        return `
          <td class="cfop-delta-cell cfop-delta-${tone}" title="${escapeHtml(tip)}">
            <div class="cfop-cell-stack">
              <span class="cfop-split-val">${formatSolveTime(lastMed)} <small class="cfop-sub-meta">(${lastAttempts})</small></span>
              <span class="cfop-delta-badge cfop-delta-${tone}">${escapeHtml(d.formattedDelta)}${escapeHtml(pctText)}</span>
            </div>
          </td>
        `;
      };

      html += `<tr class="${typeof onOpenCaseSolves === "function" ? "cfop-case-row-clickable" : ""}" data-stats-case-solves="${escapeHtml(stat.id)}" data-case-solves-name="${escapeHtml(stat.name)}">
        <th scope="row">${caseBtnHtml}</th>
        ${showCubeSvgCol ? `<td class="case-svg-cell"><div class="case-table-svg">${svgDiagram}</div></td>` : ""}
        ${showGroupCol ? `<td class="case-stat-name-cell">${escapeHtml(stat.name)}</td>` : ""}
        <td>${attemptsHtml}</td>
        <td>${formatSolveTime(stat.best)}</td>
        <td><strong>${formatSolveTime(stat.median)}</strong></td>
        ${renderLast100Td(stat.last100Median, stat.median, stat.last100Attempts)}
        <td><strong>${formatSolveTime(stat.trimMean)}</strong></td>
        <td>${formatSolveTime(stat.mean)}</td>
        <td>${formatSolveTime(stat.worst)}</td>
        <td>${stat.avgPauseCount}</td>
        <td>${formatCfopSplitMs(stat.avgPauseMs)}</td>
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
          allTimes.push(...rec.times);
          allPauseCounts.push(...rec.pauseCounts);
          allPauseMs.push(...rec.pauseMsList);
        }
        const recentRec = hasLast100 ? recentCaseSolves.get(id) : null;
        if (recentRec) {
          allRecentTimes.push(...recentRec.times);
        }
      });
      const totalAttempts = allTimes.length;
      const totalMedian = computeMedian(allTimes);
      const totalLast100Med = hasLast100 && allRecentTimes.length > 0 ? computeMedian(allRecentTimes) : null;
      const totalDelta100 = totalLast100Med != null ? computeMedianDelta(totalLast100Med, totalMedian) : null;
      let totalLast100Td = "";
      if (hasLast100) {
        if (totalDelta100) {
          const tone = totalDelta100.direction === "same" ? "neutral" : (totalDelta100.direction === "faster" ? "better" : "worse");
          const pctText = totalDelta100.formattedPct && totalDelta100.direction !== "same" ? ` (${totalDelta100.formattedPct})` : "";
          totalLast100Td = `<td class="cfop-delta-cell cfop-delta-${tone}"><div class="cfop-cell-stack"><span class="cfop-split-val">${formatSolveTime(totalLast100Med)} <small class="cfop-sub-meta">(${allRecentTimes.length})</small></span><span class="cfop-delta-badge cfop-delta-${tone}">${escapeHtml(totalDelta100.formattedDelta)}${escapeHtml(pctText)}</span></div></td>`;
        } else {
          totalLast100Td = `<td>-</td>`;
        }
      }
      html += `<tfoot><tr>
        <th scope="row">Total</th>
        ${showCubeSvgCol ? "<td></td>" : ""}
        ${showGroupCol ? `<td class="case-stat-name-cell">${caseStatsList.length} cases</td>` : ""}
        <td>${totalAttempts}</td>
        <td>${formatSolveTime(Math.min(...allTimes))}</td>
        <td><strong>${formatSolveTime(totalMedian)}</strong></td>
        ${totalLast100Td}
        <td><strong>${formatSolveTime(computeTrimmedMean(allTimes, 0.10))}</strong></td>
        <td>${formatSolveTime(Math.round(allTimes.reduce((s, t) => s + t, 0) / totalAttempts))}</td>
        <td>${formatSolveTime(Math.max(...allTimes))}</td>
        <td>${allPauseCounts.length ? Number((allPauseCounts.reduce((a, b) => a + b, 0) / allPauseCounts.length).toFixed(1)) : 0}</td>
        <td>${formatCfopSplitMs(allPauseMs.length ? Math.round(allPauseMs.reduce((a, b) => a + b, 0) / allPauseMs.length) : 0)}</td>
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
    attachSortListeners(container);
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

  function attachSortListeners(container) {
    container.querySelectorAll("th.sortable").forEach(th => {
      th.addEventListener("click", () => {
        const col = th.dataset.sort;
        if (!col) return;
        if (sortState.col === col) {
          sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
        } else {
          sortState.col = col;
          sortState.dir = ["case", "name", "best", "mean", "median", "delta100Ms", "trimMean", "worst"].includes(col) ? "asc" : "desc";
        }
        render(container);
      });
    });
  }

  return { render };
}
