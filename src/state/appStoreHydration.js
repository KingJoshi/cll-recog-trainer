// AppStore Settings Serialization, Cloud Sync Hydration & IndexedDB Migration/Hydration

import {
  PUZZLES,
  getTrack,
  getDefaultTrack,
  sanitizeCustomEvents,
  syncCustomEventsToRegistry
} from '../data/algRegistry.js';
import { DEFAULT_CUBE_COLORS, CUBE_COLORS, setCustomCubeColors, applyCubeColorsToCss } from '../caseVisualizer.js';
import { normalizeDarkMode, sanitizeThemeColors, applyThemeColorsToCss } from '../services/themeColors.js';
import { sanitizeShortcutOverrides } from '../services/keyboardShortcuts.js';
import { ALL_BOTTOM_FACES, sanitizeTrainingBottomFaces } from '../services/scrambleService.js';
import { sanitizeTurnMetric, sanitizeDoubleTurnDelayMs } from '../services/solveStats.js';
import { writeStorageJSON } from './storage.js';
import { normalizeFMoveMode } from '../services/fMoveMode.js';
import {
  saveSessionsToIdb,
  loadAndMigrateSessionsFromIdb,
  mergeSessionLists,
  getActiveSessionId,
  setActiveSessionId,
  pickMostRecentSession
} from './sessionStore.js';
import { isIndexedDbAvailable, requestPersistentStorage } from './indexedDbStore.js';
import {
  STORAGE_KEYS,
  VALID_PUZZLES,
  DEFAULT_VISIBLE_EVENTS,
  EXPERIMENTAL_FEATURE_IDS,
  MODES,
  LOG_PAGE_SIZE_OPTIONS,
  SIM_SPEED_OPTIONS,
  caseById,
  getFallbackTrackForPuzzle,
  sanitizeExperimentalFeatures,
  isTrackEnabled,
  isPuzzleEnabled,
  sanitizeVisibleEvents,
  sanitizeTrainSubMode,
  sanitizeF2lMode,
  sanitizePostSolveCooldownSec,
  sanitizeSolveLimitMinutes,
  sanitizeHexColor,
  sanitizeStoredStats
} from './appStoreDefaults.js';

