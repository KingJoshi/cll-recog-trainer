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
import { cllCases } from '../data/cllData.js';
import { DEFAULT_CUBE_COLORS, CUBE_COLORS, setCustomCubeColors, applyCubeColorsToCss } from '../caseVisualizer.js';
import { DEFAULT_THEME_COLORS, sanitizeThemeColors, applyThemeColorsToCss } from '../services/themeColors.js';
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
  loadSessionsFromIdbOnly,
  loadAndMigrateSessionsFromIdb,
  mergeSessionLists,
  getActiveSessionId,
  setActiveSessionId,
  resolveSessionForTarget,
  splitSessionByTarget,
  pickMostRecentSession
} from './sessionStore.js';
import { isIndexedDbAvailable, requestPersistentStorage } from './indexedDbStore.js';

export const STORAGE_KEYS = {
  STATS: "cllTrainerStats",
  SETTINGS: "cllTrainerSettings",
  SOLVES: "cllTrainerSolves",
  LAYER_SOLVES: "cllTrainerLayerSolves",
  APPEARANCES: "cllTrainerAppearances",
  CASE_TAGS: "cllTrainerCaseTags",
  CUSTOM_LABELS: "cllTrainerCustomLabels",
  PBL_SETTINGS: "cllTrainerPblSettings",
  SESSIONS: "cllTrainerSessions",
  UI_COOKIE: "cll_ui_prefs",
  EXPERIMENTAL_PREFS: "cll_experimental_prefs"
};

export const VALID_PUZZLES = ["222", "333", "333oh", "444", "555", "666", "777", "fto", "pyram", "skewb", "minx", "sq1", "clock", "333bf"];
export const DEFAULT_VISIBLE_EVENTS = ["222", "333", "333oh", "444", "555"];
export const ALL_BUILTIN_EVENT_IDS = [...VALID_PUZZLES];
export const BETA_TRACK_IDS_222 = new Set();
export const BETA_TRACK_IDS_333 = new Set(["tutorial", "coll", "cmll", "wv"]);

export const EXPERIMENTAL_FEATURES = Object.freeze([
  {
    id: "coll",
    label: "3x3 COLL",
    description: "40 COLL (Corners of Last Layer with oriented edges) cases across Learn, Train, and Timed Drills"
  },
  {
    id: "cmll",
    label: "3x3 CMLL",
    description: "42 Roux CMLL cases across Learn, Train, and Timed Drills"
  },
  {
    id: "wv",
    label: "3x3 Winter Variation (WV)",
    description: "27 Winter Variation cases across Learn, Train, and Timed Drills"
  },
  {
    id: "extraPuzzles",
    label: "Additional WCA & Side Puzzles",
    description: "Enable 6x6, 7x7, Pyraminx, Skewb, Megaminx, Square-1, Clock, 3BLD, and FTO"
  },
  {
    id: "customEvents",
    label: "Custom Events",
    description: "Create and time custom user-defined puzzle events in Settings → Events"
  },
  {
    id: "stackmatG5",
    label: "Stackmat G5 Audio Timer",
    description: "Decode SpeedStacks Stackmat G5 (and G4/G3) via Web Audio line-in under Settings → Devices → Timers"
  },
  {
    id: "virtualKeyboard",
    label: "Devices: Virtual / Keyboard Cube",
    description: "Unlock the Virtual / Keyboard Cube tab under Settings → Devices"
  },
  {
    id: "quickSetup",
    label: "Quick Setup Wizard",
    description: "Show the guided setup wizard launcher in Settings → General and the Help dialog"
  },
  {
    id: "metronome",
    label: "Lookahead Metronome & Pause Alerts",
    description: "Show and activate BPM metronome ticks and hesitation alerts under Settings → Solve & Timer"
  },
  {
    id: "ohSettings",
    label: "3x3 OH Settings",
    description: "Show 3x3 One-Handed hand and Table Abuse options across Settings, Learn, and Train"
  },
  {
    id: "cstimerImport",
    label: "csTimer.net Import",
    description: "Show csTimer.net session and solve log import (.txt, .json, .csv) in Stats & History, Settings → Sync, and Cloud Sync"
  },
  {
    id: "cubeastImport",
    label: "Cubeast Import",
    description: "Show Cubeast CSV solve log import (with full smart-cube moves & CFOP splits) in Stats & History, Settings → Sync, and Cloud Sync"
  }
]);
export const EXPERIMENTAL_FEATURE_IDS = EXPERIMENTAL_FEATURES.map(f => f.id);

