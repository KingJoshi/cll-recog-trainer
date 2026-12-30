// Centralized App Store & Backward-Compatible Persistence
// Preserves all existing localStorage/sessionStorage/cookie keys without data loss.

import {
  PUZZLES,
  getTrack,
  getDefaultTrack,
  getSolveTargetLabel,
  sanitizeCustomEvents,
  syncCustomEventsToRegistry,
  CUSTOM_EVENT_SCRAMBLE_TYPES
} from '../data/algRegistry.js';
import { DEFAULT_CUBE_COLORS, setCustomCubeColors, applyCubeColorsToCss } from '../caseVisualizer.js';
import { DEFAULT_THEME_COLORS, normalizeDarkMode, sanitizeThemeColors, applyThemeColorsToCss } from '../services/themeColors.js';
import {
  sanitizeShortcutOverrides,
  getEffectiveShortcutsMap,
  assignShortcutOverride
} from '../services/keyboardShortcuts.js';
import {
  ALL_BOTTOM_FACES,
  sanitizeTrainingBottomFaces
} from '../services/scrambleService.js';
import {
  sanitizeTurnMetric,
  sanitizeDoubleTurnDelayMs
} from '../services/solveStats.js';
import {
  readStorageJSON,
  writeStorageJSON,
  readSessionStorageJSON,
  writeSessionStorageJSON,
  readCookieJSON,
  writeCookieJSON
} from './storage.js';
import {
  loadSessions,
  saveSessions,
  saveSessionsToIdb,
  waitForSessionWrites,
  loadSessionsFromIdbOnly,
  getActiveSessionId,
  setActiveSessionId,
  resolveSessionForTarget,
  splitSessionByTarget,
  restructureSessionsByTarget,
  pickMostRecentSession
} from './sessionStore.js';
import { isIndexedDbAvailable } from './indexedDbStore.js';
import {
  STORAGE_KEYS,
  VALID_PUZZLES,
  DEFAULT_VISIBLE_EVENTS,
  ALL_BUILTIN_EVENT_IDS,
  BETA_TRACK_IDS_222,
  BETA_TRACK_IDS_333,
  EXPERIMENTAL_FEATURES,
  EXPERIMENTAL_FEATURE_IDS,
  getTrackExperimentalFeature,
  getFallbackTrackForPuzzle,
  sanitizeExperimentalFeatures,
  isExperimentalEnabled,
  isBetaTrack,
  isBetaPuzzle,
  isTrackEnabled,
  isPuzzleEnabled,
  sanitizeVisibleEvents,
  MODES,
  VALID_TRAIN_SUBMODES,
  VALID_F2L_MODES,
  sanitizeTrainSubMode,
  sanitizeF2lMode,
  LOG_PAGE_SIZE_OPTIONS,
  SIM_SPEED_OPTIONS,
  MAX_SOLVES,
  MAX_DISPLAY_SOLVES,
  GROUPS,
  GROUP_DISPLAY_ORDER,
  GROUP_NAMES,
  DEFAULT_POST_SOLVE_COOLDOWN_SEC,
  sanitizePostSolveCooldownSec,
  sanitizeSolveLimitMinutes,
  isTimerViewMode,
  isSimulateViewMode,
  normalizedCllList,
  casesByGroup,
  caseById,
  CASE_IDS,
  trackSelectionKey,
  sanitizeHexColor,
  sanitizeStoredStats
} from './appStoreDefaults.js';
import { updateSolveSummary } from '../services/solveStats.js';
import { normalizeFMoveMode } from '../services/fMoveMode.js';
import {
  buildSettingsPayload,
  buildUiCookiePayload,
  applyHydratedSyncPayload,
  hydrateStoreFromIndexedDb
} from './appStoreHydration.js';

export {
  STORAGE_KEYS,
  VALID_PUZZLES,
  DEFAULT_VISIBLE_EVENTS,
  ALL_BUILTIN_EVENT_IDS,
  BETA_TRACK_IDS_222,
  BETA_TRACK_IDS_333,
  EXPERIMENTAL_FEATURES,
  EXPERIMENTAL_FEATURE_IDS,
  getTrackExperimentalFeature,
  getFallbackTrackForPuzzle,
  sanitizeExperimentalFeatures,
  isExperimentalEnabled,
  isBetaTrack,
  isBetaPuzzle,
  isTrackEnabled,
  isPuzzleEnabled,
  sanitizeVisibleEvents,
  MODES,
  VALID_TRAIN_SUBMODES,
  VALID_F2L_MODES,
  sanitizeTrainSubMode,
  sanitizeF2lMode,
  LOG_PAGE_SIZE_OPTIONS,
  SIM_SPEED_OPTIONS,
  MAX_SOLVES,
  MAX_DISPLAY_SOLVES,
  GROUPS,
  GROUP_DISPLAY_ORDER,
  GROUP_NAMES,
  DEFAULT_POST_SOLVE_COOLDOWN_SEC,
  sanitizePostSolveCooldownSec,
  sanitizeSolveLimitMinutes,
  isTimerViewMode,
  isSimulateViewMode,
  normalizedCllList,
  casesByGroup,
  caseById,
  CASE_IDS,
  sanitizeHexColor,
  sanitizeStoredStats
};

export class AppStore {
  constructor() {
    this.listeners = new Set();
    this._isHydrating = false;
    this._idbHydrated = !isIndexedDbAvailable();
    this._pendingAppends = new Map();
    this._idbReadError = false;
    this._idbHydratePromise = null;
    this._sessionsModifiedBeforeIdbHydrate = false;
    this._storageBackend = isIndexedDbAvailable() ? "indexeddb" : "localStorage";
    this._tabId = "tab_" + Math.random().toString(36).slice(2) + "_" + Date.now();
    this._crossTabChannel = null;
    this._onCrossTabStorage = null;

    const cookiePrefs = readCookieJSON(STORAGE_KEYS.UI_COOKIE, {}) || {};
    const rawSettings = readStorageJSON(STORAGE_KEYS.SETTINGS, null);
    const hasExistingSettings = Boolean(rawSettings && typeof rawSettings === "object" && Object.keys(rawSettings).length > 0);
    const savedSettings = { ...cookiePrefs, ...(rawSettings || {}) };
    // Dedicated tiny key survives when the large settings blob cannot be written (e.g. storage quota nearly full)
    const expPrefs = readStorageJSON(STORAGE_KEYS.EXPERIMENTAL_PREFS, null);
    if (expPrefs && typeof expPrefs === "object" && expPrefs.experimentalFeatures && typeof expPrefs.experimentalFeatures === "object") {
      savedSettings.experimentalFeatures = expPrefs.experimentalFeatures;
      if (typeof expPrefs.experimentalAllEnabled === "boolean") savedSettings.experimentalAllEnabled = expPrefs.experimentalAllEnabled;
    }

    // Colors
    if (savedSettings.customColors && typeof savedSettings.customColors === "object") {
      const sanitizedColors = {};
      for (const [k, v] of Object.entries(savedSettings.customColors)) {
        const clean = sanitizeHexColor(v);
        if (clean) sanitizedColors[k] = clean;
      }
      if (Object.keys(sanitizedColors).length > 0) {
        setCustomCubeColors(sanitizedColors);
        applyCubeColorsToCss(sanitizedColors);
      } else {
        applyCubeColorsToCss(DEFAULT_CUBE_COLORS);
      }
    } else {
      applyCubeColorsToCss(DEFAULT_CUBE_COLORS);
    }

    const customEvents = sanitizeCustomEvents(savedSettings.customEvents);
    syncCustomEventsToRegistry(customEvents);
    const isKnownPuzzle = (pid) => VALID_PUZZLES.includes(pid) || Boolean(PUZZLES[pid]);

    const rawAllExpFlag = savedSettings.experimentalAllEnabled !== undefined
      ? Boolean(savedSettings.experimentalAllEnabled)
      : (cookiePrefs.experimentalAllEnabled !== undefined ? Boolean(cookiePrefs.experimentalAllEnabled) : undefined);
    const experimentalFeatures = sanitizeExperimentalFeatures(
      savedSettings.experimentalFeatures ?? cookiePrefs.experimentalFeatures,
      Boolean(savedSettings.betaFeatures ?? cookiePrefs.betaFeatures ?? false),
      rawAllExpFlag
    );
    const experimentalAllEnabled = EXPERIMENTAL_FEATURE_IDS.every(id => Boolean(experimentalFeatures[id]));
    const betaFeatures = EXPERIMENTAL_FEATURE_IDS.some(id => Boolean(experimentalFeatures[id]));

    // Navigation & puzzle/track
    let currentPuzzle = isKnownPuzzle(savedSettings.currentPuzzle) ? savedSettings.currentPuzzle : "333";
    let currentTrackId = savedSettings.currentTrackId || getDefaultTrack(currentPuzzle)?.id || "oll";
    let mode = MODES.includes(savedSettings.mode)
      ? savedSettings.mode
      : (savedSettings.mode === "timed" ? "practice" : "solve");

    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const urlPuz = urlParams.get("puzzle");
      if (urlPuz && isKnownPuzzle(urlPuz)) currentPuzzle = urlPuz;
      if (urlParams.has("track")) currentTrackId = urlParams.get("track") || currentTrackId;
      const urlMode = urlParams.get("mode");
      if (urlMode && MODES.includes(urlMode)) mode = urlMode;
      else if (urlMode === "timed") mode = "practice";
    }