export function buildSettingsPayload(s) {
  const cllSel = s.selectedByTrack?.["222:cll"] || [];
  return {
    currentPuzzle: s.currentPuzzle,
    currentTrackId: s.currentTrackId,
    ohHand: s.ohHand,
    ohTableAbuse: s.ohTableAbuse,
    simSpeed: s.simSpeed,
    selected: cllSel,
    selectedByTrack: s.selectedByTrack,
    alwaysWhiteBottom: s.alwaysWhiteBottom,
    trainingBottomFaces: sanitizeTrainingBottomFaces(s.trainingBottomFaces, ["white"]),
    allowAUF: s.allowAUF,
    showReflection: s.showReflection,
    darkMode: s.darkMode,
    advancedMode: Boolean(s.advancedMode),
    statsDisplayMode: ["none", "basic", "advanced"].includes(s.statsDisplayMode) ? s.statsDisplayMode : (s.showStatsPanel === false ? "none" : (s.advancedMode ? "advanced" : "basic")),
    betaFeatures: Boolean(s.betaFeatures),
    experimentalAllEnabled: Boolean(s.experimentalAllEnabled),
    experimentalFeatures: sanitizeExperimentalFeatures(s.experimentalFeatures, s.betaFeatures, s.experimentalAllEnabled),
    showTooltips: s.showTooltips,
    onboardingCompleted: s.onboardingCompleted,
    onboardingProfile: s.onboardingProfile,
    mode: s.mode,
    casesCollapsed: s.settingsCollapsed,
    settingsCollapsed: s.settingsCollapsed,
    statsCollapsed: s.statsCollapsed,
    freeMovesOpen: s.freeMovesOpen,
    layerSolutionsOpen: s.layerSolutionsOpen,
    crossSolutionsOpen: s.crossSolutionsOpen,
    chartsStatsOpen: s.chartsStatsOpen,
    goalCoachOpen: s.goalCoachOpen,
    solveLogOpen: s.solveLogOpen,
    cfopSummaryOpen: s.cfopSummaryOpen,
    ollCasesStatsOpen: s.ollCasesStatsOpen,
    pllCasesStatsOpen: s.pllCasesStatsOpen,
    firstLayerStatsOpen: s.firstLayerStatsOpen,
    cfopGoalSec: Number(s.cfopGoalSec) || 12,
    metronomeEnabled: Boolean(s.metronomeEnabled),
    metronomeBpm: Number(s.metronomeBpm) || 180,
    pauseAlertEnabled: Boolean(s.pauseAlertEnabled),
    showExtraWcaEvents: Boolean(s.showExtraWcaEvents),
    visibleEvents: sanitizeVisibleEvents(s.visibleEvents, s.showExtraWcaEvents),
    inspectionAudioMode: ["voice", "beep", "off"].includes(s.inspectionAudioMode) ? s.inspectionAudioMode : "voice",
    showLayerSolutionsWidget: Boolean(s.showLayerSolutionsWidget),
    layerSolutionStyle: s.layerSolutionStyle === "bar" ? "bar" : "optimal",
    layerFMoveMode: normalizeFMoveMode(s.layerFMoveMode, "sledge-only"),
    showCrossSolutionsWidget: Boolean(s.showCrossSolutionsWidget),
    showStatsPanel: s.showStatsPanel !== false,
    statsPanelVisibility: ["always", "solve-only", "hidden"].includes(s.statsPanelVisibility) ? s.statsPanelVisibility : (s.showStatsPanel === false ? "hidden" : "always"),
    showFreeFaceTurns: Boolean(s.showFreeFaceTurns),
    ollMode: s.ollMode === "2look" ? "2look" : "full",
    pllMode: s.pllMode === "2look" ? "2look" : "full",
    llAnalyticsMode: (s.ollMode === "2look" && s.pllMode === "2look") ? "2look" : "full",
    f2lMode: sanitizeF2lMode(s.f2lMode),
    twoByTwoMethod: ["cll", "auto", "ortega"].includes(s.twoByTwoMethod) ? s.twoByTwoMethod : "cll",
    trainSubMode: sanitizeTrainSubMode(s.trainSubMode),
    desktopMultiPane: s.desktopMultiPane !== false,
    customEvents: sanitizeCustomEvents(s.customEvents),
    timerDrillPreset: s.timerDrillPreset,
    turnMetric: sanitizeTurnMetric(s.turnMetric),
    doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(s.doubleTurnDelayMs),
    statsType: s.statsType,
    layerTargetFaces: s.layerTargetFaces,
    crossTargetFaces: s.crossTargetFaces,
    activeSessionId: s.activeSessionId,
    solveTarget: s.solveTarget,
    allowSessionOverrides: Boolean(s.allowSessionOverrides),
    globalSolveShowCube: Boolean(s.globalSolveShowCube),
    globalSolveInspection: Boolean(s.globalSolveInspection),
    solveShowCube: s.solveShowCube,
    solveInspection: s.solveInspection,
    postSolveCooldownSec: sanitizePostSolveCooldownSec(s.postSolveCooldownSec),
    solveLimitMinutes: sanitizeSolveLimitMinutes(s.solveLimitMinutes, 15),
    solveLimitSound: s.solveLimitSound !== false,
    sessionLogPageSize: s.sessionLogPageSize,
    keyboardShortcuts: sanitizeShortcutOverrides(s.keyboardShortcuts),
    customColors: { ...CUBE_COLORS },
    themeColors: sanitizeThemeColors(s.themeColors)
  };
}

