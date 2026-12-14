import { loadSmartCubeBluetooth } from '../../cube/bleLoader.js';
// Unified Settings Modal (Theme, Orientation/AUF/Hint toggles, 2x2 Layer & 3x3 Cross Faces, Color Palette, Bluetooth reset)

import {
  clearSvgCache,
  applyColorsTo3DCube
} from '../../caseVisualizer.js';
import { PUZZLES, CUSTOM_EVENT_SCRAMBLE_LABELS } from '../../data/algRegistry.js';
import { isTimerViewMode, DEFAULT_VISIBLE_EVENTS, ALL_BUILTIN_EVENT_IDS, isBetaPuzzle, isExperimentalEnabled, sanitizePostSolveCooldownSec } from '../../state/appStore.js';
import { sanitizeTurnMetric, sanitizeDoubleTurnDelayMs } from '../../services/solveStats.js';
import { escapeHtml } from '../../services/htmlUtils.js';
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
import { createSettingsColorTab } from './settingsColorTab.js';
import { renderSessionsManagerListHtml, createSettingsSessionsTab } from './settingsSessionsTab.js';

export { renderSessionsManagerListHtml };

// Move the original controls, preserving device listeners, current values
// and focus targets. The rest of the modal is created only on first use.
export function mountSettingsDialog(html) {
  if (document.getElementById("settingsModal")) return;
  const shell = document.createElement("template");
  shell.innerHTML = html;
  const live = document.getElementById("liveSettingsPanels");
  for (const slot of shell.content.querySelectorAll("[data-live-panel]")) {
    const panel = live.querySelector(`[data-settings-panel="${slot.dataset.livePanel}"]`);
    slot.replaceWith(panel);
  }
  live.replaceWith(shell.content);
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
  onOpenAbout = null,
  onTooltipsChange = null,
  bindHeaderBtn = true
} = {}) {
  const modal = typeof document !== "undefined" ? document.getElementById("settingsModal") : null;
  const settingsBtn = typeof document !== "undefined" ? document.getElementById("settingsBtn") : null;
  const closeBtn = typeof document !== "undefined" ? document.getElementById("settingsModalCloseBtn") : null;
  const doneBtn = typeof document !== "undefined" ? document.getElementById("settingsDoneBtn") : null;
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
  const settingsStorageStatus = typeof document !== "undefined" ? document.getElementById("settingsStorageStatus") : null;
  const settingsRequestPersistBtn = typeof document !== "undefined" ? document.getElementById("settingsRequestPersistBtn") : null;
  const settingsNavBtns = typeof document !== "undefined" ? Array.from(document.querySelectorAll("[data-settings-tab]")) : [];
  const settingsTabPanels = typeof document !== "undefined" ? Array.from(document.querySelectorAll("[data-settings-panel]")) : [];
  let activeTab = "general";
  let sessionsManagerDirty = true;

  const category = modal?.querySelector?.("#settingsCategory");
  const mobileNew = modal?.querySelector?.("#settingsMobileNew");
  const tools = modal?.querySelector?.("#settingsMoreActions");
  if (category) {
    for (const button of settingsNavBtns) {
      const option = document.createElement("option");
      option.value = button.dataset.settingsTab;
      option.textContent = button.querySelector(".settings-nav-label").textContent;
      category.append(option);
    }
    category.onchange = () => setActiveTab(category.value);
    mobileNew.onclick = () => modal.querySelector("#settingsNewSessionBtn").click();
    tools.onclick = () => tools.setAttribute("aria-expanded", String(tools.getAttribute("aria-expanded") !== "true"));
  }

  function setActiveTab(tabId = "general") {
    activeTab = tabId || "general";
    if (category) category.value = activeTab;
    if (mobileNew) mobileNew.hidden = activeTab !== "sessions";
    settingsNavBtns.forEach(btn => {
      const active = btn.dataset.settingsTab === activeTab;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    settingsTabPanels.forEach(panel => {
      panel.hidden = panel.dataset.settingsPanel !== activeTab;
    });
    if (activeTab === "colors") {
      colorTab.setActiveColorSubtab(colorTab.getActiveColorSubtab());
    } else if (activeTab === "sessions") {
      if (sessionsManagerDirty) {
        sessionsTab.renderSessionsManager({ resetFilterToCurrent: !sessionsTab.hasSessionFilterValue() });
        sessionsManagerDirty = false;
      }
    } else if (activeTab === "devices") {
      void loadSmartCubeBluetooth().catch(() => {});
      getSmartCubeCtrl()?.syncExperimentalDevicesUI?.();
      getSmartCubeCtrl()?.updateBluetoothUI?.();
    } else if (activeTab === "sync") {
      void refreshStorageStatus();
    } else if (activeTab === "about") {
      onOpenAbout?.();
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

  function isModalOpen() {
    return Boolean(modal && !modal.hidden);
  }
  let togglesDirty = true;
  let eventsDirty = true;
  let customEventsDirty = true;
  let colorsDirty = true;

  function setPickingColor(isPicking) {
    if (!modal) return;
    modal.classList.toggle("picking-color", Boolean(isPicking));
  }

  function renderToggles({ force = false } = {}) {
    if (!force && !isModalOpen()) {
      togglesDirty = true;
      return;
    }
    togglesDirty = false;
    const s = appStore.state;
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
    colorTab.syncThemePreviewButtons();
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

  const colorTab = createSettingsColorTab({
    appStore,
    cubeStage,
    isModalOpen,
    setPickingColor,
    scheduleSaveSettings,
    flushSaveSettings,
    refreshActiveViews,
    scheduleRefreshActiveViews,
    renderToggles,
    onDirtyChange: (dirty) => { colorsDirty = Boolean(dirty); }
  });

  const sessionsTab = createSettingsSessionsTab({
    appStore,
    modalManager,
    getNavCtrl,
    getSessionModal,
    getSolvePanel,
    getStatsCtrl,
    renderToggles
  });

  function renderEventsGrid({ force = false } = {}) {
    if (!force && !isModalOpen()) {
      eventsDirty = true;
      return;
    }
    eventsDirty = false;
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

  function renderCustomEvents({ force = false } = {}) {
    if (!force && !isModalOpen()) {
      customEventsDirty = true;
      return;
    }
    customEventsDirty = false;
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

  function open() {
    if (!modal) return;
    setPickingColor(false);
    sessionsTab.resetOnOpen();
    setActiveTab(activeTab);
    colorTab.setActiveColorSubtab(colorTab.getActiveColorSubtab());
    if (colorsDirty) colorTab.renderColorPickers({ force: true });
    if (togglesDirty) renderToggles({ force: true });
    if (eventsDirty) renderEventsGrid({ force: true });
    if (customEventsDirty) renderCustomEvents({ force: true });
    if (activeTab === "sessions") {
      sessionsTab.renderSessionsManager();
      sessionsManagerDirty = false;
    } else {
      sessionsManagerDirty = true;
    }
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

  if (bindHeaderBtn) {
    settingsBtn?.addEventListener("click", open);
  }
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
  }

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
      colorTab.syncColorPresetStates();
    } else if (evt === "visibleEvents" || evt === "betaFeatures") {
      renderToggles();
      renderEventsGrid();
    } else if (evt === "customEvents") {
      renderCustomEvents();
    } else if (evt === "sessions") {
      if (activeTab === "sessions") sessionsTab.renderSessionsManager();
    } else if (evt === "hydrate") {
      colorTab.renderColorPickers();
      renderToggles();
      renderEventsGrid();
      renderCustomEvents();
      if (activeTab === "sessions") sessionsTab.renderSessionsManager();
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