    if (!isPuzzleEnabled({ experimentalFeatures, betaFeatures }, currentPuzzle)) {
      currentPuzzle = "333";
      currentTrackId = getDefaultTrack("333")?.id || "oll";
    }

    if (PUZZLES[currentPuzzle]?.solveOnly) {
      currentTrackId = "full";
      mode = "solve";
    } else {
      if (PUZZLES[currentPuzzle]?.hideSimulate && mode === "simulate") {
        mode = "solve";
      }
      if (!isTrackEnabled({ experimentalFeatures, betaFeatures }, currentPuzzle, currentTrackId)) {
        currentTrackId = getFallbackTrackForPuzzle(currentPuzzle);
      }
      if (!getTrack(currentPuzzle, currentTrackId)) {
        currentTrackId = getDefaultTrack(currentPuzzle)?.id || "cll";
      }
    }

    // Per-track case selections (with lossless migration from legacy flat `selected`)
    const selectedByTrack = {};
    if (savedSettings.selectedByTrack && typeof savedSettings.selectedByTrack === "object") {
      for (const [k, arr] of Object.entries(savedSettings.selectedByTrack)) {
        if (Array.isArray(arr)) selectedByTrack[k] = arr.filter(id => typeof id === "string");
      }
    }
    if (!selectedByTrack["222:cll"] && Array.isArray(savedSettings.selected)) {
      selectedByTrack["222:cll"] = savedSettings.selected.filter(id => caseById.has(id));
    }

    // Sessions (avoid writing dummy sessions to localStorage when IndexedDB is available)
    const sessions = loadSessions({ persistIfEmpty: !isIndexedDbAvailable() });
    const hasRecordedSolves = sessions.some(s => Array.isArray(s.solves) && s.solves.length > 0);
    const savedActiveSession = savedSettings.activeSessionId || getActiveSessionId() || "";
    const hasSavedActiveInLoaded = Boolean(savedActiveSession && sessions.some(s => s.id === savedActiveSession));
    const deferIdbActiveSession = isIndexedDbAvailable() && Boolean(savedActiveSession) && !hasSavedActiveInLoaded;
    this._pendingActiveSessionId = deferIdbActiveSession ? savedActiveSession : "";
    const activeSessionId = (hasSavedActiveInLoaded || deferIdbActiveSession)
      ? savedActiveSession
      : (pickMostRecentSession(sessions, { puzzle: currentPuzzle })?.id || sessions[0].id);
    const activeSession = sessions.find(s => s.id === activeSessionId) || sessions[0];