export function buildUiCookiePayload(s, payload) {
  return {
    currentPuzzle: s.currentPuzzle,
    currentTrackId: s.currentTrackId,
    ohHand: s.ohHand,
    ohTableAbuse: s.ohTableAbuse,
    simSpeed: s.simSpeed,
    mode: s.mode,
    darkMode: s.darkMode,
    advancedMode: Boolean(s.advancedMode),
    statsDisplayMode: payload.statsDisplayMode,
    betaFeatures: Boolean(s.betaFeatures),
    experimentalAllEnabled: payload.experimentalAllEnabled,
    experimentalFeatures: payload.experimentalFeatures,
    showTooltips: s.showTooltips,
    onboardingCompleted: s.onboardingCompleted,
    alwaysWhiteBottom: s.alwaysWhiteBottom,
    trainingBottomFaces: payload.trainingBottomFaces,
    allowAUF: s.allowAUF,
    showReflection: s.showReflection,
    casesCollapsed: s.settingsCollapsed,
    statsCollapsed: s.statsCollapsed,
    freeMovesOpen: s.freeMovesOpen,
    layerSolutionsOpen: s.layerSolutionsOpen,
    crossSolutionsOpen: s.crossSolutionsOpen,
    chartsStatsOpen: s.chartsStatsOpen,
    goalCoachOpen: s.goalCoachOpen,
    solveLogOpen: s.solveLogOpen,
    cfopSummaryOpen: s.cfopSummaryOpen,
    ollCasesStatsOpen: s.ollCasesStatsOpen,
    pllCasesStatsOpen: s.pllCasesStatsOpen,
    cfopGoalSec: payload.cfopGoalSec,
    metronomeEnabled: payload.metronomeEnabled,
    metronomeBpm: payload.metronomeBpm,
    pauseAlertEnabled: payload.pauseAlertEnabled,
    showExtraWcaEvents: payload.showExtraWcaEvents,
    visibleEvents: payload.visibleEvents,
    inspectionAudioMode: payload.inspectionAudioMode,
    showLayerSolutionsWidget: payload.showLayerSolutionsWidget,
    layerSolutionStyle: payload.layerSolutionStyle === "bar" ? "bar" : "optimal",
    layerFMoveMode: normalizeFMoveMode(payload.layerFMoveMode, "sledge-only"),
    showCrossSolutionsWidget: payload.showCrossSolutionsWidget,
    showStatsPanel: payload.showStatsPanel,
    statsPanelVisibility: payload.statsPanelVisibility,
    showFreeFaceTurns: payload.showFreeFaceTurns,
    ollMode: payload.ollMode,
    pllMode: payload.pllMode,
    llAnalyticsMode: payload.llAnalyticsMode,
    f2lMode: payload.f2lMode,
    twoByTwoMethod: payload.twoByTwoMethod,
    trainSubMode: payload.trainSubMode,
    desktopMultiPane: payload.desktopMultiPane,
    timerDrillPreset: s.timerDrillPreset,
    firstLayerStatsOpen: s.firstLayerStatsOpen,
    turnMetric: payload.turnMetric,
    doubleTurnDelayMs: payload.doubleTurnDelayMs,
    layerTargetFaces: s.layerTargetFaces,
    crossTargetFaces: s.crossTargetFaces
  };
}