export function getTrackExperimentalFeature(puzzleId, trackId) {
  if (!trackId) return null;
  if (puzzleId === "333" || puzzleId === "333oh") {
    if (trackId === "coll") return "coll";
    if (trackId === "cmll") return "cmll";
    if (trackId === "wv") return "wv";
  }
  return null;
}

export function getFallbackTrackForPuzzle(puzzleId) {
  if (puzzleId === "222") return "cll";
  const def = getDefaultTrack(puzzleId)?.id;
  if (def && !getTrackExperimentalFeature(puzzleId, def)) return def;
  return "oll";
}

export function sanitizeExperimentalFeatures(rawObj, legacyBetaFlag = false, allEnabled = undefined) {
  const hasMap = Boolean(rawObj && typeof rawObj === "object" && !Array.isArray(rawObj));
  const out = {};
  if (hasMap) {
    for (const [k, v] of Object.entries(rawObj)) {
      if (typeof v === "boolean") out[k] = v;
    }
  }
  let effectiveAllEnabled;
  if (typeof allEnabled === "boolean") {
    effectiveAllEnabled = allEnabled;
  } else if (hasMap) {
    const boolValues = Object.values(out);
    effectiveAllEnabled = boolValues.length >= 3 && boolValues.every(Boolean);
  } else {
    effectiveAllEnabled = Boolean(legacyBetaFlag);
  }
  for (const id of EXPERIMENTAL_FEATURE_IDS) {
    if (hasMap && Object.prototype.hasOwnProperty.call(rawObj, id)) {
      out[id] = Boolean(rawObj[id]);
    } else {
      out[id] = effectiveAllEnabled;
    }
  }
  return out;
}

export function isExperimentalEnabled(stateOrMap, featureId) {
  if (!featureId || !EXPERIMENTAL_FEATURE_IDS.includes(featureId)) return false;
  if (stateOrMap && typeof stateOrMap === "object" && stateOrMap.experimentalFeatures && typeof stateOrMap.experimentalFeatures === "object") {
    return Boolean(stateOrMap.experimentalFeatures[featureId]);
  }
  if (stateOrMap && typeof stateOrMap === "object" && EXPERIMENTAL_FEATURE_IDS.some(id => id in stateOrMap)) {
    return Boolean(stateOrMap[featureId]);
  }
  return Boolean(stateOrMap?.betaFeatures);
}

export function isBetaTrack(puzzleId, trackId) {
  return Boolean(getTrackExperimentalFeature(puzzleId, trackId));
}

export function isBetaPuzzle(puzzleId) {
  return Boolean(puzzleId && !DEFAULT_VISIBLE_EVENTS.includes(puzzleId));
}

export function isTrackEnabled(state, puzzleId, trackId) {
  const feat = getTrackExperimentalFeature(puzzleId, trackId);
  if (!feat) return true;
  return isExperimentalEnabled(state, feat);
}

export function isPuzzleEnabled(state, puzzleId) {
  if (!isBetaPuzzle(puzzleId)) return true;
  if (VALID_PUZZLES.includes(puzzleId)) {
    return isExperimentalEnabled(state, "extraPuzzles");
  }
  return isExperimentalEnabled(state, "customEvents");
}

export function sanitizeVisibleEvents(rawList, fallbackShowExtra = false) {
  if (Array.isArray(rawList)) {
    const allowed = new Set(rawList.filter(id => ALL_BUILTIN_EVENT_IDS.includes(id)));
    const ordered = ALL_BUILTIN_EVENT_IDS.filter(id => allowed.has(id));
    return ordered.length > 0 ? ordered : [...DEFAULT_VISIBLE_EVENTS];
  }
  return fallbackShowExtra ? [...ALL_BUILTIN_EVENT_IDS] : [...DEFAULT_VISIBLE_EVENTS];
}
export const MODES = ["study", "practice", "solve", "simulate", "notation"];
export const VALID_TRAIN_SUBMODES = ["recog", "alg-drill", "timed-drill", "simulate"];
export const VALID_F2L_MODES = ["essential", "basic", "intermediate", "advanced"];

export function sanitizeTrainSubMode(val) {
  return VALID_TRAIN_SUBMODES.includes(val) ? val : "recog";
}
export function sanitizeF2lMode(val) {
  return VALID_F2L_MODES.includes(val) ? val : "basic";
}
export const LOG_PAGE_SIZE_OPTIONS = [5, 12, 25, 50, 100];
export const SIM_SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2];
export const MAX_SOLVES = Infinity;
export const MAX_DISPLAY_SOLVES = 10000;