    let solveTarget = hasSavedActiveInLoaded
      ? (activeSession.target || savedSettings.solveTarget || "full")
      : (savedSettings.solveTarget || activeSession.target || "full");
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.has("target")) {
        solveTarget = urlParams.get("target") || solveTarget;
      } else if (urlParams.has("track") && ["pll", "oll", "f2l", "cross", "layer", "face", "lbl", "cll", "eg1", "eg2", "cuboss", "l2c", "olp", "tcp", "l3t"].includes(urlParams.get("track"))) {
        solveTarget = urlParams.get("track");
      }
    }

    if (!isTrackEnabled({ experimentalFeatures, betaFeatures }, currentPuzzle, solveTarget)) {
      solveTarget = mode === "solve" ? "full" : getFallbackTrackForPuzzle(currentPuzzle);
    }

    const hasSavedTrainSubMode = savedSettings.trainSubMode !== undefined || cookiePrefs.trainSubMode !== undefined;
    let trainSubMode = sanitizeTrainSubMode(savedSettings.trainSubMode ?? cookiePrefs.trainSubMode);
    if (mode === "simulate" && !PUZZLES[currentPuzzle]?.solveOnly && !PUZZLES[currentPuzzle]?.hideSimulate) {
      mode = "practice";
      trainSubMode = "simulate";
    } else if (!hasSavedTrainSubMode && savedSettings.mode === "solve" && solveTarget && solveTarget !== "full" && !PUZZLES[currentPuzzle]?.solveOnly) {
      mode = "practice";
      trainSubMode = "timed-drill";
    }
    if (PUZZLES[currentPuzzle]?.hideSimulate) {
      trainSubMode = "recog";
    }

    const ohHand = savedSettings.ohHand === "right" ? "right" : "left";
    const ohTableAbuse = savedSettings.ohTableAbuse !== undefined
      ? Boolean(savedSettings.ohTableAbuse)
      : (cookiePrefs.ohTableAbuse !== undefined ? Boolean(cookiePrefs.ohTableAbuse) : true);
    const rawSimSpeed = Number(savedSettings.simSpeed ?? cookiePrefs.simSpeed);
    const simSpeed = SIM_SPEED_OPTIONS.includes(rawSimSpeed) ? rawSimSpeed : 1;

    const hasSavedStatsDisplayMode = ["none", "basic", "advanced"].includes(savedSettings.statsDisplayMode)
      || ["none", "basic", "advanced"].includes(cookiePrefs.statsDisplayMode);
    const rawStatsDisplayMode = ["none", "basic", "advanced"].includes(savedSettings.statsDisplayMode)
      ? savedSettings.statsDisplayMode
      : cookiePrefs.statsDisplayMode;
    const rawAdvMode = savedSettings.advancedMode ?? cookiePrefs.advancedMode ?? (hasExistingSettings || hasRecordedSolves);
    const rawShowStatsPanel = savedSettings.showStatsPanel ?? cookiePrefs.showStatsPanel ?? true;
    const statsDisplayMode = hasSavedStatsDisplayMode
      ? rawStatsDisplayMode
      : (rawShowStatsPanel === false ? "none" : (rawAdvMode ? "advanced" : "basic"));
    const rawInspectionAudio = savedSettings.inspectionAudioMode ?? cookiePrefs.inspectionAudioMode;
    const inspectionAudioMode = ["voice", "beep", "off"].includes(rawInspectionAudio) ? rawInspectionAudio : "voice";
    const rawPanelVis = ["always", "solve-only", "hidden"].includes(savedSettings.statsPanelVisibility)
      ? savedSettings.statsPanelVisibility
      : (["always", "solve-only", "hidden"].includes(cookiePrefs.statsPanelVisibility) ? cookiePrefs.statsPanelVisibility : null);
    const hasSavedShowStats = savedSettings.showStatsPanel !== undefined || cookiePrefs.showStatsPanel !== undefined;
    let statsPanelVisibility = rawPanelVis || (
      hasSavedShowStats
        ? (rawShowStatsPanel === false ? "hidden" : "always")
        : "hidden"
    );
    if (statsDisplayMode === "none") statsPanelVisibility = "hidden";
    const advancedMode = statsDisplayMode === "advanced";
    const showStatsPanel = statsDisplayMode !== "none" && statsPanelVisibility !== "hidden";

    const rawShowExtra = savedSettings.showExtraWcaEvents ?? cookiePrefs.showExtraWcaEvents ?? false;
    const rawVisibleList = Array.isArray(savedSettings.visibleEvents)
      ? savedSettings.visibleEvents
      : (Array.isArray(cookiePrefs.visibleEvents) ? cookiePrefs.visibleEvents : null);
    const visibleEvents = sanitizeVisibleEvents(rawVisibleList, rawShowExtra);
    const showExtraWcaEvents = rawVisibleList
      ? visibleEvents.some(id => !DEFAULT_VISIBLE_EVENTS.includes(id))
      : Boolean(rawShowExtra);

    const darkMode = normalizeDarkMode(readStorageJSON(STORAGE_KEYS.DARK_MODE, null),
      normalizeDarkMode(savedSettings.darkMode));
    this._savedDarkMode = darkMode;
    const themeColors = sanitizeThemeColors(savedSettings.themeColors);
    applyThemeColorsToCss(themeColors, darkMode);

    this.state = {
      currentPuzzle,
      currentTrackId,
      mode,
      ohHand,
      ohTableAbuse,
      simSpeed,
      selectedByTrack,
      selectedCases: new Set(),
      alwaysWhiteBottom: savedSettings.alwaysWhiteBottom ?? true,
      trainingBottomFaces: sanitizeTrainingBottomFaces(
        savedSettings.trainingBottomFaces ?? cookiePrefs.trainingBottomFaces,
        (savedSettings.alwaysWhiteBottom ?? true) ? ["white"] : ALL_BOTTOM_FACES
      ),
      allowAUF: savedSettings.allowAUF ?? true,
      showReflection: savedSettings.showReflection ?? true,
      darkMode,
      themeColors,
      advancedMode,
      statsDisplayMode,
      statsPanelVisibility,
      focusMode: false,
      betaFeatures,
      experimentalAllEnabled,
      experimentalFeatures,
      showTooltips: savedSettings.showTooltips ?? cookiePrefs.showTooltips ?? true,
      onboardingCompleted: savedSettings.onboardingCompleted ?? cookiePrefs.onboardingCompleted ?? (hasExistingSettings || hasRecordedSolves),
      onboardingProfile: savedSettings.onboardingProfile || null,
      settingsCollapsed: savedSettings.casesCollapsed ?? savedSettings.settingsCollapsed ?? true,
      statsCollapsed: savedSettings.statsCollapsed ?? cookiePrefs.statsCollapsed ?? false,
      freeMovesOpen: savedSettings.freeMovesOpen ?? cookiePrefs.freeMovesOpen ?? false,
      layerSolutionsOpen: savedSettings.layerSolutionsOpen ?? cookiePrefs.layerSolutionsOpen ?? false,
      crossSolutionsOpen: savedSettings.crossSolutionsOpen ?? cookiePrefs.crossSolutionsOpen ?? false,
      chartsStatsOpen: savedSettings.chartsStatsOpen ?? cookiePrefs.chartsStatsOpen ?? true,
      goalCoachOpen: savedSettings.goalCoachOpen ?? cookiePrefs.goalCoachOpen ?? true,
      solveLogOpen: savedSettings.solveLogOpen ?? cookiePrefs.solveLogOpen ?? true,
      cfopSummaryOpen: savedSettings.cfopSummaryOpen ?? cookiePrefs.cfopSummaryOpen ?? true,
      ollCasesStatsOpen: savedSettings.ollCasesStatsOpen ?? cookiePrefs.ollCasesStatsOpen ?? true,
      pllCasesStatsOpen: savedSettings.pllCasesStatsOpen ?? cookiePrefs.pllCasesStatsOpen ?? true,
      firstLayerStatsOpen: savedSettings.firstLayerStatsOpen ?? cookiePrefs.firstLayerStatsOpen ?? true,
      cfopGoalSec: Number(savedSettings.cfopGoalSec || cookiePrefs.cfopGoalSec) || 12,
      metronomeEnabled: savedSettings.metronomeEnabled ?? cookiePrefs.metronomeEnabled ?? false,
      metronomeBpm: Number(savedSettings.metronomeBpm || cookiePrefs.metronomeBpm) || 180,
      pauseAlertEnabled: savedSettings.pauseAlertEnabled ?? cookiePrefs.pauseAlertEnabled ?? false,
      showExtraWcaEvents,
      visibleEvents,
      inspectionAudioMode,
      showLayerSolutionsWidget: savedSettings.showLayerSolutionsWidget ?? cookiePrefs.showLayerSolutionsWidget ?? false,
      layerSolutionStyle: (savedSettings.layerSolutionStyle === "bar" || cookiePrefs.layerSolutionStyle === "bar") ? "bar" : "optimal",
      layerFMoveMode: normalizeFMoveMode(savedSettings.layerFMoveMode ?? cookiePrefs.layerFMoveMode, "sledge-only"),
      showCrossSolutionsWidget: savedSettings.showCrossSolutionsWidget ?? cookiePrefs.showCrossSolutionsWidget ?? false,
      showStatsPanel,
      showFreeFaceTurns: Boolean(savedSettings.showFreeFaceTurns ?? cookiePrefs.showFreeFaceTurns ?? false),
      ...(() => {
        const legacyLlMode = (savedSettings.llAnalyticsMode === "2look" || (!savedSettings.llAnalyticsMode && cookiePrefs.llAnalyticsMode === "2look")) ? "2look" : "full";
        const ollMode = (savedSettings.ollMode === "2look" || (!savedSettings.ollMode && cookiePrefs.ollMode === "2look"))
          ? "2look"
          : ((savedSettings.ollMode === "full" || cookiePrefs.ollMode === "full") ? "full" : legacyLlMode);
        const pllMode = (savedSettings.pllMode === "2look" || (!savedSettings.pllMode && cookiePrefs.pllMode === "2look"))
          ? "2look"
          : ((savedSettings.pllMode === "full" || cookiePrefs.pllMode === "full") ? "full" : legacyLlMode);
        return {
          ollMode,
          pllMode,
          llAnalyticsMode: (ollMode === "2look" && pllMode === "2look") ? "2look" : "full"
        };
      })(),
      f2lMode: sanitizeF2lMode(savedSettings.f2lMode ?? cookiePrefs.f2lMode),
      twoByTwoMethod: (() => {
        const rawMethod = savedSettings.twoByTwoMethod ?? cookiePrefs.twoByTwoMethod;
        return ["cll", "auto", "ortega"].includes(rawMethod) ? rawMethod : "cll";
      })(),
      trainSubMode,
      desktopMultiPane: savedSettings.desktopMultiPane ?? cookiePrefs.desktopMultiPane ?? true,
      customEvents,
      timerDrillPreset: savedSettings.timerDrillPreset || "righty",
      turnMetric: sanitizeTurnMetric(savedSettings.turnMetric ?? cookiePrefs.turnMetric),
      doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(savedSettings.doubleTurnDelayMs ?? cookiePrefs.doubleTurnDelayMs),
      postSolveCooldownSec: sanitizePostSolveCooldownSec(savedSettings.postSolveCooldownSec),
      solveLimitMinutes: sanitizeSolveLimitMinutes(savedSettings.solveLimitMinutes, 15),
      solveLimitSound: savedSettings.solveLimitSound !== false,
      layerTargetFaces: Array.isArray(savedSettings.layerTargetFaces) && savedSettings.layerTargetFaces.length
        ? savedSettings.layerTargetFaces
        : ["white"],
      crossTargetFaces: Array.isArray(savedSettings.crossTargetFaces) && savedSettings.crossTargetFaces.length
        ? savedSettings.crossTargetFaces
        : ["white"],
      statsType: (savedSettings.statsType === "recog" || savedSettings.statsType === "cll")
        ? savedSettings.statsType
        : "log",
      caseTagMode: false,
      currentTagFilter: "all",
      sessionLogPageSize: LOG_PAGE_SIZE_OPTIONS.includes(Number(savedSettings.sessionLogPageSize))
        ? Number(savedSettings.sessionLogPageSize)
        : 12,
      sessionLogPage: 1,
      sessions,
      activeSessionId,
      solveTarget,
      allowSessionOverrides: Boolean(savedSettings.allowSessionOverrides === true),
      globalSolveShowCube: savedSettings.globalSolveShowCube !== undefined
        ? Boolean(savedSettings.globalSolveShowCube)
        : (savedSettings.solveShowCube !== undefined ? Boolean(savedSettings.solveShowCube) : true),
      globalSolveInspection: savedSettings.globalSolveInspection !== undefined
        ? Boolean(savedSettings.globalSolveInspection)
        : (savedSettings.solveInspection !== undefined ? Boolean(savedSettings.solveInspection) : true),
      solveShowCube: true,
      solveInspection: true,
      keyboardShortcuts: sanitizeShortcutOverrides(savedSettings.keyboardShortcuts),
      stats: sanitizeStoredStats(readStorageJSON(STORAGE_KEYS.STATS, {}) || {}),
      caseTags: readStorageJSON(STORAGE_KEYS.CASE_TAGS, {}) || {},
      customCllLabels: readStorageJSON(STORAGE_KEYS.CUSTOM_LABELS, {}) || {},
      pblSettings: readStorageJSON(STORAGE_KEYS.PBL_SETTINGS, {}) || {},
      caseAppearances: readSessionStorageJSON(STORAGE_KEYS.APPEARANCES, {}) || {},
      // Live scramble & case context
      currentCaseId: null,
      currentCaseScramble: null,
      scramble: "",
      scrambleMoves: "",
      currentSolveScramble: "",
      lastSolve: activeSession.solves?.length ? activeSession.solves[activeSession.solves.length - 1] : null
    };

    this.syncEffectiveSolveOptions();
    this.loadTrackSelection(currentPuzzle, currentTrackId);
  }

  subscribe(listener) {
    if (typeof listener === "function") this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(event = "change", detail = {}) {
    for (const cb of this.listeners) {
      try { cb(event, detail, this.state); } catch {}
    }
  }

  _emitPersist(section, detail = {}) {
    if (this._isHydrating) return;
    this.notify("persist", { section, ...detail });
  }

  async whenIdbHydrated() {
    if (!isIndexedDbAvailable() || this._idbHydrated) return;
    if (this._idbHydratePromise) {
      try { await this._idbHydratePromise; } catch {}
    }
  }

  getActiveSession() {
    return this.state.sessions.find(s => s.id === this.state.activeSessionId) || this.state.sessions[0];
  }

  getSolves() {
    return this.getActiveSession().solves || [];
  }

  appendSolve(sessionId, solve) {
    const s = this.state;
    let session = s.sessions.find(item => item.id === sessionId &&
      (item.puzzle || "222") === solve.puzzle && (item.target || "full") === solve.target);
    if (!session) {
      // The original session may have been removed or retargeted in another tab.
      const result = resolveSessionForTarget(s.sessions, "", solve.puzzle, solve.target, { timingMode: solve.timingMode });
      session = result.session;
      if (result.action === "created") s.sessions.push(session);
      if (s.currentPuzzle === solve.puzzle && s.solveTarget === solve.target) {
        s.activeSessionId = session.id;
      }
    }
    const solves = session.solves || [];
    solves.push(solve);
    if (Number.isFinite(MAX_SOLVES) && solves.length > MAX_SOLVES) {
      solves.splice(0, solves.length - MAX_SOLVES);
    }
    if (session.id === s.activeSessionId) s.lastSolve = solve;
    this.setSolves(solves, session, { appended: true });
    if (isIndexedDbAvailable()) {
      this._pendingAppends.set(solve.uid, { sessionId: session.id, solve });
      void this.whenIdbHydrated().then(async () => {
        if (this._idbHydrated && await waitForSessionWrites()) this._pendingAppends.delete(solve.uid);
      });
    }
  }

  // A navigation can abort a transaction after the time is shown. Only
  // journal uncommitted solves in this tab, and never replay a deleted time.
  savePendingAppends() {
    const pending = [...this._pendingAppends.values()].filter(({ sessionId, solve }) =>
      this.state.sessions.find(item => item.id === sessionId)?.solves?.some(s => s.uid === solve.uid));
    if (pending.length) writeSessionStorageJSON("cll_pending_appends", pending);
  }

  async recoverPendingAppends() {
    if (!this._idbHydrated) return;
    const pending = readSessionStorageJSON("cll_pending_appends", []);
    if (!Array.isArray(pending) || !pending.length) return;
    for (const { sessionId, solve } of pending) {
      if (!solve?.uid || !Number.isFinite(solve.ms)) continue;
      if (this.state.sessions.some(session => session.solves?.some(s => s.uid === solve.uid))) continue;
      this.appendSolve(sessionId, solve);
    }
    if (await waitForSessionWrites()) writeSessionStorageJSON("cll_pending_appends", []);
  }

  setSolves(nextSolves, sess = this.getActiveSession(), { appended = false } = {}) {
    updateSolveSummary(nextSolves, appended);
    sess.solves = nextSolves;
    sess.lastUsedAt = Date.now();
    this.saveSessions({ silent: true });
    if (!isIndexedDbAvailable()) {
      writeStorageJSON(STORAGE_KEYS.SOLVES, Array.isArray(nextSolves) ? nextSolves.slice(-200) : []);
    }
    this._emitPersist("solves", { sessionId: sess.id });
  }

  setSessionDropdownVisible(sessId, visible) {
    const sess = this.state.sessions.find(s => s.id === sessId);
    if (!sess) return false;
    sess.hiddenFromDropdown = !visible;
    sess.updatedAt = Date.now();
    this.saveSessions();
    this.notify("sessions", { sessionId: sessId, hiddenFromDropdown: sess.hiddenFromDropdown });
    return true;
  }

  saveSessions({ silent = false } = {}) {
    if (isIndexedDbAvailable()) {
      if (!this._idbHydrated) {
        this._sessionsModifiedBeforeIdbHydrate = true;
        setActiveSessionId(this.state.activeSessionId);
        if (this._idbReadError) {
          saveSessions(this.state.sessions);
          void this.hydrateFromIndexedDb();
        }
        if (!silent) this._emitPersist("sessions");
        return;
      }
      const shouldBroadcast = !this._isHydrating;
      void saveSessionsToIdb(this.state.sessions, () => {
        void this.reloadSessionsFromExternalTab();
      }).then(ok => {
        if (!ok) {
          this.notify("storageError", { section: "sessions" });
        } else if (shouldBroadcast) {
          this._broadcastSessionsUpdated();
        }
      });
    } else {
      saveSessions(this.state.sessions);
      if (!this._isHydrating) {
        this._broadcastSessionsUpdated();
      }
    }
    setActiveSessionId(this.state.activeSessionId);
    if (!silent) this._emitPersist("sessions");
  }

  _broadcastSessionsUpdated() {
    const payload = {
      type: "sessions_updated",
      tabId: this._tabId,
      activeSessionId: this.state.activeSessionId,
      ts: Date.now()
    };
    if (this._crossTabChannel) {
      try {
        this._crossTabChannel.postMessage(payload);
        return;
      } catch {}
    }
    if (typeof window !== "undefined") {
      try {
        window.localStorage?.setItem("cll_cross_tab_ping", JSON.stringify(payload));
      } catch {}
    }
  }

  // A resumed tab can save settings or start a Drive sync before its storage
  // event arrives. Only adopt the shared mode if this tab has no unsaved edit.
  refreshStoredTheme() {
    if (this.state.darkMode !== this._savedDarkMode) return;
    const mode = readStorageJSON(STORAGE_KEYS.DARK_MODE, null);
    if (typeof mode !== "boolean" || mode === this._savedDarkMode) return;
    this._savedDarkMode = this.state.darkMode = mode;
    this.notify("theme", { darkMode: mode, source: "cross-tab" });
  }

  initCrossTabSync() {
    if (this._crossTabChannel || this._onCrossTabStorage) return;
    if (typeof BroadcastChannel === "function") {
      try {
        const ch = new BroadcastChannel("cubing_cc_cross_tab");
        ch.onmessage = (e) => {
          const msg = e?.data;
          if (msg?.type === "sessions_updated" && msg.tabId && msg.tabId !== this._tabId) {
            void this.reloadSessionsFromExternalTab(msg.activeSessionId || "");
          }
        };
        this._crossTabChannel = ch;
      } catch {}
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      this._onCrossTabStorage = (e) => {
        if (e?.key === STORAGE_KEYS.DARK_MODE) {
          this.refreshStoredTheme();
          return;
        }
        if (e?.key !== "cll_cross_tab_ping" || !e.newValue) return;
        try {
          const msg = JSON.parse(e.newValue);
          if (msg?.type === "sessions_updated" && msg.tabId && msg.tabId !== this._tabId) {
            void this.reloadSessionsFromExternalTab(msg.activeSessionId || "");
          }
        } catch {}
      };
      window.addEventListener("storage", this._onCrossTabStorage);
    }
  }

  destroyCrossTabSync() {
    if (this._crossTabChannel) {
      try { this._crossTabChannel.close(); } catch {}
      this._crossTabChannel = null;
    }
    if (this._onCrossTabStorage && typeof window !== "undefined" && typeof window.removeEventListener === "function") {
      window.removeEventListener("storage", this._onCrossTabStorage);
    }
    this._onCrossTabStorage = null;
  }

  async reloadSessionsFromExternalTab(incomingActiveId = "") {
    if (this._isHydrating) return false;
    const res = isIndexedDbAvailable()
      ? await loadSessionsFromIdbOnly()
      : { ok: true, sessions: loadSessions() };
    if (!res.ok || !Array.isArray(res.sessions) || res.sessions.length === 0) {
      return false;
    }

    this._isHydrating = true;
    try {
      const s = this.state;
      s.sessions = res.sessions;
      const keepCurrent = res.sessions.find(sess => sess && sess.id === s.activeSessionId) || null;
      const incomingMatch = incomingActiveId
        ? res.sessions.find(sess => sess && sess.id === incomingActiveId) || null
        : null;
      const activeSession = keepCurrent
        || ((incomingMatch && (incomingMatch.puzzle || "222") === s.currentPuzzle) ? incomingMatch : null)
        || pickMostRecentSession(res.sessions, { puzzle: s.currentPuzzle, target: s.solveTarget })
        || res.sessions[0];
      s.activeSessionId = activeSession.id;
      setActiveSessionId(activeSession.id);
      s.lastSolve = activeSession.solves?.length ? activeSession.solves[activeSession.solves.length - 1] : null;
      s.sessionLogPage = 1;
      this.syncEffectiveSolveOptions();
    } finally {
      this._isHydrating = false;
    }
    this.notify("hydrate", { source: "cross-tab" });
    return true;
  }

  selectOrCreateSessionForTarget(targetId, timingMode = null, inputMode = null) {
    const s = this.state;
    const puzzle = s.currentPuzzle || "222";
    const target = targetId || "full";
    const puzzleShortName = PUZZLES[puzzle]?.shortName || puzzle;
    const targetLabel = getSolveTargetLabel(puzzle, target);
    const result = resolveSessionForTarget(
      s.sessions,
      s.activeSessionId,
      puzzle,
      target,
      { puzzleShortName, targetLabel, timingMode, inputMode }
    );
    if (result.action === "created") {
      s.sessions.push(result.session);
    }
    const sess = result.session;
    sess.lastUsedAt = Date.now();
    s.activeSessionId = sess.id;
    s.solveTarget = target;
    this.syncEffectiveSolveOptions();
    s.sessionLogPage = 1;
    const solves = Array.isArray(sess.solves) ? sess.solves : [];
    s.lastSolve = solves.length ? solves[solves.length - 1] : null;
    this.saveSessions();
    this.saveSettings();
    return result;
  }

  splitSessionByTarget(sessionId = this.state.activeSessionId) {
    const s = this.state;
    const sess = s.sessions.find(item => item.id === sessionId);
    if (!sess) return { canSplit: false, movedCount: 0, destinations: [], createdSessions: [] };
    const puzzle = sess.puzzle || s.currentPuzzle || "222";
    const puzzleShortName = PUZZLES[puzzle]?.shortName || puzzle;
    const result = splitSessionByTarget(s.sessions, sessionId, {
      puzzleShortName,
      getPuzzleShortName: (pid) => PUZZLES[pid]?.shortName || pid,
      getTargetLabel: (t, pid) => getSolveTargetLabel(pid || puzzle, t)
    });
    if (!result.canSplit) return result;
    if (result.createdSessions.length > 0) {
      s.sessions.push(...result.createdSessions);
    }
    const activeSess = this.getActiveSession();
    if (activeSess) {
      s.solveTarget = activeSess.target || "full";
      const solves = Array.isArray(activeSess.solves) ? activeSess.solves : [];
      s.lastSolve = solves.length ? solves[solves.length - 1] : null;
      s.sessionLogPage = 1;
    }
    this.saveSessions();
    this.saveSettings();
    return result;
  }

  restructureSessionsByTarget(opts = {}) {
    const s = this.state;
    const result = restructureSessionsByTarget(s.sessions, {
      ...opts,
      getPuzzleShortName: (pid) => PUZZLES[pid]?.shortName || pid,
      getTargetLabel: (t, pid) => getSolveTargetLabel(pid || s.currentPuzzle || "222", t)
    });
    if (!result.changed) return result;
    s.sessions = result.sessions;
    const active = s.sessions.find(item => item && item.id === s.activeSessionId) || s.sessions[0] || null;
    if (active) {
      s.activeSessionId = active.id;
      if ((active.puzzle || "222") === (s.currentPuzzle || "222")) {
        s.solveTarget = active.target || "full";
      }
      const solves = Array.isArray(active.solves) ? active.solves : [];
      s.lastSolve = solves.length ? solves[solves.length - 1] : null;
    }
    this.syncEffectiveSolveOptions?.();
    this.saveSessions();
    this.saveSettings();
    return result;
  }

  getLayerSession() {
    return this.state.sessions.find(s => s.id === "layer") || this.getActiveSession();
  }

  getLayerSolves() {
    return this.getLayerSession().solves || [];
  }

  saveLayerSolves(nextLayerSolves) {
    const sess = this.state.sessions.find(s => s.id === "layer");
    if (sess) {
      sess.solves = nextLayerSolves;
      this.saveSessions({ silent: true });
    }
    if (!isIndexedDbAvailable()) {
      writeStorageJSON(STORAGE_KEYS.LAYER_SOLVES, nextLayerSolves);
    }
    this._emitPersist("layerSolves");
  }

  loadTrackSelection(puzzleId = this.state.currentPuzzle, trackId = this.state.currentTrackId) {
    const track = getTrack(puzzleId, trackId);
    if (!track || !track.cases || track.cases.length === 0) {
      this.state.selectedCases = new Set();
      return;
    }
    const validIds = new Set(track.cases.map(c => c.id));
    const key = trackSelectionKey(puzzleId, trackId);
    const saved = this.state.selectedByTrack[key];
    if (Array.isArray(saved)) {
      const filtered = saved.filter(id => validIds.has(id));
      // Allow intentional empty selection if user cleared all, unless key has never been initialized
      this.state.selectedCases = new Set(filtered);
    } else {
      const allIds = [...validIds];
      this.state.selectedByTrack[key] = allIds;
      this.state.selectedCases = new Set(allIds);
    }
  }

  setSelection(nextSet, { persist = true } = {}) {
    const track = getTrack(this.state.currentPuzzle, this.state.currentTrackId);
    const validIds = track?.cases?.length ? new Set(track.cases.map(c => c.id)) : null;
    const arr = [...nextSet].filter(id => !validIds || validIds.has(id));
    this.state.selectedCases = new Set(arr);
    const key = trackSelectionKey(this.state.currentPuzzle, this.state.currentTrackId);
    this.state.selectedByTrack[key] = arr;
    if (persist) this.saveSettings();
    this.notify("selection", { selectedCases: this.state.selectedCases });
  }

  ensureTrackSelection() {
    const track = getTrack(this.state.currentPuzzle, this.state.currentTrackId);
    if (!track || !track.cases || track.cases.length === 0) return;
    const trackIds = new Set(track.cases.map(c => c.id));
    const hasAny = [...this.state.selectedCases].some(id => trackIds.has(id));
    if (!hasAny) {
      this.setSelection(trackIds);
    }
  }

  saveCaseAppearances() {
    writeSessionStorageJSON(STORAGE_KEYS.APPEARANCES, this.state.caseAppearances);
  }

  resetCaseAppearances() {
    this.state.caseAppearances = {};
    this.saveCaseAppearances();
  }

  saveCaseTags() {
    writeStorageJSON(STORAGE_KEYS.CASE_TAGS, this.state.caseTags);
    this._emitPersist("caseTags");
  }

  getCaseTag(caseId) {
    return this.state.caseTags[caseId] || "none";
  }

  setCaseTag(caseId, tag) {
    if (!["none", "learning", "review", "mastered"].includes(tag)) return;
    if (tag === "none") delete this.state.caseTags[caseId];
    else this.state.caseTags[caseId] = tag;
    this.saveCaseTags();
    this.notify("casetag", { caseId, tag });
  }

  cycleCaseTag(caseId) {
    const cur = this.getCaseTag(caseId);
    const next = cur === "none" ? "learning" : cur === "learning" ? "review" : cur === "review" ? "mastered" : "none";
    this.setCaseTag(caseId, next);
  }

  saveCustomCllLabels() {
    writeStorageJSON(STORAGE_KEYS.CUSTOM_LABELS, this.state.customCllLabels);
    this._emitPersist("customLabels");
  }

  getCllCaseSolutionDisplay(caseObj) {
    if (!caseObj) return "";
    return this.state.customCllLabels[caseObj.id] || caseObj.solution || caseObj.algs?.[0]?.note || caseObj.solutionAlg || caseObj.algs?.[0]?.alg || "";
  }

  setCllCaseSolutionDisplay(caseId, customLabel) {
    if (!customLabel || customLabel.trim() === "") {
      delete this.state.customCllLabels[caseId];
    } else {
      this.state.customCllLabels[caseId] = customLabel.trim();
    }
    this.saveCustomCllLabels();
    this.notify("customlabel", { caseId });
  }

  savePblSettings() {
    writeStorageJSON(STORAGE_KEYS.PBL_SETTINGS, this.state.pblSettings);
    this._emitPersist("pblSettings");
  }

  getPblCaseSelectedAlg(caseObj) {
    const cleanId = String(caseObj?.id || "").replace(/^ortega-pbl-/, "");
    const caseSetting = this.state.pblSettings[caseObj.id] || this.state.pblSettings[cleanId];
    if (caseSetting && caseSetting.selectedAlgId) {
      const found = (caseObj.algs || []).find(a => a.id === caseSetting.selectedAlgId);
      if (found) return found;
    }
    return caseObj.algs?.[0];
  }

  getPblAlgDisplayLabel(caseId, algObj) {
    const cleanId = String(caseId || "").replace(/^ortega-pbl-/, "");
    const custom = this.state.pblSettings[caseId]?.customLabels?.[algObj.id]
      || this.state.pblSettings[cleanId]?.customLabels?.[algObj.id]
      || this.state.customCllLabels[`${caseId}:${algObj.id}`]
      || this.state.customCllLabels[`${cleanId}:${algObj.id}`];
    return custom || algObj.label || algObj.note || algObj.alg;
  }

  saveStats({ silent = false } = {}) {
    writeStorageJSON(STORAGE_KEYS.STATS, this.state.stats);
    if (!silent) this._emitPersist("stats");
  }

  getCaseStat(puzzle = this.state.currentPuzzle, trackId = this.state.currentTrackId, caseId) {
    if (!this.state.stats) return { shown: 0, correct: 0 };
    if (this.state.stats[puzzle]?.[trackId]?.[caseId]) {
      return this.state.stats[puzzle][trackId][caseId];
    }
    if (this.state.stats[caseId] && typeof this.state.stats[caseId].shown === "number") {
      return this.state.stats[caseId];
    }
    return { shown: 0, correct: 0 };
  }

  recordCaseStat(puzzle = this.state.currentPuzzle, trackId = this.state.currentTrackId, caseId, isCorrect) {
    if (!caseId) return;
    const stats = this.state.stats || (this.state.stats = {});
    if (!stats[puzzle]) stats[puzzle] = {};
    if (!stats[puzzle][trackId]) stats[puzzle][trackId] = {};
    if (!stats[puzzle][trackId][caseId]) {
      const existing = this.getCaseStat(puzzle, trackId, caseId);
      stats[puzzle][trackId][caseId] = { shown: existing.shown, correct: existing.correct };
    }
    const entry = stats[puzzle][trackId][caseId];
    entry.shown++;
    if (isCorrect) entry.correct++;
    if (puzzle === "222" && trackId === "cll") {
      stats[caseId] = { shown: entry.shown, correct: entry.correct };
    }
    this.saveStats();
  }

  resetRecognitionStats(puzzle = this.state.currentPuzzle, trackId = this.state.currentTrackId) {
    if (!this.state.stats) return;
    if (this.state.stats[puzzle]?.[trackId]) {
      delete this.state.stats[puzzle][trackId];
    }
    if (puzzle === "222" && trackId === "cll") {
      CASE_IDS.forEach(id => delete this.state.stats[id]);
    }
    this.resetCaseAppearances();
    this.saveStats({ silent: true });
    this._emitPersist("resetStats", { puzzle, trackId });
  }

  resetAllRecognitionStats() {
    this.state.stats = {};
    this.resetCaseAppearances();
    this.saveStats({ silent: true });
    this._emitPersist("resetStats", { all: true });
  }

  setOhHand(hand) {
    const next = hand === "right" ? "right" : "left";
    if (this.state.ohHand === next) return;
    this.state.ohHand = next;
    this.saveSettings();
    this.notify("ohHand", { ohHand: next });
  }

  setOhTableAbuse(enabled) {
    const next = Boolean(enabled);
    if (this.state.ohTableAbuse === next) return;
    this.state.ohTableAbuse = next;
    this.saveSettings();
    this.notify("ohTableAbuse", { ohTableAbuse: next });
  }

  setInspectionAudioMode(mode) {
    const next = mode === "off" || mode === "beep" || mode === "voice" ? mode : "voice";
    if (this.state.inspectionAudioMode === next) return;
    this.state.inspectionAudioMode = next;
    this.saveSettings();
    this.notify("inspectionAudioMode", { inspectionAudioMode: next });
  }

  setPostSolveCooldownSec(sec) {
    const next = sanitizePostSolveCooldownSec(sec, this.state.postSolveCooldownSec);
    if (this.state.postSolveCooldownSec === next) return next;
    this.state.postSolveCooldownSec = next;
    this.saveSettings();
    this.notify("postSolveCooldownSec", { postSolveCooldownSec: next });
    return next;
  }

  setTurnMetric(metric) {
    const next = sanitizeTurnMetric(metric, this.state.turnMetric);
    if (this.state.turnMetric === next) return next;
    this.state.turnMetric = next;
    this.saveSettings();
    this.notify("turnMetric", { turnMetric: next, doubleTurnDelayMs: this.state.doubleTurnDelayMs });
    return next;
  }

  setDoubleTurnDelayMs(ms) {
    const next = sanitizeDoubleTurnDelayMs(ms, this.state.doubleTurnDelayMs);
    if (this.state.doubleTurnDelayMs === next) return next;
    this.state.doubleTurnDelayMs = next;
    this.saveSettings();
    this.notify("turnMetric", { turnMetric: this.state.turnMetric, doubleTurnDelayMs: next });
    return next;
  }

  setThemeColors(section, partial, { save = true } = {}) {
    if (!["light", "dark", "bld"].includes(section) || !partial || typeof partial !== "object") return;
    const current = sanitizeThemeColors(this.state.themeColors);
    const mergedSection = { ...current[section], ...partial };
    const next = sanitizeThemeColors({ ...current, [section]: mergedSection });
    this.state.themeColors = next;
    applyThemeColorsToCss(next, Boolean(this.state.darkMode));
    if (save) this.saveSettings();
    this.notify("themeColors", { section, themeColors: next });
  }

  resetThemeColors(section) {
    if (section && ["light", "dark", "bld"].includes(section)) {
      const current = sanitizeThemeColors(this.state.themeColors);
      const next = sanitizeThemeColors({ ...current, [section]: { ...DEFAULT_THEME_COLORS[section] } });
      this.state.themeColors = next;
      applyThemeColorsToCss(next, Boolean(this.state.darkMode));
      this.saveSettings();
      this.notify("themeColors", { section, themeColors: next });
      return;
    }
    const next = sanitizeThemeColors(DEFAULT_THEME_COLORS);
    this.state.themeColors = next;
    applyThemeColorsToCss(next, Boolean(this.state.darkMode));
    this.saveSettings();
    this.notify("themeColors", { section: "all", themeColors: next });
  }

  setSimSpeed(speed) {
    const next = Number(speed);
    if (!SIM_SPEED_OPTIONS.includes(next) || this.state.simSpeed === next) return;
    this.state.simSpeed = next;
    this.saveSettings();
    this.notify("simSpeed", { simSpeed: next });
  }

  setStatsDisplayMode(mode) {
    const next = mode === "none" ? "none" : mode === "basic" ? "basic" : "advanced";
    const nextAdv = next === "advanced";
    const nextShow = next !== "none";
    const nextPanelVis = next === "none"
      ? "hidden"
      : (this.state.statsPanelVisibility === "hidden" ? "always" : (this.state.statsPanelVisibility || "always"));
    if (
      this.state.statsDisplayMode === next &&
      Boolean(this.state.advancedMode) === nextAdv &&
      (this.state.showStatsPanel !== false) === nextShow &&
      this.state.statsPanelVisibility === nextPanelVis
    ) return;
    this.state.statsDisplayMode = next;
    this.state.advancedMode = nextAdv;
    this.state.showStatsPanel = nextShow;
    this.state.statsPanelVisibility = nextPanelVis;
    this.saveSettings();
    this.notify("advancedMode", { advancedMode: nextAdv, statsDisplayMode: next });
    this.notify("widgetVisibility", { key: "showStatsPanel", enabled: nextShow, statsPanelVisibility: nextPanelVis });
  }

  setStatsPanelVisibility(vis) {
    const next = vis === "hidden" ? "hidden" : vis === "solve-only" ? "solve-only" : "always";
    const nextShow = next !== "hidden";
    if (this.state.statsPanelVisibility === next && (this.state.showStatsPanel !== false) === nextShow) return;
    this.state.statsPanelVisibility = next;
    this.state.showStatsPanel = nextShow;
    if (nextShow && this.state.statsDisplayMode === "none") {
      this.state.statsDisplayMode = this.state.advancedMode ? "advanced" : "basic";
    }
    this.saveSettings();
    this.notify("widgetVisibility", { key: "showStatsPanel", enabled: nextShow, statsPanelVisibility: next });
  }

  setVisibleEvents(eventIds) {
    const next = sanitizeVisibleEvents(eventIds, false);
    if (!next.length) return false;
    this.state.visibleEvents = next;
    this.state.showExtraWcaEvents = next.some(id => !DEFAULT_VISIBLE_EVENTS.includes(id));
    this.saveSettings();
    this.notify("visibleEvents", { visibleEvents: [...next] });
    return true;
  }

  toggleVisibleEvent(id, enabled) {
    if (!ALL_BUILTIN_EVENT_IDS.includes(id)) return false;
    const current = Array.isArray(this.state.visibleEvents) && this.state.visibleEvents.length
      ? this.state.visibleEvents
      : [...DEFAULT_VISIBLE_EVENTS];
    const nextSet = new Set(current);
    if (enabled) nextSet.add(id);
    else nextSet.delete(id);
    if (nextSet.size === 0) return false;
    return this.setVisibleEvents([...nextSet]);
  }

  setAdvancedMode(enabled) {
    const next = Boolean(enabled);
    const nextDisplay = next ? "advanced" : "basic";
    const nextPanelVis = this.state.statsPanelVisibility === "hidden" ? "always" : (this.state.statsPanelVisibility || "always");
    if (
      Boolean(this.state.advancedMode) === next &&
      this.state.statsDisplayMode === nextDisplay &&
      this.state.showStatsPanel !== false &&
      this.state.statsPanelVisibility === nextPanelVis
    ) return;
    this.state.advancedMode = next;
    this.state.showStatsPanel = true;
    this.state.statsDisplayMode = nextDisplay;
    this.state.statsPanelVisibility = nextPanelVis;
    this.saveSettings();
    this.notify("advancedMode", { advancedMode: next, statsDisplayMode: nextDisplay });
  }

  setFocusMode(enabled) {
    const next = Boolean(enabled);
    if (Boolean(this.state.focusMode) === next) return;
    this.state.focusMode = next;
    this.notify("focusMode", { focusMode: next });
  }

  setWidgetVisibility(key, enabled) {
    if (!["showLayerSolutionsWidget", "showCrossSolutionsWidget", "showStatsPanel", "showFreeFaceTurns"].includes(key)) return;
    const next = Boolean(enabled);
    if (Boolean(this.state[key]) === next) return;
    this.state[key] = next;
    if (key === "showStatsPanel") {
      this.state.statsDisplayMode = next ? (this.state.advancedMode ? "advanced" : "basic") : "none";
      this.state.statsPanelVisibility = next
        ? (this.state.statsPanelVisibility === "hidden" ? "always" : (this.state.statsPanelVisibility || "always"))
        : "hidden";
    }
    this.saveSettings();
    this.notify("widgetVisibility", { key, enabled: next });
  }

  setLayerSolutionStyle(nextStyle) {
    const normalized = nextStyle === "bar" ? "bar" : "optimal";
    if (this.state.layerSolutionStyle === normalized) return;
    this.state.layerSolutionStyle = normalized;
    this.saveSettings();
    this.notify("layerSolutionStyle", { layerSolutionStyle: normalized });
  }

  setLayerFMoveMode(nextMode) {
    const normalized = normalizeFMoveMode(nextMode, "sledge-only");
    if (this.state.layerFMoveMode === normalized) return;
    this.state.layerFMoveMode = normalized;
    this.saveSettings();
    this.notify("layerFMoveMode", { layerFMoveMode: normalized });
  }

  setShowReflection(enabled) {
    const next = Boolean(enabled);
    if (Boolean(this.state.showReflection) === next) return;
    this.state.showReflection = next;
    this.saveSettings();
    this.notify("reflection", { showReflection: next });
  }

  syncEffectiveSolveOptions() {
    const s = this.state;
    const sess = this.getActiveSession?.();
    if (s.allowSessionOverrides && sess) {
      s.solveShowCube = sess.showCube !== undefined ? Boolean(sess.showCube) : Boolean(s.globalSolveShowCube);
      s.solveInspection = sess.inspection !== undefined ? Boolean(sess.inspection) : Boolean(s.globalSolveInspection);
    } else {
      s.solveShowCube = Boolean(s.globalSolveShowCube);
      s.solveInspection = Boolean(s.globalSolveInspection);
    }
  }

  setAllowSessionOverrides(enabled) {
    const next = Boolean(enabled);
    this.state.allowSessionOverrides = next;
    this.syncEffectiveSolveOptions();
    this.saveSettings();
    this.notify("solveOptions", {
      allowSessionOverrides: next,
      solveShowCube: this.state.solveShowCube,
      solveInspection: this.state.solveInspection
    });
  }

  setSolveShowCube(enabled) {
    const next = Boolean(enabled);
    this.state.solveShowCube = next;
    if (this.state.allowSessionOverrides) {
      const sess = this.getActiveSession?.();
      if (sess) {
        sess.showCube = next;
        sess.updatedAt = Date.now();
        this.saveSessions();
      }
    } else {
      this.state.globalSolveShowCube = next;
    }
    this.saveSettings();
    this.notify("solveOptions", { solveShowCube: next });
  }

  setSolveInspection(enabled) {
    const next = Boolean(enabled);
    this.state.solveInspection = next;
    if (this.state.allowSessionOverrides) {
      const sess = this.getActiveSession?.();
      if (sess) {
        sess.inspection = next;
        sess.updatedAt = Date.now();
        this.saveSessions();
      }
    } else {
      this.state.globalSolveInspection = next;
    }
    this.saveSettings();
    this.notify("solveOptions", { solveInspection: next });
  }

  setOllMode(mode) {
    const next = mode === "2look" ? "2look" : "full";
    if (this.state.ollMode === next) return;
    this.state.ollMode = next;
    this.state.llAnalyticsMode = (this.state.ollMode === "2look" && this.state.pllMode === "2look") ? "2look" : "full";
    this.saveSettings();
    this.notify("llAnalyticsMode", {
      ollMode: this.state.ollMode,
      pllMode: this.state.pllMode,
      llAnalyticsMode: this.state.llAnalyticsMode
    });
  }

  setPllMode(mode) {
    const next = mode === "2look" ? "2look" : "full";
    if (this.state.pllMode === next) return;
    this.state.pllMode = next;
    this.state.llAnalyticsMode = (this.state.ollMode === "2look" && this.state.pllMode === "2look") ? "2look" : "full";
    this.saveSettings();
    this.notify("llAnalyticsMode", {
      ollMode: this.state.ollMode,
      pllMode: this.state.pllMode,
      llAnalyticsMode: this.state.llAnalyticsMode
    });
  }

  setLlAnalyticsMode(mode) {
    const next = mode === "2look" ? "2look" : "full";
    if (this.state.llAnalyticsMode === next && this.state.ollMode === next && this.state.pllMode === next) return;
    this.state.ollMode = next;
    this.state.pllMode = next;
    this.state.llAnalyticsMode = next;
    this.saveSettings();
    this.notify("llAnalyticsMode", {
      ollMode: next,
      pllMode: next,
      llAnalyticsMode: next
    });
  }

  setF2lMode(mode) {
    const next = sanitizeF2lMode(mode);
    if (this.state.f2lMode === next) return;
    this.state.f2lMode = next;
    this.saveSettings();
    this.notify("f2lMode", { f2lMode: next });
  }

  setTwoByTwoMethod(method) {
    const next = ["cll", "auto", "ortega"].includes(method) ? method : "cll";
    if (this.state.twoByTwoMethod === next) return;
    this.state.twoByTwoMethod = next;
    this.saveSettings();
    this.notify("twoByTwoMethod", { twoByTwoMethod: next });
  }

  isExperimentalEnabled(featureId) {
    return isExperimentalEnabled(this.state, featureId);
  }

  setExperimentalFeature(featureId, enabled) {
    if (!EXPERIMENTAL_FEATURE_IDS.includes(featureId)) return false;
    const next = Boolean(enabled);
    const currentMap = sanitizeExperimentalFeatures(this.state.experimentalFeatures, this.state.betaFeatures, this.state.experimentalAllEnabled);
    if (Boolean(currentMap[featureId]) === next) return false;
    currentMap[featureId] = next;
    this.state.experimentalFeatures = currentMap;
    this.state.experimentalAllEnabled = EXPERIMENTAL_FEATURE_IDS.every(id => Boolean(currentMap[id]));
    this.state.betaFeatures = EXPERIMENTAL_FEATURE_IDS.some(id => Boolean(currentMap[id]));
    this.saveSettings();
    this.notify("betaFeatures", {
      betaFeatures: this.state.betaFeatures,
      experimentalAllEnabled: this.state.experimentalAllEnabled,
      experimentalFeatures: { ...currentMap }
    });
    return true;
  }

  setAllExperimentalFeatures(enabled) {
    const next = Boolean(enabled);
    const currentMap = sanitizeExperimentalFeatures(this.state.experimentalFeatures, this.state.betaFeatures, this.state.experimentalAllEnabled);
    const changed = EXPERIMENTAL_FEATURE_IDS.some(id => Boolean(currentMap[id]) !== next) ||
      Boolean(this.state.experimentalAllEnabled) !== next ||
      Boolean(this.state.betaFeatures) !== next;
    if (!changed) return false;
    const nextMap = { ...currentMap };
    for (const id of Object.keys(nextMap)) {
      nextMap[id] = next;
    }
    for (const id of EXPERIMENTAL_FEATURE_IDS) {
      nextMap[id] = next;
    }
    this.state.experimentalFeatures = nextMap;
    this.state.experimentalAllEnabled = next;
    this.state.betaFeatures = next;
    this.saveSettings();
    this.notify("betaFeatures", {
      betaFeatures: next,
      experimentalAllEnabled: next,
      experimentalFeatures: { ...nextMap }
    });
    return true;
  }

  setBetaFeatures(enabled) {
    return this.setAllExperimentalFeatures(enabled);
  }

  setTrainingBottomFaces(faces) {
    const next = sanitizeTrainingBottomFaces(faces, ["white"]);
    const prev = sanitizeTrainingBottomFaces(this.state.trainingBottomFaces, ["white"]);
    if (prev.length === next.length && prev.every((f, i) => f === next[i])) return;
    this.state.trainingBottomFaces = next;
    this.state.alwaysWhiteBottom = next.length === 1 && next[0] === "white";
    this.saveSettings();
    this.notify("trainingBottomFaces", { trainingBottomFaces: next });
  }

  setTrainSubMode(subMode) {
    const next = sanitizeTrainSubMode(subMode);
    if (this.state.trainSubMode === next) return;
    this.state.trainSubMode = next;
    this.saveSettings();
    this.notify("trainSubMode", { trainSubMode: next });
  }

  setDesktopMultiPane(enabled) {
    const next = Boolean(enabled);
    if (Boolean(this.state.desktopMultiPane) === next) return;
    this.state.desktopMultiPane = next;
    this.saveSettings();
    this.notify("desktopMultiPane", { desktopMultiPane: next });
  }

  setSolveLimitMinutes(minutes) {
    const next = sanitizeSolveLimitMinutes(minutes, this.state.solveLimitMinutes || 15);
    if (this.state.solveLimitMinutes === next) return next;
    this.state.solveLimitMinutes = next;
    this.saveSettings();
    this.notify("solveLimitMinutes", { solveLimitMinutes: next });
    return next;
  }

  setSolveLimitSound(enabled) {
    const next = Boolean(enabled);
    if (Boolean(this.state.solveLimitSound) === next) return next;
    this.state.solveLimitSound = next;
    this.saveSettings();
    this.notify("solveLimitSound", { solveLimitSound: next });
    return next;
  }

  addCustomEvent({ name, shortName = "", scrambleType = "none" } = {}) {
    const cleanName = String(name || "").trim().slice(0, 32);
    if (!cleanName) return null;
    const cleanShort = String(shortName || cleanName).trim().slice(0, 12) || cleanName.slice(0, 12);
    const cleanType = CUSTOM_EVENT_SCRAMBLE_TYPES.includes(scrambleType) ? scrambleType : "none";
    const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "event";
    const existingIds = new Set((this.state.customEvents || []).map(e => e.id));
    let id = `custom-${slug}`;
    let counter = 2;
    while (existingIds.has(id) || (PUZZLES[id] && !PUZZLES[id].isCustomEvent)) {
      id = `custom-${slug}-${counter++}`;
    }
    const entry = {
      id,
      name: cleanName,
      shortName: cleanShort,
      scrambleType: cleanType
    };
    this.state.customEvents = sanitizeCustomEvents([...(this.state.customEvents || []), entry]);
    syncCustomEventsToRegistry(this.state.customEvents);
    this.saveSettings();
    this.notify("customEvents", { added: entry });
    return entry;
  }

  removeCustomEvent(eventId) {
    const list = this.state.customEvents || [];
    const next = list.filter(ev => ev.id !== eventId);
    if (next.length === list.length) return false;
    this.state.customEvents = next;
    syncCustomEventsToRegistry(next);
    this.saveSettings();
    this.notify("customEvents", { removedId: eventId });
    return true;
  }

  getKeyboardShortcuts() {
    return getEffectiveShortcutsMap(this.state.keyboardShortcuts);
  }

  setKeyboardShortcut(actionId, combo = "") {
    const res = assignShortcutOverride(this.state.keyboardShortcuts, actionId, combo);
    if (res.reserved) return res;
    this.state.keyboardShortcuts = res.next;
    this.saveSettings();
    this.notify("shortcuts", { actionId, combo, replacedActionId: res.replacedActionId });
    return res;
  }

  resetKeyboardShortcuts() {
    this.state.keyboardShortcuts = {};
    this.saveSettings();
    this.notify("shortcuts", { reset: true });
  }

  getSettingsPayload() {
    return buildSettingsPayload(this.state);
  }

  saveSettings() {
    const s = this.state;
    if (s.darkMode !== this._savedDarkMode) {
      // Only a real theme change may replace this small, independent preference.
      writeStorageJSON(STORAGE_KEYS.DARK_MODE, s.darkMode);
      this._savedDarkMode = s.darkMode;
    } else {
      this.refreshStoredTheme();
    }
    const payload = this.getSettingsPayload();
    const settingsSaved = writeStorageJSON(STORAGE_KEYS.SETTINGS, payload);
    setActiveSessionId(s.activeSessionId);
    const expSaved = writeStorageJSON(STORAGE_KEYS.EXPERIMENTAL_PREFS, {
      experimentalFeatures: payload.experimentalFeatures,
      experimentalAllEnabled: payload.experimentalAllEnabled,
      updatedAt: Date.now()
    });
    if (!settingsSaved || !expSaved) {
      this.notify("storageError", { section: "settings", settingsSaved, expSaved });
    }
    writeCookieJSON(STORAGE_KEYS.UI_COOKIE, buildUiCookiePayload(s, payload));
    this._emitPersist("settings", { payload });
  }

  hydrateFromSync(mergedPayload) {
    return applyHydratedSyncPayload(this, mergedPayload);
  }

  async hydrateFromIndexedDb() {
    return hydrateStoreFromIndexedDb(this);
  }
}

export const appStore = new AppStore();
