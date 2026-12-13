// Multi-session Create/Edit/Switch/Delete controller & modal

import { smartCube } from '../../smartCube.js';
import { PUZZLES, getSolveTargetsForPuzzle } from '../../data/algRegistry.js';
import { isBetaTrack, isTrackEnabled } from '../../state/appStore.js';
import {
  getDropdownSessionsForPuzzle,
  getDefaultTimingForTarget,
  getEffectiveSessionTimingMode,
  normalizeSessionTimingMode
} from '../../state/sessionStore.js';
import { escapeHtml } from '../../services/htmlUtils.js';
import { recordTombstone } from '../../services/syncStorage.js';
import { showToast } from '../../ui/toastService.js';

export function createSessionModalController({
  appStore,
  modalManager,
  getNavCtrl = () => null,
  getSolvePanel = () => null,
  getStatsCtrl = () => null
} = {}) {
  const modal = typeof document !== "undefined" ? document.getElementById("sessionModal") : null;
  const titleEl = typeof document !== "undefined" ? document.getElementById("sessionModalTitle") : null;
  const nameInput = typeof document !== "undefined" ? document.getElementById("sessionNameInput") : null;
  const defaultTarget = typeof document !== "undefined" ? document.getElementById("sessionDefaultTarget") : null;
  const timingModeSelect = typeof document !== "undefined" ? document.getElementById("sessionTimingModeSelect") : null;
  const showCubeCheckbox = typeof document !== "undefined" ? document.getElementById("sessionShowCubeCheckbox") : null;
  const inspectionCheckbox = typeof document !== "undefined" ? document.getElementById("sessionInspectionCheckbox") : null;
  const showInDropdownCheckbox = typeof document !== "undefined" ? document.getElementById("sessionShowInDropdownCheckbox") : null;
  const optionsScopeHint = typeof document !== "undefined" ? document.getElementById("sessionOptionsScopeHint") : null;
  const closeBtn = typeof document !== "undefined" ? document.getElementById("sessionModalCloseBtn") : null;
  const cancelBtn = typeof document !== "undefined" ? document.getElementById("sessionModalCancelBtn") : null;
  const saveBtn = typeof document !== "undefined" ? document.getElementById("sessionModalSaveBtn") : null;

  const solveSessionSelect = typeof document !== "undefined" ? document.getElementById("solveSessionSelect") : null;
  const sessionTimingBadge = typeof document !== "undefined" ? document.getElementById("solveSessionTimingBadge") : null;
  const newSessionBtn = typeof document !== "undefined" ? document.getElementById("newSessionBtn") : null;
  const renameSessionBtn = typeof document !== "undefined" ? document.getElementById("renameSessionBtn") : null;
  const deleteSessionBtn = typeof document !== "undefined" ? document.getElementById("deleteSessionBtn") : null;

  let sessionModalMode = "create";
  let timingTouchedByUser = false;


  function updateSessionTimingBadge(sess = appStore.getActiveSession?.()) {
    if (!sessionTimingBadge || !sess) return;
    const connected = smartCube.getStatus().connected;
    const mode = getEffectiveSessionTimingMode(sess, connected);
    const manual = document.getElementById("useManualTimerBtn");
    if (manual) manual.hidden = connected || mode !== "cube";
    if (mode === "mixed") {
      sessionTimingBadge.textContent = "Mixed Timing";
      sessionTimingBadge.title = "Contains both timed and no-timer solves — split in Stats or Settings to separate";
      sessionTimingBadge.dataset.timingMode = "mixed";
    } else if (mode === "cube") {
      sessionTimingBadge.textContent = "🧊 No Timer";
      sessionTimingBadge.title = "No Timer session — Smart Cube auto-starts and stops without pick-up/put-down";
      sessionTimingBadge.dataset.timingMode = "cube";
    } else {
      sessionTimingBadge.textContent = "⏱ Timer";
      sessionTimingBadge.title = "With Timer session — start Spacebar or Smart Timer before solving";
      sessionTimingBadge.dataset.timingMode = "timer";
    }
    sessionTimingBadge.hidden = false;
  }

  function populateSessionSelect() {
    const s = appStore.state;
    const ordered = getDropdownSessionsForPuzzle(s.sessions, s.currentPuzzle, s.activeSessionId);
    if (solveSessionSelect) {
      solveSessionSelect.innerHTML = ordered.map(sess =>
        `<option value="${escapeHtml(sess.id)}" ${sess.id === s.activeSessionId ? "selected" : ""}>${escapeHtml(sess.name)} (${sess.solves ? sess.solves.length : 0})</option>`
      ).join("");
    }
    updateSessionTimingBadge();
    const setup = typeof document !== "undefined" && document.getElementById("firstSessionSetup");
    if (setup) setup.hidden = appStore.state.sessions.some(session => session.solves?.length);
  }

  function populateTargetOptions(puzzleId, selectedTarget) {
    if (!defaultTarget) return;
    const targets = getSolveTargetsForPuzzle(puzzleId).filter(
      t => isTrackEnabled(appStore?.state, puzzleId, t.id)
    );
    defaultTarget.innerHTML = targets.map(t =>
      `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}${isBetaTrack(puzzleId, t.id) ? " β" : ""}</option>`
    ).join("");
    const validTarget = targets.some(t => t.id === selectedTarget)
      ? selectedTarget
      : "full";
    defaultTarget.value = validTarget;
  }

  function open(mode = "create") {
    if (!modal) return;
    sessionModalMode = mode;
    timingTouchedByUser = false;
    const s = appStore.state;
    const current = appStore.getActiveSession();
    const targetField = document.getElementById("sessionTargetField");
    if (targetField) targetField.hidden = false;
    populateTargetOptions(s.currentPuzzle, current.target || s.solveTarget || "full");

    const overridesEnabled = Boolean(s.allowSessionOverrides);
    const defaultShowCube = Boolean(s.globalSolveShowCube ?? s.solveShowCube ?? true);
    const defaultInspection = Boolean(s.globalSolveInspection ?? s.solveInspection ?? true);

    if (showCubeCheckbox) showCubeCheckbox.disabled = false;
    if (inspectionCheckbox) inspectionCheckbox.disabled = false;
    if (optionsScopeHint) {
      optionsScopeHint.textContent = overridesEnabled
        ? "Per-session overrides are active — these settings apply to this session."
        : "Saved on this session. Global settings are currently active — enable Per-Session Overrides in Settings → Solve & Timer to use per-session values.";
    }

    if (mode === "edit" || mode === "rename") {
      if (titleEl) titleEl.textContent = "Edit Session Settings";
      if (nameInput) nameInput.value = current.name;
      const hasSolves = Array.isArray(current?.solves) && current.solves.length > 0;
      if (defaultTarget) {
        defaultTarget.disabled = hasSolves;
        if (hasSolves) {
          defaultTarget.title = "Solve target is locked once a session has recorded solves so targets never mix.";
        } else {
          defaultTarget.removeAttribute("title");
        }
      }
      if (timingModeSelect) {
        const effTiming = getEffectiveSessionTimingMode(current);
        timingModeSelect.value = effTiming === "cube" ? "cube" : "timer";
        timingModeSelect.disabled = hasSolves;
        if (hasSolves) {
          timingModeSelect.title = "Timing mode is locked once a session has recorded solves so timed and no-timer solves never mix.";
        } else {
          timingModeSelect.removeAttribute("title");
        }
      }
      if (hasSolves && optionsScopeHint) {
        optionsScopeHint.textContent = `${optionsScopeHint.textContent} Target & timing mode are locked while this session has recorded solves.`;
      }
      if (showCubeCheckbox) showCubeCheckbox.checked = current.showCube ?? defaultShowCube;
      if (inspectionCheckbox) inspectionCheckbox.checked = current.inspection ?? defaultInspection;
      if (showInDropdownCheckbox) showInDropdownCheckbox.checked = !current.hiddenFromDropdown;
    } else {
      if (defaultTarget) {
        defaultTarget.disabled = false;
        defaultTarget.removeAttribute("title");
      }
      if (timingModeSelect) {
        timingModeSelect.disabled = false;
        timingModeSelect.removeAttribute("title");
        timingModeSelect.value = getDefaultTimingForTarget(defaultTarget?.value || "full", smartCube.getStatus().connected);
      }
      const pName = PUZZLES[s.currentPuzzle]?.shortName || PUZZLES[s.currentPuzzle]?.name || s.currentPuzzle;
      if (titleEl) titleEl.textContent = `New ${pName} Session`;
      const matching = s.sessions.filter(sess => (sess.puzzle || "222") === s.currentPuzzle);
      if (nameInput) nameInput.value = `${s.currentPuzzle === "222" ? "Session" : `${pName} Session`} ${matching.length + 1}`;
      if (showCubeCheckbox) showCubeCheckbox.checked = defaultShowCube;
      if (inspectionCheckbox) inspectionCheckbox.checked = defaultInspection;
      if (showInDropdownCheckbox) showInDropdownCheckbox.checked = true;
    }

    modalManager.open(modal, { initialFocus: nameInput });
    nameInput?.select?.();
  }

  function close() {
    if (modal) modalManager.close(modal);
  }

  function switchSession(sessId) {
    const s = appStore.state;
    if (!s.sessions.some(sess => sess.id === sessId)) return;
    s.activeSessionId = sessId;
    const sess = appStore.getActiveSession();
    if (sess) sess.lastUsedAt = Date.now();
    s.solveTarget = sess.target || "full";
    appStore.syncEffectiveSolveOptions?.();
    const solves = sess.solves || [];
    s.lastSolve = solves.length ? solves[solves.length - 1] : null;
    if (solveSessionSelect) solveSessionSelect.value = sessId;

    appStore.saveSessions();
    appStore.saveSettings();
    getNavCtrl()?.syncModeForTarget?.(s.solveTarget, { sessionName: sess?.name || "" });
    populateSessionSelect();
    getNavCtrl()?.renderTrackBar?.();
    getNavCtrl()?.renderStage?.();
    getSolvePanel()?.renderSolvePanel?.();
    getStatsCtrl()?.renderStatsToggle?.();
    getStatsCtrl()?.updateStatsTable?.();
    getNavCtrl()?.regenerateScramble?.();
  }

  async function deleteCurrentSession() {
    const s = appStore.state;
    const matching = s.sessions.filter(sess => (sess.puzzle || "222") === s.currentPuzzle);
    if (matching.length <= 1) {
      showToast("You must have at least one session for this puzzle.", "warning");
      return;
    }
    const current = appStore.getActiveSession();
    const ok = await modalManager.confirmDialog({
      title: "Delete Session",
      message: `Delete session "${current.name}" and all ${current.solves?.length || 0} recorded solves?`,
      confirmLabel: "Delete Session",
      danger: true
    });
    if (!ok) return;
    recordTombstone("sessions", current.id);
    s.sessions = s.sessions.filter(sess => sess.id !== current.id);
    const remaining = s.sessions.filter(sess => (sess.puzzle || "222") === s.currentPuzzle);
    s.activeSessionId = remaining[0].id;
    appStore.saveSessions();
    switchSession(s.activeSessionId);
    showToast(`Deleted "${current.name}".`, "info", 2200);
  }

  function handleSave() {
    const name = nameInput?.value.trim() || "";
    if (!name) {
      showToast("Please enter a session name.", "warning");
      nameInput?.focus();
      return;
    }
    const s = appStore.state;
    const target = defaultTarget?.value || "full";
    const timingMode = normalizeSessionTimingMode(timingModeSelect?.value) || getDefaultTimingForTarget(target, smartCube.getStatus().connected);
    const defaultShowCube = Boolean(s.globalSolveShowCube ?? s.solveShowCube ?? true);
    const defaultInspection = Boolean(s.globalSolveInspection ?? s.solveInspection ?? true);
    const showCube = showCubeCheckbox ? showCubeCheckbox.checked : defaultShowCube;
    const inspection = inspectionCheckbox ? inspectionCheckbox.checked : defaultInspection;
    const hiddenFromDropdown = showInDropdownCheckbox ? !showInDropdownCheckbox.checked : false;
    const now = Date.now();

    if (sessionModalMode === "edit" || sessionModalMode === "rename") {
      const sess = appStore.getActiveSession();
      const hasSolves = Array.isArray(sess?.solves) && sess.solves.length > 0;
      sess.name = name;
      if (!hasSolves) {
        const prevTarget = sess.target || "full";
        const prevTiming = normalizeSessionTimingMode(sess.timingMode);
        sess.target = target;
        sess.timingMode = timingMode;
        if ((target !== prevTarget || timingMode !== prevTiming) && Number(sess.splitAt || 0) > 0) {
          sess.splitAt = now;
        }
      }
      sess.showCube = showCube;
      sess.inspection = inspection;
      sess.hiddenFromDropdown = hiddenFromDropdown;
      sess.updatedAt = now;
      sess.lastUsedAt = Math.max(Number(sess.lastUsedAt || 0), now);
    } else {
      const newId = `session-${now}`;
      s.sessions.push({
        id: newId,
        puzzle: s.currentPuzzle,
        name,
        target,
        timingMode,
        inspection,
        showCube,
        hiddenFromDropdown,
        updatedAt: now,
        lastUsedAt: now,
        solves: []
      });
      s.activeSessionId = newId;
      s.lastSolve = null;
    }

    const effectiveTarget = appStore.getActiveSession()?.target || "full";
    const activeName = appStore.getActiveSession()?.name || name;
    s.solveTarget = effectiveTarget;
    appStore.syncEffectiveSolveOptions?.();
    appStore.saveSessions();
    appStore.saveSettings();
    close();
    getNavCtrl()?.syncModeForTarget?.(effectiveTarget, { sessionName: activeName });
    populateSessionSelect();
    getNavCtrl()?.renderTrackBar?.();
    getNavCtrl()?.renderStage?.();
    getSolvePanel()?.renderSolvePanel?.();
    getStatsCtrl()?.renderStatsToggle?.();
    getStatsCtrl()?.updateStatsTable?.();
    getNavCtrl()?.regenerateScramble?.();
  }

  closeBtn?.addEventListener("click", close);
  cancelBtn?.addEventListener("click", close);
  saveBtn?.addEventListener("click", handleSave);
  nameInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSave();
    }
  });
  defaultTarget?.addEventListener("change", () => {
    if (sessionModalMode === "create" && timingModeSelect && !timingTouchedByUser) {
      timingModeSelect.value = getDefaultTimingForTarget(defaultTarget.value, smartCube.getStatus().connected);
    }
  });
  timingModeSelect?.addEventListener("change", () => {
    timingTouchedByUser = true;
  });
  if (typeof document !== "undefined") {
    document.getElementById("useManualTimerBtn")?.addEventListener("click", () => {
      const { session } = appStore.selectOrCreateSessionForTarget(appStore.state.solveTarget, "timer");
      switchSession(session.id);
    });
  }
  solveSessionSelect?.addEventListener("change", () => switchSession(solveSessionSelect.value));
  newSessionBtn?.addEventListener("click", () => open("create"));
  renameSessionBtn?.addEventListener("click", () => open("edit"));
  deleteSessionBtn?.addEventListener("click", () => void deleteCurrentSession());

  return {
    open,
    close,
    populateSessionSelect,
    switchSession,
    deleteCurrentSession
  };
}
