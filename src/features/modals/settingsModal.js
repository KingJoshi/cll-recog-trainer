// Unified Settings Modal (Theme, Orientation/AUF/Hint toggles, 2x2 Layer & 3x3 Cross Faces, Color Palette, Bluetooth reset)

import {
  DEFAULT_CUBE_COLORS,
  CUBE_COLORS,
  setCustomCubeColors,
  applyCubeColorsToCss,
  clearSvgCache,
  applyColorsTo3DCube
} from '../../caseVisualizer.js';
import { PUZZLES, CUSTOM_EVENT_SCRAMBLE_LABELS, getSolveTargetsForPuzzle, getSolveTargetLabel } from '../../data/algRegistry.js';
import { sanitizeHexColor, isTimerViewMode, DEFAULT_VISIBLE_EVENTS, ALL_BUILTIN_EVENT_IDS, isBetaPuzzle, isExperimentalEnabled, isTrackEnabled, isPuzzleEnabled, sanitizePostSolveCooldownSec } from '../../state/appStore.js';
import { sanitizeTurnMetric, sanitizeDoubleTurnDelayMs } from '../../services/solveStats.js';
import { collectDeletableEmptySessions, getDropdownSessionsForPuzzle, getSessionLastUsedAt, mergeMultipleSessions, planSessionSplitByTarget } from '../../state/sessionStore.js';
import { recordTombstone } from '../../services/syncStorage.js';
import {
  DEFAULT_THEME_COLORS,
  THEME_COLOR_FIELDS,
  THEME_COLOR_PRESETS,
  sanitizeThemeHex,
  sanitizeThemeColors
} from '../../services/themeColors.js';
import { escapeHtml, formatSolveDate } from '../../services/htmlUtils.js';
import { ALL_SOLVER_FACES } from '../solve/solverWidgetsView.js';
import { ALL_BOTTOM_FACES } from '../../services/scrambleService.js';
import { renderBottomLayerPickerHtml, bindBottomLayerPickerEvents } from '../../ui/bottomLayerPicker.js';
import { showToast } from '../../ui/toastService.js';
import {
  isIndexedDbAvailable,
  getStorageEstimate,
  requestPersistentStorage,
  formatBytes
} from '../../state/indexedDbStore.js';

const COLOR_CONFIG = [
  { key: "yellow", label: "Yellow (Top)" },
  { key: "white",  label: "White (Bottom)" },
  { key: "green",  label: "Green (Front)" },
  { key: "blue",   label: "Blue (Back)" },
  { key: "red",    label: "Red (Right)" },
  { key: "orange", label: "Orange (Left)" },
  { key: "slate",  label: "Neutral Slate (OLL/Mask)" }
];

const COLOR_PRESETS = {
  bright: { ...DEFAULT_CUBE_COLORS },
  fluro: {
    white:  "#ffffff",
    yellow: "#ffea00",
    green:  "#00ff66",
    blue:   "#0070f3",
    red:    "#ff1744",
    orange: "#ff6600",
    slate:  "#374151"
  },
  matte: {
    white:  "#ffffff",
    yellow: "#ffd500",
    green:  "#009b48",
    blue:   "#0046ad",
    red:    "#b71234",
    orange: "#ff5800",
    slate:  "#374151"
  }
};