export const GROUPS = ["A", "H", "L", "P", "S", "T", "U"];
export const GROUP_DISPLAY_ORDER = ["H", "P", "U", "T", "L", "S", "A"];
export const GROUP_NAMES = { A: "Anti-Sune", H: "H", L: "L", P: "Pi", S: "Sune", T: "T", U: "U" };

export const DEFAULT_POST_SOLVE_COOLDOWN_SEC = 3;

export function sanitizePostSolveCooldownSec(val, fallback = DEFAULT_POST_SOLVE_COOLDOWN_SEC) {
  if (val === undefined || val === null || val === "") return fallback;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.min(15, Math.round(n * 10) / 10);
}

export function sanitizeSolveLimitMinutes(val, fallback = 15) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(240, Math.max(1, n));
}

/**
 * Returns true when the current view renders the live Solve timer surface
 * (either dedicated Full Solve mode, or Train -> Timed Drills).
 */
export function isTimerViewMode(state) {
  if (!state) return false;
  return state.mode === "solve" || (state.mode === "practice" && state.trainSubMode === "timed-drill");
}

/**
 * Returns true when the current view renders the interactive 3D Simulator
 * (Train -> Simulate, or legacy top-level mode === "simulate").
 */
export function isSimulateViewMode(state) {
  if (!state) return false;
  return state.mode === "simulate" || (state.mode === "practice" && state.trainSubMode === "simulate");
}

export const normalizedCllList = cllCases.map(c => {
  const defaultAlgObj = c.algs?.[0] || {};
  return {
    ...c,
    shortGroup: c.group ? c.group.replace(/-Group$/, "") : c.id[0],
    group: c.group ? c.group.replace(/-Group$/, "") : c.id[0],
    fullGroup: c.group,
    scramble: c.setup,
    solution: defaultAlgObj.note || defaultAlgObj.alg || "",
    solutionAlg: defaultAlgObj.alg || "",
    alg: defaultAlgObj.alg || "",
    computerSolution: defaultAlgObj.alg || ""
  };
});

export const casesByGroup = Object.fromEntries(
  GROUPS.map(g => [g, normalizedCllList.filter(c => c.group === g)])
);
export const caseById = new Map(normalizedCllList.map(c => [c.id, c]));
export const CASE_IDS = GROUP_DISPLAY_ORDER.flatMap(g => casesByGroup[g].map(c => c.id));

function trackSelectionKey(puzzleId, trackId) {
  return `${puzzleId}:${trackId}`;
}

export function sanitizeHexColor(val) {
  return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val) ? val.toLowerCase() : null;
}

const MAX_VALID_RECOG_COUNT = 1000000;

export function sanitizeStoredStats(rawStats) {
  if (!rawStats || typeof rawStats !== "object" || Array.isArray(rawStats)) return {};
  const clean = {};
  const addEntry = (puzzle, trackId, caseId, entry) => {
    if (!entry || typeof entry.shown !== "number") return;
    if (!Number.isSafeInteger(entry.shown) || entry.shown <= 0 || entry.shown > MAX_VALID_RECOG_COUNT) return;
    const rawC = entry.correct ?? 0;
    if (typeof rawC !== "number" || !Number.isFinite(rawC) || rawC < 0 || rawC > MAX_VALID_RECOG_COUNT) return;
    const shown = Math.trunc(entry.shown);
    const correct = Math.min(shown, Math.max(0, Math.trunc(rawC)));
    if (!clean[puzzle]) clean[puzzle] = {};
    if (!clean[puzzle][trackId]) clean[puzzle][trackId] = {};
    clean[puzzle][trackId][caseId] = { shown, correct };
    if (puzzle === "222" && trackId === "cll") {
      clean[caseId] = { shown, correct };
    }
  };
  for (const [k, v] of Object.entries(rawStats)) {
    if (!v || typeof v !== "object") continue;
    if (typeof v.shown === "number") {
      if (!rawStats["222"]?.["cll"]?.[k]) addEntry("222", "cll", k, v);
    } else {
      for (const [tid, tMap] of Object.entries(v)) {
        if (!tMap || typeof tMap !== "object") continue;
        for (const [cid, entry] of Object.entries(tMap)) {
          addEntry(k, tid, cid, entry);
        }
      }
    }
  }
  return clean;
}