export function applyHydratedSyncPayload(store, mergedPayload) {
  if (!mergedPayload || typeof mergedPayload !== "object") return;
  store.lastHydratePrev = {
    puzzle: store.state.currentPuzzle,
    trackId: store.state.currentTrackId,
    mode: store.state.mode,
    trainSubMode: store.state.trainSubMode,
    solveTarget: store.state.solveTarget,
    darkMode: Boolean(store.state.darkMode),
    showReflection: Boolean(store.state.showReflection),
    alwaysWhiteBottom: Boolean(store.state.alwaysWhiteBottom),
    themeColorsSig: JSON.stringify(store.state.themeColors || {}),
    cubeColorsSig: JSON.stringify(CUBE_COLORS)
  };
  store._isHydrating = true;
  try {
    const savedSettings = mergedPayload.settings && typeof mergedPayload.settings === "object"
      ? mergedPayload.settings
      : {};

    const nextColors = { ...DEFAULT_CUBE_COLORS };
    if (savedSettings.customColors && typeof savedSettings.customColors === "object") {
      for (const [k, v] of Object.entries(savedSettings.customColors)) {
        const clean = sanitizeHexColor(v);
        if (clean) nextColors[k] = clean;
      }
    }
    setCustomCubeColors(nextColors);
    applyCubeColorsToCss(CUBE_COLORS);

    const hydratedCustomEvents = Array.isArray(savedSettings.customEvents)
      ? sanitizeCustomEvents(savedSettings.customEvents)
      : sanitizeCustomEvents(store.state.customEvents);
    syncCustomEventsToRegistry(hydratedCustomEvents);

    let currentPuzzle = (VALID_PUZZLES.includes(savedSettings.currentPuzzle) || Boolean(PUZZLES[savedSettings.currentPuzzle]))
      ? savedSettings.currentPuzzle
      : store.state.currentPuzzle;
    let currentTrackId = savedSettings.currentTrackId || getDefaultTrack(currentPuzzle)?.id || "cll";
    if (PUZZLES[currentPuzzle]?.solveOnly) {
      currentTrackId = "full";
    } else if (!getTrack(currentPuzzle, currentTrackId)) {
      currentTrackId = getDefaultTrack(currentPuzzle)?.id || "cll";
    }
    let mode = PUZZLES[currentPuzzle]?.solveOnly
      ? "solve"
      : (MODES.includes(savedSettings.mode)
          ? savedSettings.mode
          : (savedSettings.mode === "timed" ? "practice" : store.state.mode));
    if (PUZZLES[currentPuzzle]?.hideSimulate && mode === "simulate") {
      mode = "solve";
    }

    const selectedByTrack = {};
    if (savedSettings.selectedByTrack && typeof savedSettings.selectedByTrack === "object") {
      for (const [k, arr] of Object.entries(savedSettings.selectedByTrack)) {
        if (Array.isArray(arr)) selectedByTrack[k] = arr.filter(id => typeof id === "string");
      }
    }
    if (!selectedByTrack["222:cll"] && Array.isArray(savedSettings.selected)) {
      selectedByTrack["222:cll"] = savedSettings.selected.filter(id => caseById.has(id));
    }

    const incomingSessions = Array.isArray(mergedPayload.sessions) && mergedPayload.sessions.length > 0
      ? JSON.parse(JSON.stringify(mergedPayload.sessions))
      : store.state.sessions;

    const rawSimSpeed = Number(savedSettings.simSpeed);
    const simSpeed = SIM_SPEED_OPTIONS.includes(rawSimSpeed) ? rawSimSpeed : 1;

    const s = store.state;
    const rawAllFlag = typeof savedSettings.experimentalAllEnabled === "boolean"
      ? savedSettings.experimentalAllEnabled
      : undefined;
    const incomingExp = savedSettings.experimentalFeatures !== undefined
      ? sanitizeExperimentalFeatures(savedSettings.experimentalFeatures, Boolean(savedSettings.betaFeatures), rawAllFlag)
      : (savedSettings.betaFeatures !== undefined
          ? sanitizeExperimentalFeatures(null, Boolean(savedSettings.betaFeatures), rawAllFlag)
          : sanitizeExperimentalFeatures(s.experimentalFeatures, Boolean(s.betaFeatures), typeof rawAllFlag === "boolean" ? rawAllFlag : s.experimentalAllEnabled));
    s.experimentalFeatures = incomingExp;
    s.experimentalAllEnabled = EXPERIMENTAL_FEATURE_IDS.every(id => Boolean(incomingExp[id]));
    s.betaFeatures = EXPERIMENTAL_FEATURE_IDS.some(id => Boolean(incomingExp[id]));
    s.currentPuzzle = (!isPuzzleEnabled(s, currentPuzzle)) ? "333" : currentPuzzle;
    s.currentTrackId = (!isTrackEnabled(s, s.currentPuzzle, currentTrackId)) ? getFallbackTrackForPuzzle(s.currentPuzzle) : (s.currentPuzzle !== currentPuzzle ? (getDefaultTrack(s.currentPuzzle)?.id || "oll") : currentTrackId);

    const desiredActiveId = savedSettings.activeSessionId || store.state.activeSessionId;
    const exactActive = incomingSessions.find(sess => sess && sess.id === desiredActiveId) || null;
    const activeSession = (exactActive && (exactActive.puzzle || "222") === s.currentPuzzle)
      ? exactActive
      : (pickMostRecentSession(incomingSessions, { puzzle: s.currentPuzzle, target: savedSettings.solveTarget }) || incomingSessions[0]);
    const activeSessionId = activeSession.id;
    s.mode = mode;
    s.ohHand = savedSettings.ohHand === "right" ? "right" : "left";
    s.ohTableAbuse = savedSettings.ohTableAbuse !== undefined ? Boolean(savedSettings.ohTableAbuse) : true;
    s.simSpeed = simSpeed;
    s.selectedByTrack = selectedByTrack;
    s.alwaysWhiteBottom = savedSettings.alwaysWhiteBottom ?? true;
    s.trainingBottomFaces = sanitizeTrainingBottomFaces(
      savedSettings.trainingBottomFaces,
      s.alwaysWhiteBottom ? ["white"] : ALL_BOTTOM_FACES
    );
    s.allowAUF = savedSettings.allowAUF ?? true;
    s.showReflection = savedSettings.showReflection ?? true;
    s.darkMode = normalizeDarkMode(savedSettings.darkMode, s.darkMode);
    s.themeColors = sanitizeThemeColors(savedSettings.themeColors ?? s.themeColors);
    applyThemeColorsToCss(s.themeColors, Boolean(s.darkMode));
    s.advancedMode = savedSettings.advancedMode ?? s.advancedMode ?? false;
    s.showTooltips = savedSettings.showTooltips ?? true;
    s.onboardingCompleted = savedSettings.onboardingCompleted ?? s.onboardingCompleted;
    s.onboardingProfile = savedSettings.onboardingProfile ? JSON.parse(JSON.stringify(savedSettings.onboardingProfile)) : null;
    s.settingsCollapsed = savedSettings.settingsCollapsed ?? savedSettings.casesCollapsed ?? true;
    s.statsCollapsed = savedSettings.statsCollapsed ?? false;
    s.freeMovesOpen = savedSettings.freeMovesOpen ?? false;
    s.layerSolutionsOpen = savedSettings.layerSolutionsOpen ?? false;
    s.crossSolutionsOpen = savedSettings.crossSolutionsOpen ?? false;
    s.chartsStatsOpen = savedSettings.chartsStatsOpen ?? true;
    s.goalCoachOpen = savedSettings.goalCoachOpen ?? true;
    s.solveLogOpen = savedSettings.solveLogOpen ?? true;
    s.cfopSummaryOpen = savedSettings.cfopSummaryOpen ?? true;
    s.ollCasesStatsOpen = savedSettings.ollCasesStatsOpen ?? true;
    s.pllCasesStatsOpen = savedSettings.pllCasesStatsOpen ?? true;
    s.firstLayerStatsOpen = savedSettings.firstLayerStatsOpen ?? true;
    s.turnMetric = sanitizeTurnMetric(savedSettings.turnMetric, s.turnMetric);
    s.doubleTurnDelayMs = sanitizeDoubleTurnDelayMs(savedSettings.doubleTurnDelayMs, s.doubleTurnDelayMs);
    s.cfopGoalSec = Number(savedSettings.cfopGoalSec) || 12;
    s.metronomeEnabled = Boolean(savedSettings.metronomeEnabled ?? false);
    s.metronomeBpm = Number(savedSettings.metronomeBpm) || 180;
    s.pauseAlertEnabled = Boolean(savedSettings.pauseAlertEnabled ?? false);
    s.showExtraWcaEvents = Boolean(savedSettings.showExtraWcaEvents ?? false);
    s.visibleEvents = Array.isArray(savedSettings.visibleEvents)
      ? sanitizeVisibleEvents(savedSettings.visibleEvents, s.showExtraWcaEvents)
      : sanitizeVisibleEvents(null, s.showExtraWcaEvents);
    if (Array.isArray(savedSettings.visibleEvents)) {
      s.showExtraWcaEvents = s.visibleEvents.some(id => !DEFAULT_VISIBLE_EVENTS.includes(id));
    }
    const rawSyncedAudio = savedSettings.inspectionAudioMode ?? s.inspectionAudioMode;
    s.inspectionAudioMode = ["voice", "beep", "off"].includes(rawSyncedAudio) ? rawSyncedAudio : "voice";
    s.showLayerSolutionsWidget = savedSettings.showLayerSolutionsWidget ?? s.showLayerSolutionsWidget ?? false;
    const rawStyle = savedSettings.layerSolutionStyle ?? s.layerSolutionStyle;
    s.layerSolutionStyle = rawStyle === "bar" ? "bar" : "optimal";
    s.layerFMoveMode = normalizeFMoveMode(savedSettings.layerFMoveMode ?? s.layerFMoveMode, "sledge-only");
    s.showCrossSolutionsWidget = savedSettings.showCrossSolutionsWidget ?? s.showCrossSolutionsWidget ?? false;
    s.showStatsPanel = savedSettings.showStatsPanel ?? s.showStatsPanel ?? false;
    if (["none", "basic", "advanced"].includes(savedSettings.statsDisplayMode)) {
      s.statsDisplayMode = savedSettings.statsDisplayMode;
      s.advancedMode = savedSettings.statsDisplayMode === "advanced";
      s.showStatsPanel = savedSettings.statsDisplayMode !== "none";
    } else {
      s.statsDisplayMode = s.showStatsPanel === false ? "none" : (s.advancedMode ? "advanced" : "basic");
    }
    const hasSyncedShowStats = savedSettings.showStatsPanel !== undefined;
    s.statsPanelVisibility = ["always", "solve-only", "hidden"].includes(savedSettings.statsPanelVisibility)
      ? savedSettings.statsPanelVisibility
      : (s.statsDisplayMode === "none"
          ? "hidden"
          : (hasSyncedShowStats
              ? (s.showStatsPanel === false ? "hidden" : "always")
              : (s.statsPanelVisibility || "hidden")));
    if (s.statsDisplayMode === "none") s.statsPanelVisibility = "hidden";
    if (s.statsPanelVisibility === "hidden") s.showStatsPanel = false;
    s.showFreeFaceTurns = savedSettings.showFreeFaceTurns ?? s.showFreeFaceTurns ?? false;
    const legacyLlMode = savedSettings.llAnalyticsMode === "2look" ? "2look" : "full";
    s.ollMode = savedSettings.ollMode === "2look" ? "2look" : (savedSettings.ollMode === "full" ? "full" : legacyLlMode);
    s.pllMode = savedSettings.pllMode === "2look" ? "2look" : (savedSettings.pllMode === "full" ? "full" : legacyLlMode);
    s.llAnalyticsMode = (s.ollMode === "2look" && s.pllMode === "2look") ? "2look" : "full";
    s.f2lMode = sanitizeF2lMode(savedSettings.f2lMode ?? s.f2lMode);
    const rawSynced222Method = savedSettings.twoByTwoMethod ?? s.twoByTwoMethod;
    s.twoByTwoMethod = ["cll", "auto", "ortega"].includes(rawSynced222Method) ? rawSynced222Method : "cll";
    s.trainSubMode = sanitizeTrainSubMode(savedSettings.trainSubMode);
    if (s.mode === "simulate" && !PUZZLES[s.currentPuzzle]?.solveOnly && !PUZZLES[s.currentPuzzle]?.hideSimulate) {
      s.mode = "practice";
      s.trainSubMode = "simulate";
    }
    if (PUZZLES[s.currentPuzzle]?.hideSimulate) {
      s.trainSubMode = "recog";
    }
    s.desktopMultiPane = savedSettings.desktopMultiPane ?? s.desktopMultiPane ?? true;
    s.customEvents = hydratedCustomEvents;
    s.timerDrillPreset = savedSettings.timerDrillPreset || "righty";
    s.layerTargetFaces = Array.isArray(savedSettings.layerTargetFaces) && savedSettings.layerTargetFaces.length
      ? [...savedSettings.layerTargetFaces]
      : ["white"];
    s.crossTargetFaces = Array.isArray(savedSettings.crossTargetFaces) && savedSettings.crossTargetFaces.length
      ? [...savedSettings.crossTargetFaces]
      : ["white"];
    s.statsType = (savedSettings.statsType === "recog" || savedSettings.statsType === "cll")
      ? savedSettings.statsType
      : "log";
    s.sessionLogPageSize = LOG_PAGE_SIZE_OPTIONS.includes(Number(savedSettings.sessionLogPageSize))
      ? Number(savedSettings.sessionLogPageSize)
      : 12;
    s.keyboardShortcuts = sanitizeShortcutOverrides(savedSettings.keyboardShortcuts);
    s.sessionLogPage = 1;
    s.sessions = incomingSessions;
    s.activeSessionId = activeSessionId;
    s.solveTarget = activeSession.target || savedSettings.solveTarget || "full";
    if (!isTrackEnabled(s, s.currentPuzzle, s.solveTarget)) {
      s.solveTarget = s.mode === "solve" ? "full" : getFallbackTrackForPuzzle(s.currentPuzzle);
    }
    s.allowSessionOverrides = Boolean(savedSettings.allowSessionOverrides === true);
    s.globalSolveShowCube = savedSettings.globalSolveShowCube !== undefined
      ? Boolean(savedSettings.globalSolveShowCube)
      : (savedSettings.solveShowCube !== undefined ? Boolean(savedSettings.solveShowCube) : true);
    s.globalSolveInspection = savedSettings.globalSolveInspection !== undefined
      ? Boolean(savedSettings.globalSolveInspection)
      : (savedSettings.solveInspection !== undefined ? Boolean(savedSettings.solveInspection) : true);
    store.syncEffectiveSolveOptions();
    s.postSolveCooldownSec = sanitizePostSolveCooldownSec(savedSettings.postSolveCooldownSec, s.postSolveCooldownSec);
    s.solveLimitMinutes = sanitizeSolveLimitMinutes(savedSettings.solveLimitMinutes, s.solveLimitMinutes || 15);
    s.solveLimitSound = savedSettings.solveLimitSound !== undefined ? savedSettings.solveLimitSound !== false : (s.solveLimitSound !== false);
    s.stats = sanitizeStoredStats(mergedPayload.stats || {});
    s.caseTags = mergedPayload.caseTags ? JSON.parse(JSON.stringify(mergedPayload.caseTags)) : {};
    s.customCllLabels = mergedPayload.customCllLabels ? JSON.parse(JSON.stringify(mergedPayload.customCllLabels)) : {};
    s.pblSettings = mergedPayload.pblSettings ? JSON.parse(JSON.stringify(mergedPayload.pblSettings)) : {};
    s.lastSolve = activeSession.solves?.length ? activeSession.solves[activeSession.solves.length - 1] : null;

    store.loadTrackSelection(s.currentPuzzle, s.currentTrackId);

    // Persist hydrated state to IndexedDB / localStorage & cookie while _isHydrating suppresses persist loop
    store.saveSettings();
    store.saveSessions();
    if (!isIndexedDbAvailable()) {
      writeStorageJSON(STORAGE_KEYS.SOLVES, Array.isArray(activeSession.solves) ? activeSession.solves.slice(-200) : []);
      const layerSess = s.sessions.find(sess => sess.id === "layer");
      if (layerSess) writeStorageJSON(STORAGE_KEYS.LAYER_SOLVES, layerSess.solves || []);
    }
    store.saveStats();
    store.saveCaseTags();
    store.saveCustomCllLabels();
    store.savePblSettings();
  } finally {
    store._isHydrating = false;
  }

  store.notify("hydrate", { source: "sync", prev: store.lastHydratePrev });
}

