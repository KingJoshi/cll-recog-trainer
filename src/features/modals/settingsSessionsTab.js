// Settings Modal Sessions Manager & Merge Tab Controller

import { smartCube } from '../../smartCube.js';
import { PUZZLES, getSolveTargetsForPuzzle, getSolveTargetLabel } from '../../data/algRegistry.js';
import { isTrackEnabled, isPuzzleEnabled } from '../../state/appStore.js';
import {
  collectDeletableEmptySessions,
  getDropdownSessionsForPuzzle,
  getDefaultTimingForTarget,
  getEffectiveSessionTimingMode,
  getSessionLastSolveAt,
  getTimingModeLabel,
  mergeMultipleSessions,
  normalizeSessionTimingMode,
  planSessionSplitByTarget,
  planRestructureSessionsByTarget,
  sortSessionsByLastSolve
} from '../../state/sessionStore.js';
import { recordTombstone } from '../../services/syncStorage.js';
import { escapeHtml, formatSolveDate } from '../../services/htmlUtils.js';
import { showToast } from '../../ui/toastService.js';

export function renderSessionsManagerListHtml({
  sessions = [],
  activeSessionId = "",
  puzzleFilter = "all",
  targetFilter = "all",
  timingFilter = "all"
} = {}) {
  const all = Array.isArray(sessions) ? sessions : [];
  const filtered = all.filter(s => {
    if (!s) return false;
    if (puzzleFilter && puzzleFilter !== "all" && (s.puzzle || "222") !== puzzleFilter) return false;
    if (targetFilter && targetFilter !== "all" && (s.target || "full") !== targetFilter) return false;
    if (timingFilter && timingFilter !== "all" && getEffectiveSessionTimingMode(s) !== timingFilter) return false;
    return true;
  });

  if (filtered.length === 0) {
    return `<div class="settings-custom-events-empty">No sessions match this filter yet. Click <strong>+ New Session</strong> or adjust the Puzzle/Target/Timing filter.</div>`;
  }

  const ordered = sortSessionsByLastSolve(filtered, activeSessionId);

  return ordered.map(sess => {
    const pid = sess.puzzle || "222";
    const puzzleName = PUZZLES[pid]?.shortName || pid;
    const targetName = getSolveTargetLabel(pid, sess.target || "full");
    const effTiming = getEffectiveSessionTimingMode(sess);
    const timingLabel = effTiming === "mixed"
      ? "Mixed Timing"
      : (effTiming === "cube" ? "🧊 No Timer" : "⏱ Timer");
    const solveCount = Array.isArray(sess.solves) ? sess.solves.length : 0;
    const isActive = sess.id === activeSessionId;
    const isVisible = !sess.hiddenFromDropdown;
    const lastSolveTs = getSessionLastSolveAt(sess);
    const lastSolveStr = lastSolveTs > 0 ? formatSolveDate(lastSolveTs) : "No solves";
    const samePuzzleCount = all.filter(x => x && (x.puzzle || "222") === pid).length;
    const splitPlan = planSessionSplitByTarget(all, sess.id);
    const isMixed = splitPlan.canSplit;
    const isMismatchOnly = Boolean(splitPlan.needsRetargetOnly);
    const mixedBadgeText = isMismatchOnly
      ? (splitPlan.hasTimingSplit ? "Timing Mismatch" : "Target Mismatch")
      : (splitPlan.hasTimingSplit && !splitPlan.hasTargetSplit
          ? "Mixed Timing"
          : (splitPlan.hasTimingSplit ? "Mixed Target & Timing" : "Mixed"));

    return `
      <div class="settings-session-item ${isActive ? "active" : ""} ${!isVisible ? "is-hidden-dropdown" : ""}" data-session-id="${escapeHtml(sess.id)}">
        <label class="settings-session-check" title="Include this session in the Solve session dropdown">
          <input type="checkbox" data-session-visible-id="${escapeHtml(sess.id)}" ${isVisible ? "checked" : ""}>
        </label>
        <div class="settings-session-meta">
          <div class="settings-session-title-row">
            <strong>${escapeHtml(sess.name || "Session")}</strong>
            ${isActive ? '<span class="badge badge-primary">Active</span>' : ""}
            ${!isVisible ? '<span class="badge badge-subtle">Hidden</span>' : ""}
            ${isMixed ? `<span class="badge badge-subtle" title="${isMismatchOnly ? "Solves do not match this session's target or timing metadata" : "Contains solves from multiple targets, puzzles, or timing modes"}">${escapeHtml(mixedBadgeText)}</span>` : ""}
          </div>
          <div class="settings-session-badges">
            <span class="settings-custom-event-badge">${escapeHtml(puzzleName)}</span>
            <span class="settings-custom-event-badge">${escapeHtml(targetName)}</span>
            <span class="settings-custom-event-badge">${escapeHtml(timingLabel)}</span>
            <span class="settings-custom-event-badge">${solveCount} solve${solveCount === 1 ? "" : "s"}</span>
            <span class="settings-session-opts-meta">${sess.showCube !== false ? "3D" : "No 3D"} &middot; ${sess.inspection !== false ? "Insp" : "No Insp"} &middot; ${escapeHtml(lastSolveStr)}</span>
          </div>
        </div>
        <div class="settings-session-actions">
          <button type="button" class="btn btn-xs" data-session-select-id="${escapeHtml(sess.id)}" ${isActive ? "disabled" : ""}>${isActive ? "Active" : "Select"}</button>
          ${isMixed ? `<button type="button" class="btn btn-xs" data-session-split-id="${escapeHtml(sess.id)}" title="${isMismatchOnly ? "Fix session metadata to match its solves" : "Split mixed solves into dedicated sessions per puzzle, target & timing mode"}">${isMismatchOnly ? (splitPlan.hasTimingSplit && !splitPlan.hasTargetSplit ? "Fix Timing" : "Fix Target") : "Split"}</button>` : ""}
          <button type="button" class="btn btn-xs" data-session-edit-id="${escapeHtml(sess.id)}">Edit</button>
          <button type="button" class="btn btn-xs btn-danger" data-session-delete-id="${escapeHtml(sess.id)}" ${samePuzzleCount <= 1 ? 'disabled title="At least one session is required per puzzle"' : ""} aria-label="Delete ${escapeHtml(sess.name || "session")}">&times;</button>
        </div>
      </div>
    `;
  }).join("");
}

export function createSettingsSessionsTab({
  appStore,
  modalManager,
  getNavCtrl = () => null,
  getSessionModal = () => null,
  getSolvePanel = () => null,
  getStatsCtrl = () => null,
  renderToggles
} = {}) {
  const settingsSessionsPuzzleFilter = typeof document !== "undefined" ? document.getElementById("settingsSessionsPuzzleFilter") : null;
  const settingsSessionsTargetFilter = typeof document !== "undefined" ? document.getElementById("settingsSessionsTargetFilter") : null;
  const settingsSessionsTimingFilter = typeof document !== "undefined" ? document.getElementById("settingsSessionsTimingFilter") : null;
  const settingsSessionsCountHint = typeof document !== "undefined" ? document.getElementById("settingsSessionsCountHint") : null;
  const settingsSessionsList = typeof document !== "undefined" ? document.getElementById("settingsSessionsList") : null;
  const settingsNewSessionBtn = typeof document !== "undefined" ? document.getElementById("settingsNewSessionBtn") : null;
  const settingsSessionsMergeBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsMergeBtn") : null;
  const settingsSessionsRestructureBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsRestructureBtn") : null;
  const settingsSessionsShowAllBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsShowAllBtn") : null;
  const settingsSessionsHideEmptyBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsHideEmptyBtn") : null;
  const settingsSessionsDeleteEmptyBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsDeleteEmptyBtn") : null;
  const settingsSessionEditor = typeof document !== "undefined" ? document.getElementById("settingsSessionEditor") : null;
  const settingsSessionEditorTitle = typeof document !== "undefined" ? document.getElementById("settingsSessionEditorTitle") : null;
  const settingsSessionNameInput = typeof document !== "undefined" ? document.getElementById("settingsSessionNameInput") : null;
  const settingsSessionPuzzleSelect = typeof document !== "undefined" ? document.getElementById("settingsSessionPuzzleSelect") : null;
  const settingsSessionTargetSelect = typeof document !== "undefined" ? document.getElementById("settingsSessionTargetSelect") : null;
  const settingsSessionTimingSelect = typeof document !== "undefined" ? document.getElementById("settingsSessionTimingSelect") : null;
  const settingsSessionVisibleCb = typeof document !== "undefined" ? document.getElementById("settingsSessionVisibleCb") : null;
  const settingsSessionShowCubeCb = typeof document !== "undefined" ? document.getElementById("settingsSessionShowCubeCb") : null;
  const settingsSessionInspectionCb = typeof document !== "undefined" ? document.getElementById("settingsSessionInspectionCb") : null;
  const settingsSessionEditorScopeHint = typeof document !== "undefined" ? document.getElementById("settingsSessionEditorScopeHint") : null;
  const settingsSessionSaveBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionSaveBtn") : null;
  const settingsSessionCancelBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionCancelBtn") : null;
  const settingsSessionsMergePanel = typeof document !== "undefined" ? document.getElementById("settingsSessionsMergePanel") : null;
  const settingsMergePuzzleSelect = typeof document !== "undefined" ? document.getElementById("settingsMergePuzzleSelect") : null;
  const settingsMergeTargetSelect = typeof document !== "undefined" ? document.getElementById("settingsMergeTargetSelect") : null;
  const settingsMergeSourcesList = typeof document !== "undefined" ? document.getElementById("settingsMergeSourcesList") : null;
  const settingsMergeSelectAllBtn = typeof document !== "undefined" ? document.getElementById("settingsMergeSelectAllBtn") : null;
  const settingsMergeClearAllBtn = typeof document !== "undefined" ? document.getElementById("settingsMergeClearAllBtn") : null;
  const settingsMergeDeleteSourcesCb = typeof document !== "undefined" ? document.getElementById("settingsMergeDeleteSourcesCb") : null;
  const settingsMergeSummaryHint = typeof document !== "undefined" ? document.getElementById("settingsMergeSummaryHint") : null;
  const settingsMergeConfirmBtn = typeof document !== "undefined" ? document.getElementById("settingsMergeConfirmBtn") : null;
  const settingsMergeCancelBtn = typeof document !== "undefined" ? document.getElementById("settingsMergeCancelBtn") : null;
  const settingsSessionsRestructurePanel = typeof document !== "undefined" ? document.getElementById("settingsSessionsRestructurePanel") : null;
  const settingsRestructureModeSelect = typeof document !== "undefined" ? document.getElementById("settingsRestructureModeSelect") : null;
  const settingsRestructureAllPuzzlesCb = typeof document !== "undefined" ? document.getElementById("settingsRestructureAllPuzzlesCb") : null;
  const settingsRestructurePreviewList = typeof document !== "undefined" ? document.getElementById("settingsRestructurePreviewList") : null;
  const settingsRestructureSummaryHint = typeof document !== "undefined" ? document.getElementById("settingsRestructureSummaryHint") : null;
  const settingsRestructureConfirmBtn = typeof document !== "undefined" ? document.getElementById("settingsRestructureConfirmBtn") : null;
  const settingsRestructureCancelBtn = typeof document !== "undefined" ? document.getElementById("settingsRestructureCancelBtn") : null;

  let editingSessionId = null;
  let sessionFilterValue = "";
  let targetFilterValue = "all";
  let timingFilterValue = "all";
  let editorTimingTouched = false;
  const mergeSelectedSourceIds = new Set();


  function populateSessionEditorTargets(puzzleId, selectedTarget = "full") {
    if (!settingsSessionTargetSelect) return;
    const targets = getSolveTargetsForPuzzle(puzzleId).filter(
      t => isTrackEnabled(appStore?.state, puzzleId, t.id)
    );
    settingsSessionTargetSelect.innerHTML = targets.map(t =>
      `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`
    ).join("");
    settingsSessionTargetSelect.value = targets.some(t => t.id === selectedTarget) ? selectedTarget : "full";
  }

  function populateSessionPuzzleSelect(selectEl, includeAll = false, selectedVal = "222") {
    if (!selectEl) return;
    const s = appStore.state;
    const puzzleIds = Object.keys(PUZZLES).filter(pid => isPuzzleEnabled(s, pid));
    for (const sess of (s.sessions || [])) {
      const pid = sess?.puzzle || "222";
      if (PUZZLES[pid] && !puzzleIds.includes(pid)) puzzleIds.push(pid);
    }
    const opts = [];
    if (includeAll) opts.push(`<option value="all">All Puzzles</option>`);
    for (const pid of puzzleIds) {
      const pName = PUZZLES[pid]?.name || PUZZLES[pid]?.shortName || pid;
      opts.push(`<option value="${escapeHtml(pid)}">${escapeHtml(pName)}</option>`);
    }
    selectEl.innerHTML = opts.join("");
    selectEl.value = (includeAll && selectedVal === "all") || puzzleIds.includes(selectedVal)
      ? selectedVal
      : (includeAll ? "all" : (puzzleIds[0] || "222"));
  }

  function populateSessionTargetFilter(puzzleFilter = "all", selectedTarget = "all") {
    if (!settingsSessionsTargetFilter) return;
    const s = appStore.state;
    const targetsById = new Map();
    const puzzlePool = puzzleFilter && puzzleFilter !== "all"
      ? [puzzleFilter]
      : Object.keys(PUZZLES).filter(pid => isPuzzleEnabled(s, pid));

    for (const pid of puzzlePool) {
      for (const t of getSolveTargetsForPuzzle(pid)) {
        if (!t?.id || !isTrackEnabled(s, pid, t.id)) continue;
        if (!targetsById.has(t.id)) {
          targetsById.set(t.id, t.name || getSolveTargetLabel(pid, t.id));
        }
      }
    }

    for (const sess of (s.sessions || [])) {
      if (!sess) continue;
      const pid = sess.puzzle || "222";
      if (puzzleFilter && puzzleFilter !== "all" && pid !== puzzleFilter) continue;
      const tid = sess.target || "full";
      if (!targetsById.has(tid)) {
        targetsById.set(tid, getSolveTargetLabel(pid, tid));
      }
    }

    const opts = [`<option value="all">All Targets</option>`];
    for (const [tid, label] of targetsById.entries()) {
      opts.push(`<option value="${escapeHtml(tid)}">${escapeHtml(label)}</option>`);
    }
    settingsSessionsTargetFilter.innerHTML = opts.join("");
    const nextVal = selectedTarget === "all" || targetsById.has(selectedTarget) ? selectedTarget : "all";
    settingsSessionsTargetFilter.value = nextVal;
  }

  function closeSessionEditor() {
    editingSessionId = null;
    if (settingsSessionEditor) settingsSessionEditor.hidden = true;
  }

  function closeMergePanel() {
    mergeSelectedSourceIds.clear();
    if (settingsSessionsMergePanel) settingsSessionsMergePanel.hidden = true;
  }

  function closeRestructurePanel() {
    if (settingsSessionsRestructurePanel) settingsSessionsRestructurePanel.hidden = true;
  }

  function getRestructurePlanPreview() {
    const s = appStore.state;
    const includeAllPuzzles = Boolean(settingsRestructureAllPuzzlesCb?.checked);
    const destinationMode = settingsRestructureModeSelect?.value === "create" ? "create" : "merge";
    return planRestructureSessionsByTarget(s.sessions, {
      puzzleFilter: includeAllPuzzles ? "all" : (sessionFilterValue || "all"),
      targetFilter: includeAllPuzzles ? "all" : (targetFilterValue || "all"),
      timingFilter: includeAllPuzzles ? "all" : (timingFilterValue || "all"),
      destinationMode,
      getPuzzleShortName: (pid) => PUZZLES[pid]?.shortName || pid,
      getTargetLabel: (t, pid) => getSolveTargetLabel(pid || s.currentPuzzle || "222", t)
    });
  }

  function renderRestructurePreview() {
    if (!settingsRestructurePreviewList) return;
    const preview = getRestructurePlanPreview();
    if (settingsRestructureConfirmBtn) {
      settingsRestructureConfirmBtn.disabled = preview.totalMixedSessions === 0;
      settingsRestructureConfirmBtn.textContent = preview.totalMixedSessions > 0
        ? `Restructure ${preview.totalMixedSessions} Session${preview.totalMixedSessions === 1 ? "" : "s"}`
        : "Restructure Sessions";
    }
    if (preview.totalMixedSessions === 0) {
      settingsRestructurePreviewList.innerHTML = `<div class="hint" style="font-size: 0.8rem;">No mixed or mismatched sessions found for this scope. Every session already has a single puzzle, target, and timing mode.</div>`;
      if (settingsRestructureSummaryHint) {
        settingsRestructureSummaryHint.textContent = "All matching sessions are already cleanly separated.";
      }
      return;
    }

    settingsRestructurePreviewList.innerHTML = preview.plans.map(plan => {
      const pLabel = PUZZLES[plan.puzzle]?.shortName || plan.puzzle;
      const keepTimingTxt = plan.keepTimingLabel ? ` · ${plan.keepTimingLabel}` : "";
      const head = plan.needsRetargetOnly
        ? `<strong>${escapeHtml(plan.sourceSessionName)}</strong> (${escapeHtml(pLabel)}): retag ${plan.keepCount} solve${plan.keepCount === 1 ? "" : "s"} → <strong>${escapeHtml(plan.keepTargetLabel + keepTimingTxt)}</strong>`
        : `<strong>${escapeHtml(plan.sourceSessionName)}</strong>: keep ${plan.keepCount} "${escapeHtml(plan.keepTargetLabel + keepTimingTxt)}", move ${plan.movedCount} solve${plan.movedCount === 1 ? "" : "s"}`;
      const destLines = plan.destinations.map(d =>
        `<div class="settings-restructure-dest">&rarr; ${d.count} ${d.puzzleLabel ? `${escapeHtml(d.puzzleLabel)} ` : ""}${escapeHtml(d.targetLabel)}${d.timingLabel ? ` (${escapeHtml(d.timingLabel)})` : ""} solve${d.count === 1 ? "" : "s"} into ${d.action === "merge" ? "existing" : "new"} <strong>${escapeHtml(d.sessionName)}</strong></div>`
      ).join("");
      return `<div class="settings-restructure-item"><div>${head}</div>${destLines}</div>`;
    }).join("");

    if (settingsRestructureSummaryHint) {
      settingsRestructureSummaryHint.textContent = `${preview.totalMixedSessions} session${preview.totalMixedSessions === 1 ? "" : "s"} need cleanup (${preview.totalMovedSolves} solve${preview.totalMovedSolves === 1 ? "" : "s"} moved${preview.totalRetargetedSessions > 0 ? `, ${preview.totalRetargetedSessions} session metadata fixed` : ""}).`;
    }
  }

  function openRestructurePanel() {
    if (!settingsSessionsRestructurePanel) return;
    closeSessionEditor();
    closeMergePanel();
    if (settingsRestructureAllPuzzlesCb) {
      const s = appStore.state;
      const scopedPlan = planRestructureSessionsByTarget(s.sessions, {
        puzzleFilter: sessionFilterValue || "all",
        targetFilter: targetFilterValue || "all",
        getPuzzleShortName: (pid) => PUZZLES[pid]?.shortName || pid,
        getTargetLabel: (t, pid) => getSolveTargetLabel(pid || s.currentPuzzle || "222", t)
      });
      settingsRestructureAllPuzzlesCb.checked = scopedPlan.totalMixedSessions === 0;
    }
    renderRestructurePreview();
    settingsSessionsRestructurePanel.hidden = false;
  }

  function getMergeablePuzzleIds(sessions = []) {
    const groupCounts = new Map();
    const mergeable = [];
    for (const sess of (Array.isArray(sessions) ? sessions : [])) {
      if (!sess) continue;
      const pid = sess.puzzle || "222";
      const tgt = sess.target || "full";
      const key = `${pid}::${tgt}`;
      const next = (groupCounts.get(key) || 0) + 1;
      groupCounts.set(key, next);
      if (next === 2 && !mergeable.includes(pid)) {
        mergeable.push(pid);
      }
    }
    return mergeable;
  }

  function getOrderedSessionsForPuzzle(puzzleId) {
    const s = appStore.state;
    const matching = (s.sessions || []).filter(x => x && (x.puzzle || "222") === puzzleId);
    return sortSessionsByLastSolve(matching, s.activeSessionId);
  }

  function updateMergeSummary() {
    const s = appStore.state;
    const targetId = settingsMergeTargetSelect?.value || "";
    const target = (s.sessions || []).find(x => x && x.id === targetId);
    const count = mergeSelectedSourceIds.size;
    if (settingsMergeConfirmBtn) {
      settingsMergeConfirmBtn.disabled = !target || count === 0;
      settingsMergeConfirmBtn.textContent = count > 0 ? `Merge ${count} Session${count === 1 ? "" : "s"}` : "Merge Sessions";
    }
    if (!settingsMergeSummaryHint) return;
    if (!target || count === 0) {
      settingsMergeSummaryHint.textContent = "Only sessions for the same puzzle and solve target can be merged.";
      return;
    }
    const sources = (s.sessions || []).filter(x => x && mergeSelectedSourceIds.has(x.id));
    const sourceSolveTotal = sources.reduce((sum, x) => sum + (Array.isArray(x.solves) ? x.solves.length : 0), 0);
    const deleteAfter = settingsMergeDeleteSourcesCb ? settingsMergeDeleteSourcesCb.checked : true;
    settingsMergeSummaryHint.textContent = `${count} session${count === 1 ? "" : "s"} (${sourceSolveTotal} solve${sourceSolveTotal === 1 ? "" : "s"}) will merge into "${target.name}". ${deleteAfter ? "Source sessions will be deleted." : "Source sessions will be kept."}`;
  }

  function renderMergeSourcesList() {
    if (!settingsMergeSourcesList) return;
    const s = appStore.state;
    const puzzleId = settingsMergePuzzleSelect?.value || "222";
    const targetId = settingsMergeTargetSelect?.value || "";
    const targetSess = (s.sessions || []).find(x => x && x.id === targetId);
    const targetSolveTarget = targetSess?.target || "full";
    const targetLabel = getSolveTargetLabel(puzzleId, targetSolveTarget);
    const candidates = getOrderedSessionsForPuzzle(puzzleId).filter(
      x => x.id !== targetId && (x.target || "full") === targetSolveTarget
    );
    const validIds = new Set(candidates.map(x => x.id));
    for (const id of [...mergeSelectedSourceIds]) {
      if (!validIds.has(id)) mergeSelectedSourceIds.delete(id);
    }

    if (candidates.length === 0) {
      settingsMergeSourcesList.innerHTML = `<div class="hint" style="font-size: 0.8rem;">No other ${escapeHtml(targetLabel)} sessions for this puzzle to merge into this session.</div>`;
    } else {
      settingsMergeSourcesList.innerHTML = candidates.map(sess => {
        const solveCount = Array.isArray(sess.solves) ? sess.solves.length : 0;
        const checked = mergeSelectedSourceIds.has(sess.id) ? "checked" : "";
        return `
          <label class="settings-merge-source-item">
            <span class="settings-merge-source-left">
              <input type="checkbox" data-merge-source-id="${escapeHtml(sess.id)}" ${checked}>
              <span class="settings-merge-source-name">${escapeHtml(sess.name || "Session")}</span>
            </span>
            <span class="settings-custom-event-badge">${escapeHtml(getSolveTargetLabel(puzzleId, sess.target || "full"))} &middot; ${solveCount} solve${solveCount === 1 ? "" : "s"}</span>
          </label>
        `;
      }).join("");
    }
    updateMergeSummary();
  }

  function populateMergeTargetSelect(puzzleId) {
    if (!settingsMergeTargetSelect) return;
    const s = appStore.state;
    const ordered = getOrderedSessionsForPuzzle(puzzleId);
    const countByTarget = new Map();
    for (const sess of ordered) {
      const t = sess.target || "full";
      countByTarget.set(t, (countByTarget.get(t) || 0) + 1);
    }
    const mergeableOrdered = ordered.filter(sess => (countByTarget.get(sess.target || "full") || 0) >= 2);
    const optionsList = mergeableOrdered.length > 0 ? mergeableOrdered : ordered;

    settingsMergeTargetSelect.innerHTML = optionsList.map(sess => {
      const solveCount = Array.isArray(sess.solves) ? sess.solves.length : 0;
      const targetLabel = getSolveTargetLabel(puzzleId, sess.target || "full");
      const activeTag = sess.id === s.activeSessionId ? " (Active)" : "";
      return `<option value="${escapeHtml(sess.id)}">${escapeHtml(sess.name || "Session")} · ${escapeHtml(targetLabel)}${activeTag} — ${solveCount} solve${solveCount === 1 ? "" : "s"}</option>`;
    }).join("");
    const activeInList = optionsList.find(sess => sess.id === s.activeSessionId);
    settingsMergeTargetSelect.value = (activeInList || optionsList[0])?.id || "";
  }

  function openMergePanel() {
    if (!settingsSessionsMergePanel) return;
    const s = appStore.state;
    const mergeablePuzzles = getMergeablePuzzleIds(s.sessions);
    if (mergeablePuzzles.length === 0) return;

    closeSessionEditor();
    closeRestructurePanel();
    mergeSelectedSourceIds.clear();

    if (settingsMergePuzzleSelect) {
      settingsMergePuzzleSelect.innerHTML = mergeablePuzzles.map(pid => {
        const pName = PUZZLES[pid]?.name || PUZZLES[pid]?.shortName || pid;
        return `<option value="${escapeHtml(pid)}">${escapeHtml(pName)}</option>`;
      }).join("");
      const preferred = (sessionFilterValue && sessionFilterValue !== "all" && mergeablePuzzles.includes(sessionFilterValue))
        ? sessionFilterValue
        : (mergeablePuzzles.includes(s.currentPuzzle) ? s.currentPuzzle : mergeablePuzzles[0]);
      settingsMergePuzzleSelect.value = preferred;
    }

    const chosenPuzzle = settingsMergePuzzleSelect?.value || mergeablePuzzles[0];
    populateMergeTargetSelect(chosenPuzzle);
    if (settingsMergeDeleteSourcesCb) settingsMergeDeleteSourcesCb.checked = true;
    renderMergeSourcesList();
    settingsSessionsMergePanel.hidden = false;
  }

  function openSessionEditor(sess = null) {
    if (!settingsSessionEditor) return;
    closeMergePanel();
    closeRestructurePanel();
    const s = appStore.state;
    const isEdit = Boolean(sess);
    const hasSolves = isEdit && Array.isArray(sess.solves) && sess.solves.length > 0;
    editingSessionId = isEdit ? sess.id : null;
    const defaultPid = isEdit
      ? (sess.puzzle || "222")
      : (sessionFilterValue && sessionFilterValue !== "all" ? sessionFilterValue : (s.currentPuzzle || "222"));

    populateSessionPuzzleSelect(settingsSessionPuzzleSelect, false, defaultPid);
    if (settingsSessionPuzzleSelect) settingsSessionPuzzleSelect.disabled = hasSolves;

    const chosenPid = settingsSessionPuzzleSelect?.value || defaultPid;
    const defaultShowCube = Boolean(s.globalSolveShowCube ?? s.solveShowCube ?? true);
    const defaultInspection = Boolean(s.globalSolveInspection ?? s.solveInspection ?? true);

    if (settingsSessionEditorTitle) {
      settingsSessionEditorTitle.textContent = isEdit ? `Edit "${sess.name}"` : "Create New Session";
    }
    if (settingsSessionNameInput) {
      if (isEdit) {
        settingsSessionNameInput.value = sess.name || "";
      } else {
        const count = (s.sessions || []).filter(x => (x.puzzle || "222") === chosenPid).length;
        const pShort = PUZZLES[chosenPid]?.shortName || chosenPid;
        settingsSessionNameInput.value = `${chosenPid === "222" ? "Session" : `${pShort} Session`} ${count + 1}`;
      }
    }
    const defaultTarget = isEdit
      ? (sess.target || "full")
      : (targetFilterValue && targetFilterValue !== "all" ? targetFilterValue : "full");
    populateSessionEditorTargets(chosenPid, defaultTarget);
    if (settingsSessionTargetSelect) settingsSessionTargetSelect.disabled = hasSolves;
    editorTimingTouched = false;
    if (settingsSessionTimingSelect) {
      const defaultTiming = isEdit
        ? (getEffectiveSessionTimingMode(sess) === "cube" ? "cube" : "timer")
        : (timingFilterValue && timingFilterValue !== "all" ? timingFilterValue : getDefaultTimingForTarget(defaultTarget, smartCube.getStatus().connected));
      settingsSessionTimingSelect.value = defaultTiming;
      settingsSessionTimingSelect.disabled = hasSolves;
    }
    if (settingsSessionVisibleCb) settingsSessionVisibleCb.checked = isEdit ? !sess.hiddenFromDropdown : true;
    if (settingsSessionShowCubeCb) settingsSessionShowCubeCb.checked = isEdit ? (sess.showCube ?? defaultShowCube) : defaultShowCube;
    if (settingsSessionInspectionCb) settingsSessionInspectionCb.checked = isEdit ? (sess.inspection ?? defaultInspection) : defaultInspection;
    if (settingsSessionEditorScopeHint) {
      const baseHint = s.allowSessionOverrides
        ? "Per-session overrides are active — 3D Cube and Inspection apply to this session."
        : "Saved on this session. Enable Per-Session Overrides in Solve & Timer to apply per-session 3D Cube / Inspection.";
      settingsSessionEditorScopeHint.textContent = hasSolves
        ? `${baseHint} Puzzle, target & timing mode are locked because this session already has solves (use Split / Fix Meta instead).`
        : baseHint;
    }
    settingsSessionEditor.hidden = false;
    settingsSessionNameInput?.focus?.();
    settingsSessionNameInput?.select?.();
  }

  function renderSessionsManager({ resetFilterToCurrent = false } = {}) {
    if (!settingsSessionsList) return;
    const s = appStore.state;
    if (resetFilterToCurrent || !sessionFilterValue) {
      sessionFilterValue = s.currentPuzzle || "all";
      targetFilterValue = "all";
      timingFilterValue = "all";
    }
    populateSessionPuzzleSelect(settingsSessionsPuzzleFilter, true, sessionFilterValue);
    sessionFilterValue = settingsSessionsPuzzleFilter?.value || sessionFilterValue || "all";
    populateSessionTargetFilter(sessionFilterValue, targetFilterValue);
    targetFilterValue = settingsSessionsTargetFilter?.value || targetFilterValue || "all";
    if (settingsSessionsTimingFilter) {
      settingsSessionsTimingFilter.value = timingFilterValue || "all";
    }

    const matching = (s.sessions || []).filter(x => {
      if (!x) return false;
      if (sessionFilterValue !== "all" && (x.puzzle || "222") !== sessionFilterValue) return false;
      if (targetFilterValue !== "all" && (x.target || "full") !== targetFilterValue) return false;
      if (timingFilterValue !== "all" && getEffectiveSessionTimingMode(x) !== timingFilterValue) return false;
      return true;
    });
    const shownCount = matching.filter(x => !x.hiddenFromDropdown || x.id === s.activeSessionId).length;
    const hiddenCount = matching.filter(x => x.hiddenFromDropdown).length;
    const hideableEmptyCount = matching.filter(x =>
      x.id !== s.activeSessionId
      && (!Array.isArray(x.solves) || x.solves.length === 0)
      && !x.hiddenFromDropdown
    ).length;
    if (settingsSessionsCountHint) {
      settingsSessionsCountHint.textContent = `${matching.length} session${matching.length === 1 ? "" : "s"} · ${shownCount} shown in dropdown`;
    }
    if (settingsSessionsShowAllBtn) {
      settingsSessionsShowAllBtn.disabled = hiddenCount === 0;
    }
    if (settingsSessionsHideEmptyBtn) {
      settingsSessionsHideEmptyBtn.disabled = hideableEmptyCount === 0;
    }
    if (settingsSessionsDeleteEmptyBtn) {
      const deletableEmpty = collectDeletableEmptySessions(s.sessions, {
        puzzleFilter: sessionFilterValue,
        targetFilter: targetFilterValue,
        timingFilter: timingFilterValue,
        activeSessionId: s.activeSessionId
      });
      settingsSessionsDeleteEmptyBtn.disabled = deletableEmpty.length === 0;
      settingsSessionsDeleteEmptyBtn.textContent = deletableEmpty.length > 0
        ? `Delete All Empty (${deletableEmpty.length})`
        : "Delete All Empty";
    }
    if (settingsSessionsMergeBtn) {
      const mergeable = getMergeablePuzzleIds(s.sessions);
      const canMerge = sessionFilterValue === "all"
        ? mergeable.length > 0
        : mergeable.includes(sessionFilterValue);
      settingsSessionsMergeBtn.disabled = !canMerge;
    }
    if (settingsSessionsRestructureBtn) {
      const globalMixed = planRestructureSessionsByTarget(s.sessions, {
        puzzleFilter: "all",
        targetFilter: "all",
        getPuzzleShortName: (pid) => PUZZLES[pid]?.shortName || pid,
        getTargetLabel: (t, pid) => getSolveTargetLabel(pid || s.currentPuzzle || "222", t)
      });
      settingsSessionsRestructureBtn.disabled = globalMixed.totalMixedSessions === 0;
      settingsSessionsRestructureBtn.textContent = globalMixed.totalMixedSessions > 0
        ? `Split Mixed (${globalMixed.totalMixedSessions})…`
        : "Split Mixed…";
    }
    if (settingsSessionsRestructurePanel && !settingsSessionsRestructurePanel.hidden) {
      renderRestructurePreview();
    }
    settingsSessionsList.innerHTML = renderSessionsManagerListHtml({
      sessions: s.sessions,
      activeSessionId: s.activeSessionId,
      puzzleFilter: sessionFilterValue,
      targetFilter: targetFilterValue,
      timingFilter: timingFilterValue
    });
  }

  function syncAfterSessionChange({ switchedPuzzle = false } = {}) {
    appStore.syncEffectiveSolveOptions?.();
    appStore.saveSessions();
    appStore.saveSettings();
    getSessionModal()?.populateSessionSelect?.();
    if (switchedPuzzle) {
      getNavCtrl()?.renderPuzzleBar?.();
    }
    getNavCtrl()?.renderTrackBar?.();
    getNavCtrl()?.renderStage?.();
    getSolvePanel()?.renderSolvePanel?.();
    getStatsCtrl()?.renderStatsToggle?.();
    getStatsCtrl()?.updateStatsTable?.();
    getNavCtrl()?.regenerateScramble?.();
    renderSessionsManager();
    renderToggles();
  }

  function resetOnOpen() {
    closeSessionEditor();
    closeMergePanel();
    closeRestructurePanel();
    sessionFilterValue = appStore?.state?.currentPuzzle || "all";
    targetFilterValue = "all";
    timingFilterValue = "all";
  }

  function hasSessionFilterValue() {
    return Boolean(sessionFilterValue);
  }

  settingsSessionsPuzzleFilter?.addEventListener("change", () => {
    sessionFilterValue = settingsSessionsPuzzleFilter.value || "all";
    targetFilterValue = "all";
    closeSessionEditor();
    renderSessionsManager();
  });

  settingsSessionsTargetFilter?.addEventListener("change", () => {
    targetFilterValue = settingsSessionsTargetFilter.value || "all";
    closeSessionEditor();
    renderSessionsManager();
  });

  settingsSessionsTimingFilter?.addEventListener("change", () => {
    timingFilterValue = settingsSessionsTimingFilter.value || "all";
    closeSessionEditor();
    renderSessionsManager();
  });

  settingsSessionPuzzleSelect?.addEventListener("change", () => {
    populateSessionEditorTargets(settingsSessionPuzzleSelect.value || "222", "full");
    if (!editingSessionId && settingsSessionTimingSelect && !editorTimingTouched) {
      settingsSessionTimingSelect.value = getDefaultTimingForTarget("full", smartCube.getStatus().connected);
    }
  });

  settingsSessionTargetSelect?.addEventListener("change", () => {
    if (!editingSessionId && settingsSessionTimingSelect && !editorTimingTouched) {
      settingsSessionTimingSelect.value = getDefaultTimingForTarget(settingsSessionTargetSelect.value || "full", smartCube.getStatus().connected);
    }
  });

  settingsSessionTimingSelect?.addEventListener("change", () => {
    editorTimingTouched = true;
  });

  settingsNewSessionBtn?.addEventListener("click", () => openSessionEditor(null));
  settingsSessionCancelBtn?.addEventListener("click", closeSessionEditor);

  const saveSettingsSessionEditor = () => {
    const s = appStore.state;
    const name = settingsSessionNameInput?.value.trim() || "";
    if (!name) {
      showToast("Please enter a session name.", "warning", 2200);
      settingsSessionNameInput?.focus?.();
      return;
    }
    const pid = settingsSessionPuzzleSelect?.value || s.currentPuzzle || "222";
    const target = settingsSessionTargetSelect?.value || "full";
    const timingMode = normalizeSessionTimingMode(settingsSessionTimingSelect?.value) || getDefaultTimingForTarget(target, smartCube.getStatus().connected);
    const visible = settingsSessionVisibleCb ? Boolean(settingsSessionVisibleCb.checked) : true;
    const showCube = settingsSessionShowCubeCb ? Boolean(settingsSessionShowCubeCb.checked) : true;
    const inspection = settingsSessionInspectionCb ? Boolean(settingsSessionInspectionCb.checked) : true;
    const now = Date.now();

    if (editingSessionId) {
      const targetSess = s.sessions.find(x => x.id === editingSessionId);
      if (!targetSess) return;
      const prevPuzzle = targetSess.puzzle || "222";
      const prevTarget = targetSess.target || "full";
      const prevTiming = normalizeSessionTimingMode(targetSess.timingMode);
      const hasSolves = Array.isArray(targetSess.solves) && targetSess.solves.length > 0;
      const nextPid = hasSolves ? prevPuzzle : pid;
      const nextTarget = hasSolves ? prevTarget : target;
      const nextTiming = hasSolves ? prevTiming : timingMode;
      targetSess.name = name;
      targetSess.puzzle = nextPid;
      targetSess.target = nextTarget;
      if (nextTiming) targetSess.timingMode = nextTiming;
      if (!hasSolves && (nextPid !== prevPuzzle || nextTarget !== prevTarget || nextTiming !== prevTiming) && Number(targetSess.splitAt || 0) > 0) {
        targetSess.splitAt = now;
      }
      targetSess.hiddenFromDropdown = !visible;
      targetSess.showCube = showCube;
      targetSess.inspection = inspection;
      targetSess.updatedAt = now;
      targetSess.lastUsedAt = Math.max(Number(targetSess.lastUsedAt || 0), now);
      let switchedPuzzle = false;
      if (targetSess.id === s.activeSessionId) {
        if (nextPid !== s.currentPuzzle) {
          getNavCtrl()?.setPuzzle?.(nextPid);
          switchedPuzzle = true;
        }
        s.activeSessionId = targetSess.id;
        s.solveTarget = nextTarget;
        getNavCtrl()?.syncModeForTarget?.(s.solveTarget, { sessionName: name });
      } else if (nextPid !== prevPuzzle) {
        switchedPuzzle = true;
      }
      closeSessionEditor();
      syncAfterSessionChange({ switchedPuzzle });
      showToast(`Saved session "${name}".`, "success", 2000);
    } else {
      const newId = `session-${now}`;
      s.sessions.push({
        id: newId,
        puzzle: pid,
        name,
        target,
        timingMode,
        inspection,
        showCube,
        hiddenFromDropdown: !visible,
        updatedAt: now,
        lastUsedAt: now,
        solves: []
      });
      const switchedPuzzle = pid !== s.currentPuzzle;
      closeSessionEditor();
      if (switchedPuzzle) {
        getNavCtrl()?.setPuzzle?.(pid);
      }
      s.activeSessionId = newId;
      s.solveTarget = target;
      s.lastSolve = null;
      getNavCtrl()?.syncModeForTarget?.(s.solveTarget, { sessionName: name });
      syncAfterSessionChange({ switchedPuzzle });
      showToast(`Created session "${name}".`, "success", 2000);
    }
  };

  settingsSessionSaveBtn?.addEventListener("click", saveSettingsSessionEditor);
  settingsSessionNameInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveSettingsSessionEditor();
    }
  });

  settingsSessionsShowAllBtn?.addEventListener("click", () => {
    const s = appStore.state;
    const now = Date.now();
    let changed = 0;
    for (const sess of (s.sessions || [])) {
      if (sessionFilterValue !== "all" && (sess.puzzle || "222") !== sessionFilterValue) continue;
      if (targetFilterValue !== "all" && (sess.target || "full") !== targetFilterValue) continue;
      if (sess.hiddenFromDropdown) {
        sess.hiddenFromDropdown = false;
        sess.updatedAt = now;
        changed++;
      }
    }
    if (changed > 0) {
      syncAfterSessionChange();
      showToast(`Included ${changed} session${changed === 1 ? "" : "s"} in the Solve dropdown.`, "info", 2400);
    }
  });

  settingsSessionsHideEmptyBtn?.addEventListener("click", () => {
    const s = appStore.state;
    const now = Date.now();
    let changed = 0;
    for (const sess of (s.sessions || [])) {
      if (sessionFilterValue !== "all" && (sess.puzzle || "222") !== sessionFilterValue) continue;
      if (targetFilterValue !== "all" && (sess.target || "full") !== targetFilterValue) continue;
      const count = Array.isArray(sess.solves) ? sess.solves.length : 0;
      if (sess.id !== s.activeSessionId && count === 0 && !sess.hiddenFromDropdown) {
        sess.hiddenFromDropdown = true;
        sess.updatedAt = now;
        changed++;
      }
    }
    if (changed > 0) {
      syncAfterSessionChange();
      showToast(`Hidden ${changed} empty session${changed === 1 ? "" : "s"} from the Solve dropdown (sessions kept).`, "info", 2600);
    }
  });

  settingsSessionsDeleteEmptyBtn?.addEventListener("click", async () => {
    const s = appStore.state;
    const deletable = collectDeletableEmptySessions(s.sessions, {
      puzzleFilter: sessionFilterValue,
      targetFilter: targetFilterValue,
      activeSessionId: s.activeSessionId
    });
    if (deletable.length === 0) return;

    const noun = deletable.length === 1 ? "session" : "sessions";
    const puzzleScope = sessionFilterValue === "all"
      ? "across all puzzles"
      : `for ${PUZZLES[sessionFilterValue]?.shortName || PUZZLES[sessionFilterValue]?.name || sessionFilterValue}`;
    const targetScope = targetFilterValue !== "all"
      ? ` (${getSolveTargetLabel(sessionFilterValue === "all" ? (s.currentPuzzle || "222") : sessionFilterValue, targetFilterValue)})`
      : "";
    const scopeLabel = `${puzzleScope}${targetScope}`;
    const ok = await modalManager.confirmDialog({
      title: `Delete ${deletable.length} Empty ${deletable.length === 1 ? "Session" : "Sessions"}`,
      message: `Permanently delete ${deletable.length} empty ${noun} (0 solves) ${scopeLabel}? At least one session is kept per puzzle.`,
      confirmLabel: "Delete Empty",
      danger: true
    });
    if (!ok) return;

    const deleteIds = new Set(deletable.map(sess => sess.id));
    for (const id of deleteIds) {
      recordTombstone("sessions", id);
    }
    s.sessions = (s.sessions || []).filter(sess => !deleteIds.has(sess.id));

    if (editingSessionId && deleteIds.has(editingSessionId)) {
      closeSessionEditor();
    }
    if (deleteIds.has(s.activeSessionId)) {
      const fallback = getDropdownSessionsForPuzzle(s.sessions, s.currentPuzzle, "")[0];
      if (fallback) {
        const sessionModal = getSessionModal();
        if (typeof sessionModal?.switchSession === "function") {
          sessionModal.switchSession(fallback.id);
        } else {
          s.activeSessionId = fallback.id;
        }
      }
    }

    syncAfterSessionChange();
    showToast(`Deleted ${deleteIds.size} empty ${noun}`, "success", 2500);
  });

  settingsSessionsMergeBtn?.addEventListener("click", () => {
    if (settingsSessionsMergePanel && !settingsSessionsMergePanel.hidden) {
      closeMergePanel();
    } else {
      openMergePanel();
    }
  });

  settingsSessionsRestructureBtn?.addEventListener("click", () => {
    if (settingsSessionsRestructurePanel && !settingsSessionsRestructurePanel.hidden) {
      closeRestructurePanel();
    } else {
      openRestructurePanel();
    }
  });

  settingsRestructureCancelBtn?.addEventListener("click", closeRestructurePanel);
  settingsRestructureModeSelect?.addEventListener("change", renderRestructurePreview);
  settingsRestructureAllPuzzlesCb?.addEventListener("change", renderRestructurePreview);

  settingsRestructureConfirmBtn?.addEventListener("click", async () => {
    const preview = getRestructurePlanPreview();
    if (preview.totalMixedSessions === 0) return;

    const includeAllPuzzles = Boolean(settingsRestructureAllPuzzlesCb?.checked);
    const destinationMode = settingsRestructureModeSelect?.value === "create" ? "create" : "merge";

    const ok = await modalManager.confirmDialog({
      title: `Restructure ${preview.totalMixedSessions} Session${preview.totalMixedSessions === 1 ? "" : "s"}`,
      message: `Separate ${preview.totalMixedSessions} mixed or mismatched session${preview.totalMixedSessions === 1 ? "" : "s"} by target (${preview.totalMovedSolves} solve${preview.totalMovedSolves === 1 ? "" : "s"} moved${preview.totalRetargetedSessions > 0 ? `, ${preview.totalRetargetedSessions} session target fixed` : ""})? Every session will contain solves from a single puzzle and target.`,
      confirmLabel: `Restructure ${preview.totalMixedSessions} Session${preview.totalMixedSessions === 1 ? "" : "s"}`
    });
    if (!ok) return;

    const res = appStore.restructureSessionsByTarget?.({
      puzzleFilter: includeAllPuzzles ? "all" : (sessionFilterValue || "all"),
      targetFilter: includeAllPuzzles ? "all" : (targetFilterValue || "all"),
      timingFilter: includeAllPuzzles ? "all" : (timingFilterValue || "all"),
      destinationMode
    });
    if (!res?.changed) return;

    closeRestructurePanel();
    syncAfterSessionChange({ switchedPuzzle: false });
    showToast(
      `Restructured ${res.restructuredCount} session${res.restructuredCount === 1 ? "" : "s"} (${res.movedCount} solve${res.movedCount === 1 ? "" : "s"} moved, ${res.createdSessions.length} new session${res.createdSessions.length === 1 ? "" : "s"}).`,
      "success",
      3600
    );
  });

  settingsMergeCancelBtn?.addEventListener("click", closeMergePanel);

  settingsMergePuzzleSelect?.addEventListener("change", () => {
    mergeSelectedSourceIds.clear();
    populateMergeTargetSelect(settingsMergePuzzleSelect.value);
    renderMergeSourcesList();
  });

  settingsMergeTargetSelect?.addEventListener("change", () => {
    mergeSelectedSourceIds.delete(settingsMergeTargetSelect.value);
    renderMergeSourcesList();
  });

  settingsMergeSourcesList?.addEventListener("change", (e) => {
    const cb = e.target.closest("input[data-merge-source-id]");
    if (!cb) return;
    const id = cb.dataset.mergeSourceId;
    if (cb.checked) mergeSelectedSourceIds.add(id);
    else mergeSelectedSourceIds.delete(id);
    updateMergeSummary();
  });

  settingsMergeSelectAllBtn?.addEventListener("click", () => {
    settingsMergeSourcesList?.querySelectorAll("input[data-merge-source-id]").forEach(cb => {
      cb.checked = true;
      mergeSelectedSourceIds.add(cb.dataset.mergeSourceId);
    });
    updateMergeSummary();
  });

  settingsMergeClearAllBtn?.addEventListener("click", () => {
    mergeSelectedSourceIds.clear();
    settingsMergeSourcesList?.querySelectorAll("input[data-merge-source-id]").forEach(cb => {
      cb.checked = false;
    });
    updateMergeSummary();
  });

  settingsMergeDeleteSourcesCb?.addEventListener("change", updateMergeSummary);

  settingsMergeConfirmBtn?.addEventListener("click", async () => {
    const s = appStore.state;
    const targetId = settingsMergeTargetSelect?.value || "";
    const target = (s.sessions || []).find(x => x && x.id === targetId);
    const sourceIds = [...mergeSelectedSourceIds];
    const deleteSources = settingsMergeDeleteSourcesCb ? settingsMergeDeleteSourcesCb.checked : true;
    if (!target || sourceIds.length === 0) return;

    const noun = sourceIds.length === 1 ? "session" : "sessions";
    const ok = await modalManager.confirmDialog({
      title: `Merge ${sourceIds.length} ${sourceIds.length === 1 ? "Session" : "Sessions"}`,
      message: `Merge ${sourceIds.length} ${noun} into "${target.name}"?${deleteSources ? " Source sessions will be deleted after merging." : ""}`,
      confirmLabel: "Merge",
      danger: deleteSources
    });
    if (!ok) return;

    const res = mergeMultipleSessions(s.sessions, {
      sourceIds,
      targetId,
      deleteSources,
      now: Date.now()
    });
    if (!res.ok) {
      showToast(res.reason || "Could not merge sessions.", "warning");
      return;
    }

    for (const id of res.removedIds) {
      recordTombstone("sessions", id);
    }
    s.sessions = res.sessions;

    if (editingSessionId && res.removedIds.includes(editingSessionId)) {
      closeSessionEditor();
    }
    const targetPuzzle = res.target.puzzle || "222";
    const switchedPuzzle = targetPuzzle !== s.currentPuzzle;
    if (res.removedIds.includes(s.activeSessionId) || s.activeSessionId === targetId) {
      if (switchedPuzzle) {
        getNavCtrl()?.setPuzzle?.(targetPuzzle);
      }
      const sessionModal = getSessionModal();
      if (typeof sessionModal?.switchSession === "function") {
        sessionModal.switchSession(targetId);
      } else {
        s.activeSessionId = targetId;
      }
    }

    closeMergePanel();
    syncAfterSessionChange({ switchedPuzzle: switchedPuzzle && s.activeSessionId === targetId });
    showToast(
      `Merged ${sourceIds.length} ${noun} (+${res.addedSolves} solve${res.addedSolves === 1 ? "" : "s"}) into "${res.target.name}"`,
      "success",
      2800
    );
  });

  settingsSessionsList?.addEventListener("change", (e) => {
    const cb = e.target.closest("input[data-session-visible-id]");
    if (!cb) return;
    const sessId = cb.dataset.sessionVisibleId;
    appStore.setSessionDropdownVisible?.(sessId, Boolean(cb.checked));
    getSessionModal()?.populateSessionSelect?.();
    renderSessionsManager();
  });

  settingsSessionsList?.addEventListener("click", async (e) => {
    const selBtn = e.target.closest("[data-session-select-id]");
    if (selBtn) {
      const sessId = selBtn.dataset.sessionSelectId;
      const sess = appStore.state.sessions.find(x => x.id === sessId);
      if (!sess) return;
      const pid = sess.puzzle || "222";
      if (pid !== appStore.state.currentPuzzle) {
        getNavCtrl()?.setPuzzle?.(pid);
      }
      if (sess.hiddenFromDropdown) {
        sess.hiddenFromDropdown = false;
      }
      getSessionModal()?.switchSession?.(sess.id);
      renderSessionsManager();
      renderToggles();
      return;
    }

    const splitBtn = e.target.closest("[data-session-split-id]");
    if (splitBtn) {
      const sessId = splitBtn.dataset.sessionSplitId;
      const s = appStore.state;
      const sess = s.sessions.find(x => x.id === sessId);
      if (!sess) return;
      const puzzle = sess.puzzle || s.currentPuzzle || "222";
      const plan = planSessionSplitByTarget(s.sessions, sess.id, {
        puzzleShortName: PUZZLES[puzzle]?.shortName || puzzle,
        getPuzzleShortName: (pid) => PUZZLES[pid]?.shortName || pid,
        getTargetLabel: (t, pid) => getSolveTargetLabel(pid || puzzle, t)
      });
      if (!plan.canSplit) return;
      const ok = plan.needsRetargetOnly
        ? await modalManager.confirmDialog({
            title: "Fix Session Metadata",
            message: `"${sess.name}" is labeled ${PUZZLES[puzzle]?.shortName || puzzle} ${getSolveTargetLabel(puzzle, sess.target || "full")}, but all ${plan.keepCount} solve${plan.keepCount === 1 ? "" : "s"} belong to ${PUZZLES[plan.keepPuzzle]?.shortName || plan.keepPuzzle} "${plan.keepTargetLabel}${plan.keepTimingLabel ? ` (${plan.keepTimingLabel})` : ""}".\n\nUpdate this session and normalize its solves?`,
            confirmLabel: "Fix Session Metadata"
          })
        : await modalManager.confirmDialog({
            title: "Split Mixed Session",
            message: `"${sess.name}" contains solves from multiple ${plan.hasTimingSplit && plan.hasTargetSplit ? "targets and timing modes" : (plan.hasTimingSplit ? "timing modes (With Timer vs No Timer)" : "puzzles or solve targets")}.\n\nKeep ${plan.keepCount} "${plan.keepTargetLabel}${plan.keepTimingLabel ? ` · ${plan.keepTimingLabel}` : ""}" solve${plan.keepCount === 1 ? "" : "s"} in "${sess.name}":\n${plan.destinations.map(d => `- Move ${d.count} ${d.puzzleLabel ? `${d.puzzleLabel} ` : ""}"${d.targetLabel}${d.timingLabel ? ` · ${d.timingLabel}` : ""}" solve${d.count === 1 ? "" : "s"} -> ${d.action === "merge" ? "existing session" : "new session"} "${d.sessionName}"`).join("\n")}`,
            confirmLabel: `Split ${plan.movedCount} Solve${plan.movedCount === 1 ? "" : "s"}`
          });
      if (!ok) return;
      const res = appStore.splitSessionByTarget(sess.id);
      if (!res?.canSplit) return;
      syncAfterSessionChange({ switchedPuzzle: false });
      showToast(
        res.needsRetargetOnly
          ? `Updated "${sess.name}" target to ${res.keepTargetLabel}.`
          : `Split ${res.movedCount} solve${res.movedCount === 1 ? "" : "s"} into ${res.destinations.length} session${res.destinations.length === 1 ? "" : "s"}.`,
        "success",
        3200
      );
      return;
    }

    const editBtn = e.target.closest("[data-session-edit-id]");
    if (editBtn) {
      const sessId = editBtn.dataset.sessionEditId;
      const sess = appStore.state.sessions.find(x => x.id === sessId);
      if (sess) openSessionEditor(sess);
      return;
    }

    const delBtn = e.target.closest("[data-session-delete-id]");
    if (delBtn) {
      const sessId = delBtn.dataset.sessionDeleteId;
      const s = appStore.state;
      const sess = s.sessions.find(x => x.id === sessId);
      if (!sess) return;
      const pid = sess.puzzle || "222";
      const matching = s.sessions.filter(x => (x.puzzle || "222") === pid);
      if (matching.length <= 1) {
        showToast("You must have at least one session for this puzzle.", "warning");
        return;
      }
      const ok = await modalManager.confirmDialog({
        title: "Delete Session",
        message: `Delete session "${sess.name}" and all ${sess.solves?.length || 0} recorded solves?`,
        confirmLabel: "Delete Session",
        danger: true
      });
      if (!ok) return;
      recordTombstone("sessions", sess.id);
      s.sessions = s.sessions.filter(x => x.id !== sess.id);
      if (editingSessionId === sess.id) closeSessionEditor();
      if (s.activeSessionId === sess.id) {
        const remaining = s.sessions.filter(x => (x.puzzle || "222") === pid);
        if (remaining.length > 0) {
          s.activeSessionId = remaining[0].id;
          getSessionModal()?.switchSession?.(remaining[0].id);
        }
      }
      syncAfterSessionChange();
      showToast(`Deleted "${sess.name}".`, "info", 2200);
    }
  });

  return {
    resetOnOpen,
    hasSessionFilterValue,
    renderSessionsManager
  };
}
