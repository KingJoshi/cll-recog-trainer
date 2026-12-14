// AppStore Storage Keys, Feature Flags, Sanitization Helpers, and Legacy CLL Map Lookups

import { getDefaultTrack } from '../data/algRegistry.js';
import { cllCases } from '../data/cllData.js';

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
  DARK_MODE: "cll_dark_mode",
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

export function trackSelectionKey(puzzleId, trackId) {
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