export function renderSessionsManagerListHtml({
  sessions = [],
  activeSessionId = "",
  puzzleFilter = "all"
} = {}) {
  const all = Array.isArray(sessions) ? sessions : [];
  const filtered = puzzleFilter && puzzleFilter !== "all"
    ? all.filter(s => s && (s.puzzle || "222") === puzzleFilter)
    : all.filter(Boolean);

  if (filtered.length === 0) {
    return `<div class="settings-custom-events-empty">No sessions for this puzzle filter yet. Click <strong>+ New Session</strong> to create one.</div>`;
  }

  const origIdx = new Map(filtered.map((s, i) => [s, i]));
  const ordered = [...filtered].sort((a, b) => {
    const diff = getSessionLastUsedAt(b) - getSessionLastUsedAt(a);
    if (diff !== 0) return diff;
    if (a.id === activeSessionId && b.id !== activeSessionId) return -1;
    if (b.id === activeSessionId && a.id !== activeSessionId) return 1;
    return (origIdx.get(a) ?? 0) - (origIdx.get(b) ?? 0);
  });

  return ordered.map(sess => {
    const pid = sess.puzzle || "222";
    const puzzleName = PUZZLES[pid]?.shortName || pid;
    const targetName = getSolveTargetLabel(pid, sess.target || "full");
    const solveCount = Array.isArray(sess.solves) ? sess.solves.length : 0;
    const isActive = sess.id === activeSessionId;
    const isVisible = !sess.hiddenFromDropdown;
    const lastUsedTs = getSessionLastUsedAt(sess);
    const lastUsedStr = lastUsedTs > 0 ? formatSolveDate(lastUsedTs) : "Unused";
    const samePuzzleCount = all.filter(x => x && (x.puzzle || "222") === pid).length;
    const isMixed = planSessionSplitByTarget(all, sess.id).canSplit;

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
            ${isMixed ? '<span class="badge badge-subtle" title="Contains solves from multiple targets or puzzles">Mixed</span>' : ""}
          </div>
          <div class="settings-session-badges">
            <span class="settings-custom-event-badge">${escapeHtml(puzzleName)}</span>
            <span class="settings-custom-event-badge">${escapeHtml(targetName)}</span>
            <span class="settings-custom-event-badge">${solveCount} solve${solveCount === 1 ? "" : "s"}</span>
            <span class="settings-session-opts-meta">${sess.showCube !== false ? "3D" : "No 3D"} &middot; ${sess.inspection !== false ? "Insp" : "No Insp"} &middot; ${escapeHtml(lastUsedStr)}</span>
          </div>
        </div>
        <div class="settings-session-actions">
          <button type="button" class="btn btn-xs" data-session-select-id="${escapeHtml(sess.id)}" ${isActive ? "disabled" : ""}>${isActive ? "Active" : "Select"}</button>
          ${isMixed ? `<button type="button" class="btn btn-xs" data-session-split-id="${escapeHtml(sess.id)}" title="Split mixed solves into dedicated sessions per puzzle/target">Split</button>` : ""}
          <button type="button" class="btn btn-xs" data-session-edit-id="${escapeHtml(sess.id)}">Edit</button>
          <button type="button" class="btn btn-xs btn-danger" data-session-delete-id="${escapeHtml(sess.id)}" ${samePuzzleCount <= 1 ? 'disabled title="At least one session is required per puzzle"' : ""} aria-label="Delete ${escapeHtml(sess.name || "session")}">&times;</button>
        </div>
      </div>
    `;
  }).join("");
}

export function createSettingsModalController({
  appStore,
  modalManager,
  cubeStage,
  solverWidgets,
  getStudyView = () => null,
  getPracticeView = () => null,
  getNavCtrl = () => null,
  getSmartCubeCtrl = () => null,
  getCloudSyncCtrl = () => null,
  getSessionModal = () => null,
  getSolvePanel = () => null,
  getStatsCtrl = () => null,
  onOpenWizard = null,
  onOpenShortcuts = null,
  onTooltipsChange = null
} = {}) {
  const modal = typeof document !== "undefined" ? document.getElementById("settingsModal") : null;
  const settingsBtn = typeof document !== "undefined" ? document.getElementById("settingsBtn") : null;
  const closeBtn = typeof document !== "undefined" ? document.getElementById("settingsModalCloseBtn") : null;
  const doneBtn = typeof document !== "undefined" ? document.getElementById("settingsDoneBtn") : null;
  const colorPickerGrid = typeof document !== "undefined" ? document.getElementById("colorPickerGrid") : null;
  const lightThemeColorGrid = typeof document !== "undefined" ? document.getElementById("lightThemeColorGrid") : null;
  const darkThemeColorGrid = typeof document !== "undefined" ? document.getElementById("darkThemeColorGrid") : null;
  const bldColorGrid = typeof document !== "undefined" ? document.getElementById("bldColorGrid") : null;
  const resetColorsBtn = typeof document !== "undefined" ? document.getElementById("resetColorsBtn") : null;
  const resetLightThemeBtn = typeof document !== "undefined" ? document.getElementById("resetLightThemeBtn") : null;
  const resetDarkThemeBtn = typeof document !== "undefined" ? document.getElementById("resetDarkThemeBtn") : null;
  const resetBldColorsBtn = typeof document !== "undefined" ? document.getElementById("resetBldColorsBtn") : null;
  const previewLightThemeBtn = typeof document !== "undefined" ? document.getElementById("previewLightThemeBtn") : null;
  const previewDarkThemeBtn = typeof document !== "undefined" ? document.getElementById("previewDarkThemeBtn") : null;
  const openWizardBtn = typeof document !== "undefined" ? document.getElementById("settingsOpenWizardBtn") : null;
  const openShortcutsBtn = typeof document !== "undefined" ? document.getElementById("settingsOpenShortcutsBtn") : null;

  const settingsExperimentalList = typeof document !== "undefined" ? document.getElementById("settingsExperimentalList") : null;
  const settingsExpCheckAllBtn = typeof document !== "undefined" ? document.getElementById("settingsExpCheckAllBtn") : null;
  const settingsExpRemoveAllBtn = typeof document !== "undefined" ? document.getElementById("settingsExpRemoveAllBtn") : null;
  const settingsEventsBetaNotice = typeof document !== "undefined" ? document.getElementById("settingsEventsBetaNotice") : null;
  const settingsCustomEventsSection = typeof document !== "undefined" ? document.getElementById("settingsCustomEventsSection") : null;
  const settingsShowTooltips = typeof document !== "undefined" ? document.getElementById("settingsShowTooltips") : null;
  const settingsStatsModeNoneBtn = typeof document !== "undefined" ? document.getElementById("settingsStatsModeNoneBtn") : null;
  const settingsStatsModeBasicBtn = typeof document !== "undefined" ? document.getElementById("settingsStatsModeBasicBtn") : null;
  const settingsStatsModeAdvancedBtn = typeof document !== "undefined" ? document.getElementById("settingsStatsModeAdvancedBtn") : null;
  const settingsStatsVisAlwaysBtn = typeof document !== "undefined" ? document.getElementById("settingsStatsVisAlwaysBtn") : null;
  const settingsStatsVisSolveBtn = typeof document !== "undefined" ? document.getElementById("settingsStatsVisSolveBtn") : null;
  const settingsStatsVisHiddenBtn = typeof document !== "undefined" ? document.getElementById("settingsStatsVisHiddenBtn") : null;
  const settingsOllModeFullBtn = typeof document !== "undefined" ? document.getElementById("settingsOllModeFullBtn") : null;
  const settingsOllMode2LookBtn = typeof document !== "undefined" ? document.getElementById("settingsOllMode2LookBtn") : null;
  const settingsPllModeFullBtn = typeof document !== "undefined" ? document.getElementById("settingsPllModeFullBtn") : null;
  const settingsPllMode2LookBtn = typeof document !== "undefined" ? document.getElementById("settingsPllMode2LookBtn") : null;
  const settings222MethodBtns = typeof document !== "undefined" ? document.querySelectorAll("[data-settings-222-method]") : [];
  const settingsFocusMode = typeof document !== "undefined" ? document.getElementById("settingsFocusMode") : null;
  const settingsDesktopMultiPane = typeof document !== "undefined" ? document.getElementById("settingsDesktopMultiPane") : null;
  const settingsShowLayerWidget = typeof document !== "undefined" ? document.getElementById("settingsShowLayerWidget") : null;
  const settingsShowCrossWidget = typeof document !== "undefined" ? document.getElementById("settingsShowCrossWidget") : null;
  const settingsSolveShowCube = typeof document !== "undefined" ? document.getElementById("settingsSolveShowCube") : null;
  const settingsSolveInspection = typeof document !== "undefined" ? document.getElementById("settingsSolveInspection") : null;
  const settingsAllowSessionOverrides = typeof document !== "undefined" ? document.getElementById("settingsAllowSessionOverrides") : null;
  const settingsSolveScopeHint = typeof document !== "undefined" ? document.getElementById("settingsSolveScopeHint") : null;
  const settingsInspectionAudioBtns = typeof document !== "undefined" ? document.querySelectorAll("[data-inspection-audio]") : [];
  const settingsPostSolveCooldownBtns = typeof document !== "undefined" ? document.querySelectorAll("[data-post-solve-cooldown]") : [];
  const settingsTurnMetricBtns = typeof document !== "undefined" ? document.querySelectorAll("[data-turn-metric]") : [];
  const settingsDoubleTurnDelayRow = typeof document !== "undefined" ? document.getElementById("settingsDoubleTurnDelayRow") : null;
  const settingsDoubleTurnDelayBtns = typeof document !== "undefined" ? document.querySelectorAll("[data-double-turn-delay]") : [];
  const settingsShowFreeFaceTurns = typeof document !== "undefined" ? document.getElementById("settingsShowFreeFaceTurns") : null;
  const settingsDarkTheme = typeof document !== "undefined" ? document.getElementById("settingsDarkTheme") : null;
  const settingsAlwaysWhiteBottom = typeof document !== "undefined" ? document.getElementById("settingsAlwaysWhiteBottom") : null;
  const settingsTrainingBottomPicker = typeof document !== "undefined" ? document.getElementById("settingsTrainingBottomPicker") : null;
  const settingsAllowAUF = typeof document !== "undefined" ? document.getElementById("settingsAllowAUF") : null;
  const settingsShowReflection = typeof document !== "undefined" ? document.getElementById("settingsShowReflection") : null;
  const settingsPauseAlertEnabled = typeof document !== "undefined" ? document.getElementById("settingsPauseAlertEnabled") : null;
  const settingsMetronomeEnabled = typeof document !== "undefined" ? document.getElementById("settingsMetronomeEnabled") : null;
  const settingsMetronomeBpm = typeof document !== "undefined" ? document.getElementById("settingsMetronomeBpm") : null;
  const settingsMetronomeBpmLabel = typeof document !== "undefined" ? document.getElementById("settingsMetronomeBpmLabel") : null;
  const settingsEventsGrid = typeof document !== "undefined" ? document.getElementById("settingsEventsGrid") : null;
  const settingsEventsCoreBtn = typeof document !== "undefined" ? document.getElementById("settingsEventsCoreBtn") : null;
  const settingsEventsAllBtn = typeof document !== "undefined" ? document.getElementById("settingsEventsAllBtn") : null;
  const settingsCustomEventName = typeof document !== "undefined" ? document.getElementById("settingsCustomEventName") : null;
  const settingsCustomEventScramble = typeof document !== "undefined" ? document.getElementById("settingsCustomEventScramble") : null;
  const settingsAddCustomEventBtn = typeof document !== "undefined" ? document.getElementById("settingsAddCustomEventBtn") : null;
  const settingsCustomEventsList = typeof document !== "undefined" ? document.getElementById("settingsCustomEventsList") : null;
  const settingsSessionsPuzzleFilter = typeof document !== "undefined" ? document.getElementById("settingsSessionsPuzzleFilter") : null;
  const settingsSessionsCountHint = typeof document !== "undefined" ? document.getElementById("settingsSessionsCountHint") : null;
  const settingsSessionsList = typeof document !== "undefined" ? document.getElementById("settingsSessionsList") : null;
  const settingsNewSessionBtn = typeof document !== "undefined" ? document.getElementById("settingsNewSessionBtn") : null;
  const settingsSessionsMergeBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsMergeBtn") : null;
  const settingsSessionsShowAllBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsShowAllBtn") : null;
  const settingsSessionsHideEmptyBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsHideEmptyBtn") : null;
  const settingsSessionsDeleteEmptyBtn = typeof document !== "undefined" ? document.getElementById("settingsSessionsDeleteEmptyBtn") : null;
  const settingsSessionEditor = typeof document !== "undefined" ? document.getElementById("settingsSessionEditor") : null;
  const settingsSessionEditorTitle = typeof document !== "undefined" ? document.getElementById("settingsSessionEditorTitle") : null;
  const settingsSessionNameInput = typeof document !== "undefined" ? document.getElementById("settingsSessionNameInput") : null;
  const settingsSessionPuzzleSelect = typeof document !== "undefined" ? document.getElementById("settingsSessionPuzzleSelect") : null;
  const settingsSessionTargetSelect = typeof document !== "undefined" ? document.getElementById("settingsSessionTargetSelect") : null;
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
  const settingsStorageStatus = typeof document !== "undefined" ? document.getElementById("settingsStorageStatus") : null;
  const settingsRequestPersistBtn = typeof document !== "undefined" ? document.getElementById("settingsRequestPersistBtn") : null;
  const settingsNavBtns = typeof document !== "undefined" ? Array.from(document.querySelectorAll("[data-settings-tab]")) : [];
  const settingsTabPanels = typeof document !== "undefined" ? Array.from(document.querySelectorAll("[data-settings-panel]")) : [];
  const colorSubtabBtns = typeof document !== "undefined" ? Array.from(document.querySelectorAll("[data-color-subtab]")) : [];
  const colorWidgets = typeof document !== "undefined" ? Array.from(document.querySelectorAll("[data-color-widget]")) : [];
  let activeTab = "general";
  let activeColorSubtab = appStore?.state?.darkMode ? "dark" : "light";
  let editingSessionId = null;
  let sessionFilterValue = "";
  const mergeSelectedSourceIds = new Set();

  function setActiveColorSubtab(subtabId = "light") {
    const valid = ["light", "dark", "cube", "bld"];
    activeColorSubtab = valid.includes(subtabId) ? subtabId : "light";
    colorSubtabBtns.forEach(btn => {
      const active = btn.dataset.colorSubtab === activeColorSubtab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    colorWidgets.forEach(widget => {
      widget.hidden = widget.dataset.colorWidget !== activeColorSubtab;
    });
  }

  function setActiveTab(tabId = "general") {
    activeTab = tabId || "general";
    settingsNavBtns.forEach(btn => {
      const active = btn.dataset.settingsTab === activeTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    settingsTabPanels.forEach(panel => {
      panel.hidden = panel.dataset.settingsPanel !== activeTab;
    });
    if (activeTab === "colors") {
      setActiveColorSubtab(activeColorSubtab);
    } else if (activeTab === "sessions") {
      renderSessionsManager({ resetFilterToCurrent: !sessionFilterValue });
    } else if (activeTab === "devices") {
      getSmartCubeCtrl()?.syncExperimentalDevicesUI?.();
      getSmartCubeCtrl()?.updateBluetoothUI?.();
    } else if (activeTab === "sync") {
      void refreshStorageStatus();
    }
  }

  async function refreshStorageStatus() {
    if (!settingsStorageStatus && !settingsRequestPersistBtn) return;
    const est = await getStorageEstimate();
    const idbOn = isIndexedDbAvailable();
    const parts = [idbOn ? "IndexedDB active" : "localStorage fallback"];
    if (est.supported && est.quota > 0) {
      parts.push(`${formatBytes(est.usage)} used of ${formatBytes(est.quota)}`);
    }
    if (est.localStorageBytes > 0) {
      parts.push(`localStorage: ${formatBytes(est.localStorageBytes)}`);
    }
    if (typeof navigator !== "undefined" && navigator.storage?.persisted) {
      parts.push(est.persisted ? "Persistent" : "Temporary");
    }
    if (settingsStorageStatus) {
      settingsStorageStatus.textContent = parts.join(" · ");
    }
    if (settingsRequestPersistBtn) {
      const canRequestPersist = idbOn && typeof navigator !== "undefined" && Boolean(navigator.storage?.persist) && !est.persisted;
      settingsRequestPersistBtn.hidden = !canRequestPersist;
    }
  }
  const settingsOhHandLeftBtn = typeof document !== "undefined" ? document.getElementById("settingsOhHandLeftBtn") : null;
  const settingsOhHandRightBtn = typeof document !== "undefined" ? document.getElementById("settingsOhHandRightBtn") : null;
  const settingsOhTableOnBtn = typeof document !== "undefined" ? document.getElementById("settingsOhTableOnBtn") : null;
  const settingsOhTableOffBtn = typeof document !== "undefined" ? document.getElementById("settingsOhTableOffBtn") : null;
  const settingsSpeedBtns = typeof document !== "undefined" ? Array.from(document.querySelectorAll(".settings-speed-btn[data-settings-speed]")) : [];

  function setPickingColor(isPicking) {
    if (!modal) return;
    modal.classList.toggle("picking-color", Boolean(isPicking));
  }

  function renderToggles() {
    const s = appStore.state;
    if (typeof document !== "undefined") {
      document.getElementById("toggleDarkMode")?.setAttribute("aria-pressed", String(s.darkMode));
      document.getElementById("toggleAlwaysWhiteBottom")?.setAttribute("aria-pressed", String(s.alwaysWhiteBottom));
      document.getElementById("toggleAllowAUF")?.setAttribute("aria-pressed", String(s.allowAUF));
      document.getElementById("toggleShowReflection")?.setAttribute("aria-pressed", String(s.showReflection));
    }
    if (settingsShowTooltips) settingsShowTooltips.checked = Boolean(s.showTooltips);
    const statsMode = s.statsDisplayMode || (s.showStatsPanel === false ? "none" : (s.advancedMode ? "advanced" : "basic"));
    if (settingsStatsModeNoneBtn) {
      const isNone = statsMode === "none";
      settingsStatsModeNoneBtn.classList.toggle("active", isNone);
      settingsStatsModeNoneBtn.setAttribute("aria-pressed", String(isNone));
    }
    if (settingsStatsModeBasicBtn) {
      const isBasic = statsMode === "basic";
      settingsStatsModeBasicBtn.classList.toggle("active", isBasic);
      settingsStatsModeBasicBtn.setAttribute("aria-pressed", String(isBasic));
    }
    if (settingsStatsModeAdvancedBtn) {
      const isAdv = statsMode === "advanced";
      settingsStatsModeAdvancedBtn.classList.toggle("active", isAdv);
      settingsStatsModeAdvancedBtn.setAttribute("aria-pressed", String(isAdv));
    }
    const panelVis = s.statsPanelVisibility || (s.showStatsPanel === false ? "hidden" : "always");
    if (settingsStatsVisAlwaysBtn) {
      const active = panelVis === "always";
      settingsStatsVisAlwaysBtn.classList.toggle("active", active);
      settingsStatsVisAlwaysBtn.setAttribute("aria-pressed", String(active));
    }
    if (settingsStatsVisSolveBtn) {
      const active = panelVis === "solve-only";
      settingsStatsVisSolveBtn.classList.toggle("active", active);
      settingsStatsVisSolveBtn.setAttribute("aria-pressed", String(active));
    }
    if (settingsStatsVisHiddenBtn) {
      const active = panelVis === "hidden";
      settingsStatsVisHiddenBtn.classList.toggle("active", active);
      settingsStatsVisHiddenBtn.setAttribute("aria-pressed", String(active));
    }
    const ollMode = s.ollMode || (s.llAnalyticsMode === "2look" ? "2look" : "full");
    const is2LookOll = ollMode === "2look";
    if (settingsOllModeFullBtn) {
      settingsOllModeFullBtn.classList.toggle("active", !is2LookOll);
      settingsOllModeFullBtn.setAttribute("aria-pressed", String(!is2LookOll));
    }
    if (settingsOllMode2LookBtn) {
      settingsOllMode2LookBtn.classList.toggle("active", is2LookOll);
      settingsOllMode2LookBtn.setAttribute("aria-pressed", String(is2LookOll));
    }
    const pllMode = s.pllMode || (s.llAnalyticsMode === "2look" ? "2look" : "full");
    const is2LookPll = pllMode === "2look";
    if (settingsPllModeFullBtn) {
      settingsPllModeFullBtn.classList.toggle("active", !is2LookPll);
      settingsPllModeFullBtn.setAttribute("aria-pressed", String(!is2LookPll));
    }
    if (settingsPllMode2LookBtn) {
      settingsPllMode2LookBtn.classList.toggle("active", is2LookPll);
      settingsPllMode2LookBtn.setAttribute("aria-pressed", String(is2LookPll));
    }
    const twoByTwoMethod = ["cll", "auto", "ortega"].includes(s.twoByTwoMethod) ? s.twoByTwoMethod : "cll";
    settings222MethodBtns.forEach(btn => {
      const isMatch = btn.getAttribute("data-settings-222-method") === twoByTwoMethod;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-pressed", String(isMatch));
    });
    if (settingsFocusMode) settingsFocusMode.checked = Boolean(s.focusMode);
    if (settingsDesktopMultiPane) settingsDesktopMultiPane.checked = s.desktopMultiPane !== false;
    settingsExperimentalList?.querySelectorAll("input[data-experimental-feature]").forEach(cb => {
      const fid = cb.dataset.experimentalFeature;
      cb.checked = isExperimentalEnabled(s, fid);
    });
    if (settingsShowLayerWidget) settingsShowLayerWidget.checked = s.showLayerSolutionsWidget !== false;
    if (settingsShowCrossWidget) settingsShowCrossWidget.checked = s.showCrossSolutionsWidget !== false;
    if (settingsSolveShowCube) settingsSolveShowCube.checked = Boolean(s.solveShowCube);
    if (settingsSolveInspection) settingsSolveInspection.checked = Boolean(s.solveInspection);
    if (settingsAllowSessionOverrides) settingsAllowSessionOverrides.checked = Boolean(s.allowSessionOverrides);
    if (settingsSolveScopeHint) {
      const sessName = appStore.getActiveSession?.()?.name || "Current Session";
      settingsSolveScopeHint.textContent = s.allowSessionOverrides
        ? `Per-session mode active — toggles above apply to "${sessName}".`
        : "Global mode — 3D Cube & Inspection apply across all Solve sessions and Timed Drills.";
    }
    const inspectionAudioMode = s.inspectionAudioMode || "voice";
    settingsInspectionAudioBtns.forEach(btn => {
      const isMatch = btn.dataset.inspectionAudio === inspectionAudioMode;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-pressed", String(isMatch));
    });
    const cooldownSec = sanitizePostSolveCooldownSec(s.postSolveCooldownSec);
    settingsPostSolveCooldownBtns.forEach(btn => {
      const isMatch = Number(btn.dataset.postSolveCooldown) === cooldownSec;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-pressed", String(isMatch));
    });
    const turnMetric = sanitizeTurnMetric(s.turnMetric);
    settingsTurnMetricBtns.forEach(btn => {
      const isMatch = btn.dataset.turnMetric === turnMetric;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-pressed", String(isMatch));
    });
    const doubleTurnDelayMs = sanitizeDoubleTurnDelayMs(s.doubleTurnDelayMs);
    if (settingsDoubleTurnDelayRow) settingsDoubleTurnDelayRow.hidden = turnMetric !== "htm";
    settingsDoubleTurnDelayBtns.forEach(btn => {
      const isMatch = Number(btn.dataset.doubleTurnDelay) === doubleTurnDelayMs;
      btn.classList.toggle("active", isMatch);
      btn.setAttribute("aria-pressed", String(isMatch));
    });
    if (settingsShowFreeFaceTurns) settingsShowFreeFaceTurns.checked = Boolean(s.showFreeFaceTurns);
    if (settingsDarkTheme) settingsDarkTheme.checked = s.darkMode;
    if (settingsAlwaysWhiteBottom) settingsAlwaysWhiteBottom.checked = s.alwaysWhiteBottom;
    if (settingsTrainingBottomPicker) {
      settingsTrainingBottomPicker.innerHTML = renderBottomLayerPickerHtml(s.trainingBottomFaces || ["white"], { label: "Drill bottom colors:" });
      bindBottomLayerPickerEvents(
        settingsTrainingBottomPicker,
        () => appStore.state.trainingBottomFaces || ["white"],
        (nextFaces) => appStore.setTrainingBottomFaces?.(nextFaces)
      );
    }
    if (settingsAllowAUF) settingsAllowAUF.checked = s.allowAUF;
    if (settingsShowReflection) settingsShowReflection.checked = s.showReflection;
    if (settingsPauseAlertEnabled) settingsPauseAlertEnabled.checked = Boolean(s.pauseAlertEnabled);
    if (settingsMetronomeEnabled) settingsMetronomeEnabled.checked = Boolean(s.metronomeEnabled);
    const bpm = Number(s.metronomeBpm) || 180;
    if (settingsMetronomeBpm) settingsMetronomeBpm.value = String(bpm);
    if (settingsMetronomeBpmLabel) {
      settingsMetronomeBpmLabel.textContent = `${bpm} BPM (${(bpm / 60).toFixed(1)} TPS)`;
    }
    if (typeof document !== "undefined") {
      const quickSetupOn = isExperimentalEnabled(s, "quickSetup");
      const metronomeOn = isExperimentalEnabled(s, "metronome");
      const ohSettingsOn = isExperimentalEnabled(s, "ohSettings");
      const cstimerImportOn = isExperimentalEnabled(s, "cstimerImport");
      const cubeastImportOn = isExperimentalEnabled(s, "cubeastImport");
      if (openWizardBtn) openWizardBtn.hidden = !quickSetupOn;
      const quickTitle = document.getElementById("settingsQuickSetupTitle");
      if (quickTitle) {
        quickTitle.innerHTML = quickSetupOn
          ? '🧭 Quick Setup<sup class="beta-sup" aria-label="Experimental">β</sup> &amp; Hotkeys'
          : '⌨️ Keyboard Shortcuts';
      }
      const metroSec = document.getElementById("settingsMetronomeSection");
      if (metroSec) metroSec.hidden = !metronomeOn;
      const ohSec = document.getElementById("settingsOhSection");
      if (ohSec) ohSec.hidden = !ohSettingsOn;
      const csTimerSec = document.getElementById("settingsCsTimerImportSection");
      if (csTimerSec) csTimerSec.hidden = !cstimerImportOn;
      const cubeastSec = document.getElementById("settingsCubeastImportSection");
      if (cubeastSec) cubeastSec.hidden = !cubeastImportOn;
    }
    renderEventsGrid();
    const isRight = s.ohHand === "right";
    if (settingsOhHandLeftBtn) {
      settingsOhHandLeftBtn.classList.toggle("active", !isRight);
      settingsOhHandLeftBtn.setAttribute("aria-pressed", String(!isRight));
    }
    if (settingsOhHandRightBtn) {
      settingsOhHandRightBtn.classList.toggle("active", isRight);
      settingsOhHandRightBtn.setAttribute("aria-pressed", String(isRight));
    }
    const useTable = s.ohTableAbuse !== false;
    if (settingsOhTableOnBtn) {
      settingsOhTableOnBtn.classList.toggle("active", useTable);
      settingsOhTableOnBtn.setAttribute("aria-pressed", String(useTable));
    }
    if (settingsOhTableOffBtn) {
      settingsOhTableOffBtn.classList.toggle("active", !useTable);
      settingsOhTableOffBtn.setAttribute("aria-pressed", String(!useTable));
    }
    const activeSpeed = Number(s.simSpeed ?? 1);
    settingsSpeedBtns.forEach(btn => {
      const match = parseFloat(btn.dataset.settingsSpeed) === activeSpeed;
      btn.classList.toggle("active", match);
      btn.setAttribute("aria-pressed", String(match));
    });
    syncThemePreviewButtons();
  }

  let saveDebounceTimer = null;
  let saveDirty = false;
  let refreshRafId = null;

  function scheduleSaveSettings() {
    saveDirty = true;
    if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
    saveDebounceTimer = setTimeout(() => {
      saveDebounceTimer = null;
      if (saveDirty) {
        saveDirty = false;
        appStore.saveSettings();
      }
    }, 180);
  }

  function flushSaveSettings({ force = false } = {}) {
    if (saveDebounceTimer) {
      clearTimeout(saveDebounceTimer);
      saveDebounceTimer = null;
    }
    if (saveDirty || force) {
      saveDirty = false;
      appStore.saveSettings();
    }
  }

  function refreshActiveViews() {
    if (refreshRafId != null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(refreshRafId);
      refreshRafId = null;
    }
    clearSvgCache();
    applyColorsTo3DCube(cubeStage?.getDisplay?.());
    const sv = getStudyView();
    if (sv?.activeDisplay3d) {
      applyColorsTo3DCube(sv.activeDisplay3d);
    }
    if (appStore.state.mode === "study") sv?.render?.();
    else if (appStore.state.mode === "practice" && !isTimerViewMode(appStore.state)) getPracticeView()?.render?.();
  }

  function scheduleRefreshActiveViews() {
    if (typeof requestAnimationFrame !== "function") {
      refreshActiveViews();
      return;
    }
    if (refreshRafId != null) return;
    refreshRafId = requestAnimationFrame(() => {
      refreshRafId = null;
      refreshActiveViews();
    });
  }

  function syncThemePreviewButtons() {
    const isDark = Boolean(appStore?.state?.darkMode);
    if (previewLightThemeBtn) {
      previewLightThemeBtn.classList.toggle("is-active", !isDark);
      previewLightThemeBtn.setAttribute("aria-pressed", String(!isDark));
      previewLightThemeBtn.textContent = !isDark ? "Active Theme" : "Switch to Light";
    }
    if (previewDarkThemeBtn) {
      previewDarkThemeBtn.classList.toggle("is-active", isDark);
      previewDarkThemeBtn.setAttribute("aria-pressed", String(isDark));
      previewDarkThemeBtn.textContent = isDark ? "Active Theme" : "Switch to Dark";
    }
  }

  function paletteMatches(currentMap, targetMap) {
    if (!currentMap || !targetMap) return false;
    return Object.entries(targetMap).every(([k, v]) => sanitizeThemeHex(currentMap[k]) === sanitizeThemeHex(v));
  }

  function syncColorPresetStates() {
    if (typeof document === "undefined") return;
    document.querySelectorAll("[data-preset]").forEach(btn => {
      const preset = COLOR_PRESETS[btn.dataset.preset];
      const match = paletteMatches(CUBE_COLORS, preset);
      btn.classList.toggle("active", match);
      btn.setAttribute("aria-pressed", String(match));
    });
    const currentTheme = sanitizeThemeColors(appStore?.state?.themeColors);
    document.querySelectorAll("[data-theme-preset]").forEach(btn => {
      const [section, presetKey] = String(btn.dataset.themePreset || "").split(":");
      const preset = THEME_COLOR_PRESETS[section]?.[presetKey];
      const match = paletteMatches(currentTheme[section], preset);
      btn.classList.toggle("active", match);
      btn.setAttribute("aria-pressed", String(match));
    });
  }

  function renderColorWidgetGrid(gridEl, fields, getHex, onLiveChange, { refreshViews = false } = {}) {
    if (!gridEl) return;
    gridEl.innerHTML = fields.map(item => {
      const val = sanitizeThemeHex(getHex(item.key)) || "#ffffff";
      return `
        <div class="color-picker-row" data-color-key="${item.key}">
          <span class="color-picker-swatch" style="background: ${val};" data-swatch="${item.key}"></span>
          <span class="color-picker-label">${escapeHtml(item.label)}</span>
          <input type="color" class="color-picker-input-native" value="${val}" data-native-key="${item.key}" aria-label="Pick ${escapeHtml(item.label)}">
          <input type="text" class="color-picker-input-hex" value="${val.toUpperCase()}" maxlength="7" data-hex-key="${item.key}" aria-label="Hex for ${escapeHtml(item.label)}">
        </div>
      `;
    }).join("");

    gridEl.querySelectorAll(".color-picker-row").forEach(row => {
      const key = row.dataset.colorKey;
      const nativeInput = row.querySelector(".color-picker-input-native");
      const hexInput = row.querySelector(".color-picker-input-hex");
      const swatch = row.querySelector(".color-picker-swatch");

      const applyColor = (rawHex, { commit = false } = {}) => {
        const clean = sanitizeThemeHex(rawHex);
        if (!clean) return false;
        onLiveChange(key, clean);
        if (swatch) swatch.style.background = clean;
        if (nativeInput) nativeInput.value = clean;
        if (hexInput && document.activeElement !== hexInput) {
          hexInput.value = clean.toUpperCase();
        }
        syncColorPresetStates();
        if (commit) {
          if (hexInput) hexInput.value = clean.toUpperCase();
          flushSaveSettings({ force: true });
          if (refreshViews) refreshActiveViews();
        } else {
          scheduleSaveSettings();
          if (refreshViews) scheduleRefreshActiveViews();
        }
        return true;
      };

      swatch?.addEventListener("click", () => {
        setPickingColor(true);
        if (typeof nativeInput?.showPicker === "function") {
          try { nativeInput.showPicker(); return; } catch {}
        }
        nativeInput?.click();
      });

      const scheduleBlurClose = () => {
        setTimeout(() => {
          const active = document.activeElement;
          if (active !== nativeInput && active !== hexInput) setPickingColor(false);
        }, 120);
      };

      if (nativeInput) {
        nativeInput.addEventListener("focus", () => setPickingColor(true));
        nativeInput.addEventListener("click", () => setPickingColor(true));
        nativeInput.addEventListener("input", (e) => { setPickingColor(true); applyColor(e.target.value, { commit: false }); });
        nativeInput.addEventListener("change", (e) => { applyColor(e.target.value, { commit: true }); setPickingColor(false); });
        nativeInput.addEventListener("cancel", () => setPickingColor(false));
        nativeInput.addEventListener("close", () => setPickingColor(false));
        nativeInput.addEventListener("blur", scheduleBlurClose);
      }

      if (hexInput) {
        hexInput.addEventListener("focus", () => { setPickingColor(true); hexInput.select(); });
        hexInput.addEventListener("input", (e) => {
          let val = e.target.value.trim();
          if (!val.startsWith("#") && /^[0-9A-Fa-f]{3}([0-9A-Fa-f]{3})?$/.test(val)) val = "#" + val;
          if (sanitizeThemeHex(val)) applyColor(val, { commit: false });
        });
        hexInput.addEventListener("change", (e) => {
          let val = e.target.value.trim();
          if (!val.startsWith("#")) val = "#" + val;
          if (!applyColor(val, { commit: true })) {
            const fallback = sanitizeThemeHex(getHex(key)) || "#ffffff";
            hexInput.value = fallback.toUpperCase();
          }
          setPickingColor(false);
        });
        hexInput.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === "Escape") hexInput.blur();
        });
        hexInput.addEventListener("blur", scheduleBlurClose);
      }
    });
  }

  function renderThemeSectionWidget(section, gridEl) {
    const fields = THEME_COLOR_FIELDS[section];
    if (!gridEl || !fields) return;
    renderColorWidgetGrid(
      gridEl,
      fields,
      (key) => appStore?.state?.themeColors?.[section]?.[key] || DEFAULT_THEME_COLORS[section][key],
      (key, clean) => appStore?.setThemeColors?.(section, { [key]: clean }, { save: false }),
      { refreshViews: false }
    );
  }

  function renderCubeColorsWidget() {
    renderColorWidgetGrid(
      colorPickerGrid,
      COLOR_CONFIG,
      (key) => sanitizeHexColor(CUBE_COLORS[key]) || DEFAULT_CUBE_COLORS[key] || "#ffffff",
      (key, clean) => {
        setCustomCubeColors({ [key]: clean });
        applyCubeColorsToCss(CUBE_COLORS);
      },
      { refreshViews: true }
    );
  }

  function renderColorPickers() {
    renderThemeSectionWidget("light", lightThemeColorGrid);
    renderThemeSectionWidget("dark", darkThemeColorGrid);
    renderCubeColorsWidget();
    renderThemeSectionWidget("bld", bldColorGrid);
    syncThemePreviewButtons();
    syncColorPresetStates();
  }

  function renderEventsGrid() {
    const s = appStore.state;
    const allowExtraPuzzles = isExperimentalEnabled(s, "extraPuzzles");
    const allowCustomEvents = isExperimentalEnabled(s, "customEvents");
    if (settingsEventsAllBtn) settingsEventsAllBtn.hidden = !allowExtraPuzzles;
    if (settingsCustomEventsSection) settingsCustomEventsSection.hidden = !allowCustomEvents;
    if (settingsEventsBetaNotice) settingsEventsBetaNotice.hidden = allowExtraPuzzles && allowCustomEvents;
    if (!settingsEventsGrid) return;
    const visibleList = Array.isArray(s.visibleEvents) && s.visibleEvents.length
      ? s.visibleEvents
      : (s.showExtraWcaEvents ? ALL_BUILTIN_EVENT_IDS : DEFAULT_VISIBLE_EVENTS);
    const visibleSet = new Set(visibleList);
    const groups = allowExtraPuzzles
      ? [
          { label: "NxN", ids: ["222", "333", "333oh", "444", "555", "666", "777"] },
          { label: "Other WCA Events", ids: ["pyram", "skewb", "minx", "sq1", "clock", "333bf", "fto"] }
        ]
      : [
          { label: "Core NxN", ids: [...DEFAULT_VISIBLE_EVENTS] }
        ];
    settingsEventsGrid.innerHTML = groups.map(grp => `
      <div>
        <div class="settings-events-group-label">${escapeHtml(grp.label)}</div>
        <div class="settings-events-grid">
          ${grp.ids.filter(id => Boolean(PUZZLES[id])).map(id => {
            const p = PUZZLES[id];
            const checked = visibleSet.has(id);
            const title = p.shortName || p.name || id;
            const betaSup = isBetaPuzzle(id) ? '<sup class="beta-sup" aria-label="Experimental">β</sup>' : "";
            return `
              <label class="settings-event-chip ${checked ? "is-checked" : ""}">
                <input type="checkbox" data-visible-event="${escapeHtml(id)}" ${checked ? "checked" : ""}>
                <span>${escapeHtml(title)}${betaSup}</span>
              </label>
            `;
          }).join("")}
        </div>
      </div>
    `).join("");
  }

  function renderCustomEvents() {
    if (!settingsCustomEventsList) return;
    const list = appStore.state.customEvents || [];
    if (!list.length) {
      settingsCustomEventsList.innerHTML = `<span class="settings-custom-events-empty">No custom events yet.</span>`;
      return;
    }
    settingsCustomEventsList.innerHTML = list.map(ev => {
      const scrLabel = CUSTOM_EVENT_SCRAMBLE_LABELS[ev.scrambleType] || ev.scrambleType || "No scramble";
      const isActive = appStore.state.currentPuzzle === ev.id;
      return `
        <div class="settings-custom-event-item ${isActive ? "active" : ""}" data-custom-event-id="${escapeHtml(ev.id)}">
          <div class="settings-custom-event-meta">
            <strong>${escapeHtml(ev.name)}</strong>
            <span class="settings-custom-event-badge">${escapeHtml(scrLabel)}</span>
          </div>
          <div class="settings-custom-event-actions">
            <button type="button" class="btn btn-xs settings-custom-event-use-btn" data-custom-event-id="${escapeHtml(ev.id)}">${isActive ? "Active" : "Select"}</button>
            <button type="button" class="btn btn-xs btn-danger settings-custom-event-del-btn" data-custom-event-id="${escapeHtml(ev.id)}" aria-label="Delete ${escapeHtml(ev.name)}">&times;</button>
          </div>
        </div>
      `;
    }).join("");
  }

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

  function closeSessionEditor() {
    editingSessionId = null;
    if (settingsSessionEditor) settingsSessionEditor.hidden = true;
  }

  function closeMergePanel() {
    mergeSelectedSourceIds.clear();
    if (settingsSessionsMergePanel) settingsSessionsMergePanel.hidden = true;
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
    return [...matching].sort((a, b) => {
      const diff = getSessionLastUsedAt(b) - getSessionLastUsedAt(a);
      if (diff !== 0) return diff;
      if (a.id === s.activeSessionId && b.id !== s.activeSessionId) return -1;
      if (b.id === s.activeSessionId && a.id !== s.activeSessionId) return 1;
      return 0;
    });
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
    const s = appStore.state;
    const isEdit = Boolean(sess);
    editingSessionId = isEdit ? sess.id : null;
    const defaultPid = isEdit
      ? (sess.puzzle || "222")
      : (sessionFilterValue && sessionFilterValue !== "all" ? sessionFilterValue : (s.currentPuzzle || "222"));

    populateSessionPuzzleSelect(settingsSessionPuzzleSelect, false, defaultPid);
    if (settingsSessionPuzzleSelect) settingsSessionPuzzleSelect.disabled = false;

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
    populateSessionEditorTargets(chosenPid, isEdit ? (sess.target || "full") : "full");
    if (settingsSessionVisibleCb) settingsSessionVisibleCb.checked = isEdit ? !sess.hiddenFromDropdown : true;
    if (settingsSessionShowCubeCb) settingsSessionShowCubeCb.checked = isEdit ? (sess.showCube ?? defaultShowCube) : defaultShowCube;
    if (settingsSessionInspectionCb) settingsSessionInspectionCb.checked = isEdit ? (sess.inspection ?? defaultInspection) : defaultInspection;
    if (settingsSessionEditorScopeHint) {
      settingsSessionEditorScopeHint.textContent = s.allowSessionOverrides
        ? "Per-session overrides are active — 3D Cube and Inspection apply to this session."
        : "Saved on this session. Enable Per-Session Overrides in Solve & Timer to apply per-session 3D Cube / Inspection.";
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
    }
    populateSessionPuzzleSelect(settingsSessionsPuzzleFilter, true, sessionFilterValue);
    sessionFilterValue = settingsSessionsPuzzleFilter?.value || sessionFilterValue || "all";

    const matching = sessionFilterValue === "all"
      ? (s.sessions || [])
      : (s.sessions || []).filter(x => (x.puzzle || "222") === sessionFilterValue);
    const shownCount = matching.filter(x => !x.hiddenFromDropdown || x.id === s.activeSessionId).length;
    if (settingsSessionsCountHint) {
      settingsSessionsCountHint.textContent = `${matching.length} session${matching.length === 1 ? "" : "s"} · ${shownCount} shown in dropdown`;
    }
    if (settingsSessionsDeleteEmptyBtn) {
      const deletableEmpty = collectDeletableEmptySessions(s.sessions, {
        puzzleFilter: sessionFilterValue,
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
    settingsSessionsList.innerHTML = renderSessionsManagerListHtml({
      sessions: s.sessions,
      activeSessionId: s.activeSessionId,
      puzzleFilter: sessionFilterValue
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
    getStatsCtrl()?.updateStatsTable?.();
    getNavCtrl()?.regenerateScramble?.();
    renderSessionsManager();
    renderToggles();
  }

  function open() {
    if (!modal) return;
    setPickingColor(false);
    closeSessionEditor();
    closeMergePanel();
    sessionFilterValue = appStore?.state?.currentPuzzle || "all";
    setActiveTab(activeTab);
    setActiveColorSubtab(activeColorSubtab);
    renderColorPickers();
    renderToggles();
    renderCustomEvents();
    renderSessionsManager();
    solverWidgets?.updateFaceChipsUI?.();
    solverWidgets?.updateCrossFacesUI?.();
    getCloudSyncCtrl()?.render?.();
    void refreshStorageStatus();
    modalManager.open(modal, {
      initialFocus: closeBtn,
      onClose: () => {
        setPickingColor(false);
        flushSaveSettings({ force: true });
      }
    });
  }

  function close() {
    if (modal) modalManager.close(modal);
  }

  settingsBtn?.addEventListener("click", open);
  closeBtn?.addEventListener("click", close);
  doneBtn?.addEventListener("click", close);

  if (typeof document !== "undefined") {
    document.getElementById("settingsCrossFacesChips")?.addEventListener("click", (e) => {
      const face = e.target.closest(".face-chip")?.dataset.crossFace;
      if (face) solverWidgets?.toggleCrossTargetFace?.(face);
    });
    document.getElementById("crossPresetWhiteBtn")?.addEventListener("click", () => solverWidgets?.setCrossTargetFaces?.(["white"]));
    document.getElementById("crossPresetOppositeBtn")?.addEventListener("click", () => solverWidgets?.setCrossTargetFaces?.(["white", "yellow"]));
    document.getElementById("crossPresetAllBtn")?.addEventListener("click", () => solverWidgets?.setCrossTargetFaces?.(ALL_SOLVER_FACES));

    document.getElementById("settingsLayerFacesChips")?.addEventListener("click", (e) => {
      const face = e.target.closest(".face-chip")?.dataset.layerFace;
      if (face) solverWidgets?.toggleTargetFace?.(face);
    });
    document.getElementById("settingsLayerPresetWhiteBtn")?.addEventListener("click", () => solverWidgets?.setTargetFaces?.(["white"]));
    document.getElementById("settingsLayerPresetOppositeBtn")?.addEventListener("click", () => solverWidgets?.setTargetFaces?.(["white", "yellow"]));
    document.getElementById("settingsLayerPresetAllBtn")?.addEventListener("click", () => solverWidgets?.setTargetFaces?.(ALL_SOLVER_FACES));

    const sectionGrids = {
      light: lightThemeColorGrid,
      dark: darkThemeColorGrid,
      bld: bldColorGrid
    };

    document.querySelectorAll(".settings-presets-row [data-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        setPickingColor(false);
        const preset = COLOR_PRESETS[btn.dataset.preset];
        if (preset) {
          setCustomCubeColors(preset);
          applyCubeColorsToCss(CUBE_COLORS);
          renderCubeColorsWidget();
          syncColorPresetStates();
          flushSaveSettings({ force: true });
          refreshActiveViews();
        }
      });
    });

    document.querySelectorAll(".settings-presets-row [data-theme-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        setPickingColor(false);
        const [section, presetKey] = String(btn.dataset.themePreset || "").split(":");
        const preset = THEME_COLOR_PRESETS[section]?.[presetKey];
        if (!preset) return;
        appStore?.setThemeColors?.(section, preset, { save: true });
        renderThemeSectionWidget(section, sectionGrids[section]);
        syncColorPresetStates();
      });
    });

    previewLightThemeBtn?.addEventListener("click", () => {
      cubeStage?.setDarkMode?.(false);
      renderToggles();
    });
    previewDarkThemeBtn?.addEventListener("click", () => {
      cubeStage?.setDarkMode?.(true);
      renderToggles();
    });

    document.querySelectorAll(".switch").forEach(btn => {
      btn.addEventListener("click", () => {
        const key = btn.dataset.toggle;
        if (key === "darkMode") {
          cubeStage?.setDarkMode?.(!appStore.state.darkMode);
          return;
        }
        if (key === "alwaysWhiteBottom") {
          const nextWhite = !appStore.state.alwaysWhiteBottom;
          appStore.state.alwaysWhiteBottom = nextWhite;
          appStore.setTrainingBottomFaces?.(nextWhite ? ["white"] : ALL_BOTTOM_FACES);
        }
        else if (key === "allowAUF") appStore.state.allowAUF = !appStore.state.allowAUF;
        else if (key === "showReflection") {
          appStore.state.showReflection = !appStore.state.showReflection;
          cubeStage?.applyReflection?.();
        }
        renderToggles();
        appStore.saveSettings();
        if (key !== "showReflection") {
          getNavCtrl()?.regenerateScramble?.();
          refreshActiveViews();
        }
      });
    });
  }

  resetColorsBtn?.addEventListener("click", () => {
    setPickingColor(false);
    setCustomCubeColors(DEFAULT_CUBE_COLORS);
    applyCubeColorsToCss(DEFAULT_CUBE_COLORS);
    renderCubeColorsWidget();
    syncColorPresetStates();
    flushSaveSettings({ force: true });
    refreshActiveViews();
  });

  const bindSectionReset = (btn, section, gridEl) => {
    btn?.addEventListener("click", () => {
      setPickingColor(false);
      appStore?.resetThemeColors?.(section);
      renderThemeSectionWidget(section, gridEl);
      syncColorPresetStates();
    });
  };
  bindSectionReset(resetLightThemeBtn, "light", lightThemeColorGrid);
  bindSectionReset(resetDarkThemeBtn, "dark", darkThemeColorGrid);
  bindSectionReset(resetBldColorsBtn, "bld", bldColorGrid);

  openWizardBtn?.addEventListener("click", () => {
    close();
    onOpenWizard?.();
  });

  openShortcutsBtn?.addEventListener("click", () => {
    close();
    onOpenShortcuts?.();
  });

  settingsExperimentalList?.addEventListener("change", (e) => {
    const cb = e.target.closest("input[data-experimental-feature]");
    if (!cb) return;
    const fid = cb.dataset.experimentalFeature;
    appStore.setExperimentalFeature?.(fid, Boolean(cb.checked));
    renderEventsGrid();
  });

  settingsExpCheckAllBtn?.addEventListener("click", () => {
    appStore.setAllExperimentalFeatures?.(true);
    renderToggles();
    renderEventsGrid();
  });

  settingsExpRemoveAllBtn?.addEventListener("click", () => {
    appStore.setAllExperimentalFeatures?.(false);
    renderToggles();
    renderEventsGrid();
  });

  settingsShowTooltips?.addEventListener("change", (e) => {
    appStore.state.showTooltips = Boolean(e.target.checked);
    renderToggles();
    appStore.saveSettings();
    onTooltipsChange?.(appStore.state.showTooltips);
  });

  settingsNavBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.settingsTab;
      if (tab) setActiveTab(tab);
    });
  });

  settingsRequestPersistBtn?.addEventListener("click", async () => {
    const granted = await requestPersistentStorage();
    if (granted) {
      showToast("Persistent storage enabled.", "success", 2800);
    } else {
      showToast("Browser kept storage as best-effort — your data is still safely stored in IndexedDB.", "info", 3800);
    }
    await refreshStorageStatus();
  });

  colorSubtabBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const subtab = btn.dataset.colorSubtab;
      if (subtab) setActiveColorSubtab(subtab);
    });
  });

  settingsStatsModeNoneBtn?.addEventListener("click", () => {
    appStore.setStatsDisplayMode?.("none");
    renderToggles();
  });
  settingsStatsModeBasicBtn?.addEventListener("click", () => {
    appStore.setStatsDisplayMode?.("basic");
    renderToggles();
  });
  settingsStatsModeAdvancedBtn?.addEventListener("click", () => {
    appStore.setStatsDisplayMode?.("advanced");
    renderToggles();
  });
  settingsStatsVisAlwaysBtn?.addEventListener("click", () => {
    appStore.setStatsPanelVisibility?.("always");
    renderToggles();
  });
  settingsStatsVisSolveBtn?.addEventListener("click", () => {
    appStore.setStatsPanelVisibility?.("solve-only");
    renderToggles();
  });
  settingsStatsVisHiddenBtn?.addEventListener("click", () => {
    appStore.setStatsPanelVisibility?.("hidden");
    renderToggles();
  });
  settingsOllModeFullBtn?.addEventListener("click", () => {
    appStore.setOllMode?.("full");
    renderToggles();
  });
  settingsOllMode2LookBtn?.addEventListener("click", () => {
    appStore.setOllMode?.("2look");
    renderToggles();
  });
  settingsPllModeFullBtn?.addEventListener("click", () => {
    appStore.setPllMode?.("full");
    renderToggles();
  });
  settingsPllMode2LookBtn?.addEventListener("click", () => {
    appStore.setPllMode?.("2look");
    renderToggles();
  });
  settings222MethodBtns.forEach(btn => {
    btn?.addEventListener("click", () => {
      const m = btn.getAttribute("data-settings-222-method");
      if (!m) return;
      appStore.setTwoByTwoMethod?.(m);
      renderToggles();
    });
  });
  settingsFocusMode?.addEventListener("change", (e) => {
    const enabled = Boolean(e.target.checked);
    if (enabled && !isTimerViewMode(appStore.state)) {
      getNavCtrl()?.setMode?.("solve");
    }
    appStore.setFocusMode?.(enabled);
    renderToggles();
  });
  settingsDesktopMultiPane?.addEventListener("change", (e) => {
    appStore.setDesktopMultiPane?.(Boolean(e.target.checked));
    renderToggles();
  });
  settingsShowLayerWidget?.addEventListener("change", (e) => {
    const enabled = Boolean(e.target.checked);
    appStore.setWidgetVisibility?.("showLayerSolutionsWidget", enabled);
    if (enabled && appStore.state.currentPuzzle === "222") {
      const scr = appStore.state.currentSolveScramble || appStore.state.scrambleMoves || appStore.state.scramble;
      if (scr) solverWidgets?.updateLayerSolutions?.(scr);
    }
  });
  settingsShowCrossWidget?.addEventListener("change", (e) => {
    const enabled = Boolean(e.target.checked);
    appStore.setWidgetVisibility?.("showCrossSolutionsWidget", enabled);
    if (enabled && (appStore.state.currentPuzzle === "333" || appStore.state.currentPuzzle === "333oh")) {
      const scr = appStore.state.currentSolveScramble || appStore.state.scrambleMoves || appStore.state.scramble;
      if (scr) solverWidgets?.updateCrossSolutions?.(scr);
    }
  });
  settingsSolveShowCube?.addEventListener("change", (e) => {
    appStore.setSolveShowCube?.(Boolean(e.target.checked));
  });
  settingsSolveInspection?.addEventListener("change", (e) => {
    appStore.setSolveInspection?.(Boolean(e.target.checked));
  });
  settingsAllowSessionOverrides?.addEventListener("change", (e) => {
    appStore.setAllowSessionOverrides?.(Boolean(e.target.checked));
  });
  settingsInspectionAudioBtns.forEach(btn => {
    btn?.addEventListener("click", () => {
      const mode = btn.dataset.inspectionAudio;
      if (!mode) return;
      appStore.setInspectionAudioMode?.(mode);
      renderToggles();
    });
  });
  settingsPostSolveCooldownBtns.forEach(btn => {
    btn?.addEventListener("click", () => {
      const sec = Number(btn.dataset.postSolveCooldown);
      if (!Number.isFinite(sec)) return;
      appStore.setPostSolveCooldownSec?.(sec);
      renderToggles();
    });
  });
  settingsTurnMetricBtns.forEach(btn => {
    btn?.addEventListener("click", () => {
      const metric = btn.dataset.turnMetric;
      if (!metric) return;
      appStore.setTurnMetric?.(metric);
      renderToggles();
    });
  });
  settingsDoubleTurnDelayBtns.forEach(btn => {
    btn?.addEventListener("click", () => {
      const ms = Number(btn.dataset.doubleTurnDelay);
      if (!Number.isFinite(ms)) return;
      appStore.setDoubleTurnDelayMs?.(ms);
      renderToggles();
    });
  });
  settingsShowFreeFaceTurns?.addEventListener("change", (e) => {
    appStore.setWidgetVisibility?.("showFreeFaceTurns", Boolean(e.target.checked));
  });
  settingsDarkTheme?.addEventListener("change", (e) => {
    cubeStage?.setDarkMode?.(e.target.checked);
    renderToggles();
  });
  settingsAlwaysWhiteBottom?.addEventListener("change", (e) => {
    const nextWhite = Boolean(e.target.checked);
    appStore.state.alwaysWhiteBottom = nextWhite;
    appStore.setTrainingBottomFaces?.(nextWhite ? ["white"] : ALL_BOTTOM_FACES);
    renderToggles();
    getNavCtrl()?.regenerateScramble?.();
    refreshActiveViews();
  });
  settingsAllowAUF?.addEventListener("change", (e) => {
    appStore.state.allowAUF = e.target.checked;
    renderToggles();
    appStore.saveSettings();
    getNavCtrl()?.regenerateScramble?.();
  });
  settingsShowReflection?.addEventListener("change", (e) => {
    const next = Boolean(e.target.checked);
    if (typeof appStore.setShowReflection === "function") {
      appStore.setShowReflection(next);
    } else {
      appStore.state.showReflection = next;
      appStore.saveSettings();
    }
    cubeStage?.applyReflection?.();
    renderToggles();
  });
  settingsPauseAlertEnabled?.addEventListener("change", (e) => {
    appStore.state.pauseAlertEnabled = Boolean(e.target.checked);
    renderToggles();
    appStore.saveSettings();
  });
  settingsMetronomeEnabled?.addEventListener("change", (e) => {
    appStore.state.metronomeEnabled = Boolean(e.target.checked);
    renderToggles();
    appStore.saveSettings();
  });
  settingsMetronomeBpm?.addEventListener("input", (e) => {
    const val = Math.max(60, Math.min(360, Number(e.target.value) || 180));
    appStore.state.metronomeBpm = val;
    if (settingsMetronomeBpmLabel) {
      settingsMetronomeBpmLabel.textContent = `${val} BPM (${(val / 60).toFixed(1)} TPS)`;
    }
    appStore.saveSettings();
  });
  settingsEventsGrid?.addEventListener("change", (e) => {
    const cb = e.target.closest("input[data-visible-event]");
    if (!cb) return;
    const evId = cb.dataset.visibleEvent;
    const ok = appStore.toggleVisibleEvent?.(evId, Boolean(cb.checked));
    if (!ok) {
      cb.checked = true;
      showToast("At least one event must stay visible in the header", "warning", 2200);
      return;
    }
    renderEventsGrid();
  });
  settingsEventsCoreBtn?.addEventListener("click", () => {
    appStore.setVisibleEvents?.(DEFAULT_VISIBLE_EVENTS);
    renderEventsGrid();
  });
  settingsEventsAllBtn?.addEventListener("click", () => {
    appStore.setVisibleEvents?.(ALL_BUILTIN_EVENT_IDS);
    renderEventsGrid();
  });

  const handleAddCustomEvent = () => {
    const rawName = settingsCustomEventName?.value?.trim();
    if (!rawName) return;
    const scrType = settingsCustomEventScramble?.value || "none";
    const created = appStore.addCustomEvent?.({
      name: rawName,
      shortName: rawName.slice(0, 10),
      scrambleType: scrType
    });
    if (created) {
      if (settingsCustomEventName) settingsCustomEventName.value = "";
      renderCustomEvents();
    }
  };

  settingsAddCustomEventBtn?.addEventListener("click", handleAddCustomEvent);
  settingsCustomEventName?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleAddCustomEvent();
    }
  });

  settingsCustomEventsList?.addEventListener("click", (e) => {
    const useBtn = e.target.closest(".settings-custom-event-use-btn");
    if (useBtn) {
      const evId = useBtn.dataset.customEventId;
      if (evId) {
        getNavCtrl()?.setPuzzle?.(evId);
        close();
      }
      return;
    }
    const delBtn = e.target.closest(".settings-custom-event-del-btn");
    if (delBtn) {
      const evId = delBtn.dataset.customEventId;
      if (!evId) return;
      const wasActive = appStore.state.currentPuzzle === evId;
      appStore.removeCustomEvent?.(evId);
      if (wasActive) {
        getNavCtrl()?.setPuzzle?.("333");
      }
      renderCustomEvents();
    }
  });

  // Sessions management tab handlers
  settingsSessionsPuzzleFilter?.addEventListener("change", () => {
    sessionFilterValue = settingsSessionsPuzzleFilter.value || "all";
    closeSessionEditor();
    renderSessionsManager();
  });

  settingsSessionPuzzleSelect?.addEventListener("change", () => {
    populateSessionEditorTargets(settingsSessionPuzzleSelect.value || "222", "full");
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
    const visible = settingsSessionVisibleCb ? Boolean(settingsSessionVisibleCb.checked) : true;
    const showCube = settingsSessionShowCubeCb ? Boolean(settingsSessionShowCubeCb.checked) : true;
    const inspection = settingsSessionInspectionCb ? Boolean(settingsSessionInspectionCb.checked) : true;
    const now = Date.now();

    if (editingSessionId) {
      const targetSess = s.sessions.find(x => x.id === editingSessionId);
      if (!targetSess) return;
      const prevPuzzle = targetSess.puzzle || "222";
      targetSess.name = name;
      targetSess.puzzle = pid;
      targetSess.target = target;
      targetSess.hiddenFromDropdown = !visible;
      targetSess.showCube = showCube;
      targetSess.inspection = inspection;
      targetSess.updatedAt = now;
      targetSess.lastUsedAt = Math.max(Number(targetSess.lastUsedAt || 0), now);
      let switchedPuzzle = false;
      if (targetSess.id === s.activeSessionId) {
        if (pid !== s.currentPuzzle) {
          getNavCtrl()?.setPuzzle?.(pid);
          switchedPuzzle = true;
        }
        s.activeSessionId = targetSess.id;
        s.solveTarget = target;
      } else if (pid !== prevPuzzle) {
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
        inspection,
        showCube,
        hiddenFromDropdown: !visible,
        updatedAt: now,
        lastUsedAt: now,
        solves: []
      });
      closeSessionEditor();
      if (pid !== s.currentPuzzle) {
        getNavCtrl()?.setPuzzle?.(pid);
      }
      s.activeSessionId = newId;
      s.solveTarget = target;
      s.lastSolve = null;
      syncAfterSessionChange({ switchedPuzzle: pid !== s.currentPuzzle });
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
      if (sess.hiddenFromDropdown) {
        sess.hiddenFromDropdown = false;
        sess.updatedAt = now;
        changed++;
      }
    }
    if (changed > 0) syncAfterSessionChange();
  });

  settingsSessionsHideEmptyBtn?.addEventListener("click", () => {
    const s = appStore.state;
    const now = Date.now();
    let changed = 0;
    for (const sess of (s.sessions || [])) {
      if (sessionFilterValue !== "all" && (sess.puzzle || "222") !== sessionFilterValue) continue;
      const count = Array.isArray(sess.solves) ? sess.solves.length : 0;
      if (sess.id !== s.activeSessionId && count === 0 && !sess.hiddenFromDropdown) {
        sess.hiddenFromDropdown = true;
        sess.updatedAt = now;
        changed++;
      }
    }
    if (changed > 0) syncAfterSessionChange();
  });

  settingsSessionsDeleteEmptyBtn?.addEventListener("click", async () => {
    const s = appStore.state;
    const deletable = collectDeletableEmptySessions(s.sessions, {
      puzzleFilter: sessionFilterValue,
      activeSessionId: s.activeSessionId
    });
    if (deletable.length === 0) return;

    const noun = deletable.length === 1 ? "session" : "sessions";
    const scopeLabel = sessionFilterValue === "all"
      ? "across all puzzles"
      : `for ${PUZZLES[sessionFilterValue]?.label || sessionFilterValue}`;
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
      const destLines = plan.destinations
        .map(d => `- Move ${d.count} ${d.puzzleLabel ? `${d.puzzleLabel} ` : ""}"${d.targetLabel}" solve${d.count === 1 ? "" : "s"} -> ${d.action === "merge" ? "existing session" : "new session"} "${d.sessionName}"`)
        .join("\n");
      const ok = await modalManager.confirmDialog({
        title: "Split Mixed Session",
        message: `"${sess.name}" contains solves from multiple puzzles or solve targets.\n\nKeep ${plan.keepCount} "${plan.keepTargetLabel}" solve${plan.keepCount === 1 ? "" : "s"} in "${sess.name}":\n${destLines}`,
        confirmLabel: `Split ${plan.movedCount} Solve${plan.movedCount === 1 ? "" : "s"}`
      });
      if (!ok) return;
      const res = appStore.splitSessionByTarget(sess.id);
      if (!res?.canSplit) return;
      syncAfterSessionChange({ switchedPuzzle: false });
      showToast(`Split ${res.movedCount} solve${res.movedCount === 1 ? "" : "s"} into ${res.destinations.length} session${res.destinations.length === 1 ? "" : "s"}.`, "success", 3200);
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

  [settingsOhHandLeftBtn, settingsOhHandRightBtn].forEach(btn => {
    btn?.addEventListener("click", () => {
      const next = btn.dataset.settingsOhHand;
      if (!next) return;
      appStore.setOhHand?.(next);
      renderToggles();
      refreshActiveViews();
    });
  });

  [settingsOhTableOnBtn, settingsOhTableOffBtn].forEach(btn => {
    btn?.addEventListener("click", () => {
      const next = btn.dataset.settingsOhTable;
      if (!next) return;
      appStore.setOhTableAbuse?.(next === "table");
      renderToggles();
      refreshActiveViews();
    });
  });

  settingsSpeedBtns.forEach(btn => {
    btn?.addEventListener("click", () => {
      const spd = parseFloat(btn.dataset.settingsSpeed);
      if (Number.isNaN(spd)) return;
      appStore.setSimSpeed?.(spd);
      renderToggles();
    });
  });

  appStore?.subscribe?.((evt) => {
    if (
      evt === "theme" ||
      evt === "reflection" ||
      evt === "ohHand" ||
      evt === "ohTableAbuse" ||
      evt === "simSpeed" ||
      evt === "advancedMode" ||
      evt === "llAnalyticsMode" ||
      evt === "desktopMultiPane" ||
      evt === "focusMode" ||
      evt === "widgetVisibility" ||
      evt === "solveOptions" ||
      evt === "inspectionAudioMode" ||
      evt === "postSolveCooldownSec" ||
      evt === "turnMetric" ||
      evt === "twoByTwoMethod"
    ) {
      renderToggles();
    } else if (evt === "themeColors") {
      syncColorPresetStates();
    } else if (evt === "visibleEvents" || evt === "betaFeatures") {
      renderToggles();
      renderEventsGrid();
    } else if (evt === "customEvents") {
      renderCustomEvents();
    } else if (evt === "sessions") {
      if (activeTab === "sessions") renderSessionsManager();
    } else if (evt === "hydrate") {
      renderColorPickers();
      renderToggles();
      renderEventsGrid();
      renderCustomEvents();
      if (activeTab === "sessions") renderSessionsManager();
      solverWidgets?.updateFaceChipsUI?.();
      solverWidgets?.updateCrossFacesUI?.();
    }
  });

  function openTab(tabId = "general") {
    activeTab = tabId || "general";
    open();
  }

  return {
    open,
    openTab,
    close,
    renderToggles,
    renderCustomEvents,
    refreshActiveViews,
    refreshStorageStatus
  };
}