export async function hydrateStoreFromIndexedDb(store) {
  if (store._idbHydrated || !isIndexedDbAvailable()) {
    store._idbHydrated = true;
    return { hydrated: false, migrated: false };
  }
  if (store._idbHydratePromise) {
    return store._idbHydratePromise;
  }

  const runHydrate = async () => {
    const res = await loadAndMigrateSessionsFromIdb();
    if (res.readError) {
      store._idbReadError = true;
      store.notify("storageError", { section: "sessions", reason: "idb_read_error" });
      return { hydrated: false, migrated: false, readError: true };
    }
    store._idbReadError = false;
    store._idbHydrated = true;
    void requestPersistentStorage();

    if (Array.isArray(res.sessions) && res.sessions.length > 0) {
      store._isHydrating = true;
      try {
        const s = store.state;
        store.lastHydratePrev = {
          puzzle: s.currentPuzzle,
          trackId: s.currentTrackId,
          mode: s.mode,
          trainSubMode: s.trainSubMode,
          solveTarget: s.solveTarget,
          darkMode: Boolean(s.darkMode),
          showReflection: Boolean(s.showReflection),
          alwaysWhiteBottom: Boolean(s.alwaysWhiteBottom),
          themeColorsSig: JSON.stringify(s.themeColors || {}),
          cubeColorsSig: JSON.stringify(CUBE_COLORS)
        };
        const nextSessions = store._sessionsModifiedBeforeIdbHydrate
          ? mergeSessionLists(s.sessions, res.sessions)
          : res.sessions;

        if (store._sessionsModifiedBeforeIdbHydrate) {
          void saveSessionsToIdb(nextSessions);
        }

        const desiredActiveId = s.activeSessionId || store._pendingActiveSessionId || getActiveSessionId() || "";
        store._pendingActiveSessionId = "";

        s.sessions = nextSessions;
        const exactMatch = nextSessions.find(sess => sess && sess.id === desiredActiveId) || null;
        const desiredTarget = s.mode === "solve" ? "full" : s.solveTarget;
        const exactMatchValid = Boolean(
          exactMatch &&
          (exactMatch.puzzle || "222") === s.currentPuzzle &&
          (s.mode !== "solve" || (exactMatch.target || "full") === "full")
        );
        const activeSession = exactMatchValid
          ? exactMatch
          : (pickMostRecentSession(nextSessions, { puzzle: s.currentPuzzle, target: desiredTarget }) || nextSessions[0]);
        s.activeSessionId = activeSession.id;
        setActiveSessionId(activeSession.id);
        if (s.mode === "solve") {
          s.solveTarget = "full";
        } else if (activeSession.target) {
          s.solveTarget = activeSession.target;
          if (!isTrackEnabled(s, s.currentPuzzle, s.solveTarget)) {
            s.solveTarget = getFallbackTrackForPuzzle(s.currentPuzzle);
          }
        }
        s.lastSolve = activeSession.solves?.length ? activeSession.solves[activeSession.solves.length - 1] : null;
        s.sessionLogPage = 1;
        store.syncEffectiveSolveOptions();
        if (activeSession.id !== desiredActiveId) {
          store.saveSettings();
        }
      } finally {
        store._isHydrating = false;
      }

      store.notify("hydrate", { source: "indexeddb" });
      return { hydrated: true, migrated: Boolean(res.migrated) };
    }

    if (Array.isArray(store.state.sessions) && store.state.sessions.length > 0) {
      await saveSessionsToIdb(store.state.sessions);
    }
    return { hydrated: false, migrated: Boolean(res.migrated) };
  };

  store._idbHydratePromise = runHydrate();
  try {
    return await store._idbHydratePromise;
  } finally {
    store._idbHydratePromise = null;
  }
}