export class AppStore {
  constructor() {
    this.listeners = new Set();
    this._isHydrating = false;
    this._idbHydrated = !isIndexedDbAvailable();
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
      } else if (urlParams.has("track") && ["pll", "oll", "f2l", "cross", "layer", "face", "lbl", "cll", "eg1", "eg2"].includes(urlParams.get("track"))) {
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

    const darkMode = Boolean(savedSettings.darkMode ?? false);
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

  setSolves(nextSolves) {
    const sess = this.getActiveSession();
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
      void saveSessionsToIdb(this.state.sessions).then(ok => {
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
        return;
      } catch {}
    }
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      this._onCrossTabStorage = (e) => {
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

  selectOrCreateSessionForTarget(targetId) {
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
      { puzzleShortName, targetLabel }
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
    const s = this.state;
    const cllSel = s.selectedByTrack["222:cll"] || [];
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

  saveSettings() {
    const s = this.state;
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
    writeCookieJSON(STORAGE_KEYS.UI_COOKIE, {
      currentPuzzle: s.currentPuzzle,
      currentTrackId: s.currentTrackId,
      ohHand: s.ohHand,
      ohTableAbuse: s.ohTableAbuse,
      simSpeed: s.simSpeed,
      mode: s.mode,
      darkMode: s.darkMode,
      advancedMode: Boolean(s.advancedMode),
      statsDisplayMode: ["none", "basic", "advanced"].includes(s.statsDisplayMode) ? s.statsDisplayMode : (s.showStatsPanel === false ? "none" : (s.advancedMode ? "advanced" : "basic")),
      betaFeatures: Boolean(s.betaFeatures),
      experimentalAllEnabled: Boolean(s.experimentalAllEnabled),
      experimentalFeatures: sanitizeExperimentalFeatures(s.experimentalFeatures, s.betaFeatures, s.experimentalAllEnabled),
      showTooltips: s.showTooltips,
      onboardingCompleted: s.onboardingCompleted,
      alwaysWhiteBottom: s.alwaysWhiteBottom,
      trainingBottomFaces: sanitizeTrainingBottomFaces(s.trainingBottomFaces, ["white"]),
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
      cfopGoalSec: Number(s.cfopGoalSec) || 12,
      metronomeEnabled: Boolean(s.metronomeEnabled),
      metronomeBpm: Number(s.metronomeBpm) || 180,
      pauseAlertEnabled: Boolean(s.pauseAlertEnabled),
      showExtraWcaEvents: Boolean(s.showExtraWcaEvents),
      visibleEvents: sanitizeVisibleEvents(s.visibleEvents, s.showExtraWcaEvents),
      inspectionAudioMode: ["voice", "beep", "off"].includes(s.inspectionAudioMode) ? s.inspectionAudioMode : "voice",
      showLayerSolutionsWidget: Boolean(s.showLayerSolutionsWidget),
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
      timerDrillPreset: s.timerDrillPreset,
      firstLayerStatsOpen: s.firstLayerStatsOpen,
      turnMetric: sanitizeTurnMetric(s.turnMetric),
      doubleTurnDelayMs: sanitizeDoubleTurnDelayMs(s.doubleTurnDelayMs),
      layerTargetFaces: s.layerTargetFaces,
      crossTargetFaces: s.crossTargetFaces
    });
    this._emitPersist("settings", { payload });
  }

  hydrateFromSync(mergedPayload) {
    if (!mergedPayload || typeof mergedPayload !== "object") return;
    this.lastHydratePrev = {
      puzzle: this.state.currentPuzzle,
      trackId: this.state.currentTrackId,
      mode: this.state.mode,
      trainSubMode: this.state.trainSubMode,
      solveTarget: this.state.solveTarget,
      darkMode: Boolean(this.state.darkMode),
      showReflection: Boolean(this.state.showReflection),
      alwaysWhiteBottom: Boolean(this.state.alwaysWhiteBottom),
      themeColorsSig: JSON.stringify(this.state.themeColors || {}),
      cubeColorsSig: JSON.stringify(CUBE_COLORS)
    };
    this._isHydrating = true;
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
        : sanitizeCustomEvents(this.state.customEvents);
      syncCustomEventsToRegistry(hydratedCustomEvents);

      let currentPuzzle = (VALID_PUZZLES.includes(savedSettings.currentPuzzle) || Boolean(PUZZLES[savedSettings.currentPuzzle]))
        ? savedSettings.currentPuzzle
        : this.state.currentPuzzle;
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
            : (savedSettings.mode === "timed" ? "practice" : this.state.mode));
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
        : this.state.sessions;

      const rawSimSpeed = Number(savedSettings.simSpeed);
      const simSpeed = SIM_SPEED_OPTIONS.includes(rawSimSpeed) ? rawSimSpeed : 1;

      const s = this.state;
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

      const desiredActiveId = savedSettings.activeSessionId || this.state.activeSessionId;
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
      s.darkMode = savedSettings.darkMode ?? false;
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
      this.syncEffectiveSolveOptions();
      s.postSolveCooldownSec = sanitizePostSolveCooldownSec(savedSettings.postSolveCooldownSec, s.postSolveCooldownSec);
      s.solveLimitMinutes = sanitizeSolveLimitMinutes(savedSettings.solveLimitMinutes, s.solveLimitMinutes || 15);
      s.solveLimitSound = savedSettings.solveLimitSound !== undefined ? savedSettings.solveLimitSound !== false : (s.solveLimitSound !== false);
      s.stats = sanitizeStoredStats(mergedPayload.stats || {});
      s.caseTags = mergedPayload.caseTags ? JSON.parse(JSON.stringify(mergedPayload.caseTags)) : {};
      s.customCllLabels = mergedPayload.customCllLabels ? JSON.parse(JSON.stringify(mergedPayload.customCllLabels)) : {};
      s.pblSettings = mergedPayload.pblSettings ? JSON.parse(JSON.stringify(mergedPayload.pblSettings)) : {};
      s.lastSolve = activeSession.solves?.length ? activeSession.solves[activeSession.solves.length - 1] : null;

      this.loadTrackSelection(s.currentPuzzle, s.currentTrackId);

      // Persist hydrated state to IndexedDB / localStorage & cookie while _isHydrating suppresses persist loop
      this.saveSettings();
      this.saveSessions();
      if (!isIndexedDbAvailable()) {
        writeStorageJSON(STORAGE_KEYS.SOLVES, Array.isArray(activeSession.solves) ? activeSession.solves.slice(-200) : []);
        const layerSess = s.sessions.find(sess => sess.id === "layer");
        if (layerSess) writeStorageJSON(STORAGE_KEYS.LAYER_SOLVES, layerSess.solves || []);
      }
      this.saveStats();
      this.saveCaseTags();
      this.saveCustomCllLabels();
      this.savePblSettings();
    } finally {
      this._isHydrating = false;
    }

    this.notify("hydrate", { source: "sync", prev: this.lastHydratePrev });
  }

  async hydrateFromIndexedDb() {
    if (this._idbHydrated || !isIndexedDbAvailable()) {
      this._idbHydrated = true;
      return { hydrated: false, migrated: false };
    }
    if (this._idbHydratePromise) {
      return this._idbHydratePromise;
    }

    const runHydrate = async () => {
      const res = await loadAndMigrateSessionsFromIdb();
      if (res.readError) {
        this._idbReadError = true;
        this.notify("storageError", { section: "sessions", reason: "idb_read_error" });
        return { hydrated: false, migrated: false, readError: true };
      }
      this._idbReadError = false;
      this._idbHydrated = true;
      void requestPersistentStorage();

      if (Array.isArray(res.sessions) && res.sessions.length > 0) {
        this._isHydrating = true;
        try {
          const s = this.state;
          this.lastHydratePrev = {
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
          const nextSessions = this._sessionsModifiedBeforeIdbHydrate
            ? mergeSessionLists(s.sessions, res.sessions)
            : res.sessions;

          if (this._sessionsModifiedBeforeIdbHydrate) {
            void saveSessionsToIdb(nextSessions);
          }

          const desiredActiveId = s.activeSessionId || this._pendingActiveSessionId || getActiveSessionId() || "";
          this._pendingActiveSessionId = "";

          s.sessions = nextSessions;
          const exactMatch = nextSessions.find(sess => sess && sess.id === desiredActiveId) || null;
          const activeSession = (exactMatch && (exactMatch.puzzle || "222") === s.currentPuzzle)
            ? exactMatch
            : (pickMostRecentSession(nextSessions, { puzzle: s.currentPuzzle, target: s.solveTarget }) || nextSessions[0]);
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
          this.syncEffectiveSolveOptions();
          if (activeSession.id !== desiredActiveId) {
            this.saveSettings();
          }
        } finally {
          this._isHydrating = false;
        }

        this.notify("hydrate", { source: "indexeddb" });
        return { hydrated: true, migrated: Boolean(res.migrated) };
      }

      if (Array.isArray(this.state.sessions) && this.state.sessions.length > 0) {
        await saveSessionsToIdb(this.state.sessions);
      }
      return { hydrated: false, migrated: Boolean(res.migrated) };
    };

    this._idbHydratePromise = runHydrate();
    try {
      return await this._idbHydratePromise;
    } finally {
      this._idbHydratePromise = null;
    }
  }
}

export const appStore = new AppStore();
