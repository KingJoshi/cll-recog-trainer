import test from "node:test";
import assert from "node:assert/strict";

import * as appStoreDefaults from "../src/state/appStoreDefaults.js";
import * as appStoreModule from "../src/state/appStore.js";
import {
  buildSettingsPayload,
  buildUiCookiePayload,
  applyHydratedSyncPayload
} from "../src/state/appStoreHydration.js";

test("appStore re-exports identical defaults and helpers from appStoreDefaults", () => {
  const sharedExports = [
    "STORAGE_KEYS",
    "VALID_PUZZLES",
    "DEFAULT_VISIBLE_EVENTS",
    "ALL_BUILTIN_EVENT_IDS",
    "BETA_TRACK_IDS_222",
    "BETA_TRACK_IDS_333",
    "EXPERIMENTAL_FEATURES",
    "EXPERIMENTAL_FEATURE_IDS",
    "getTrackExperimentalFeature",
    "getFallbackTrackForPuzzle",
    "sanitizeExperimentalFeatures",
    "isExperimentalEnabled",
    "isBetaTrack",
    "isBetaPuzzle",
    "isTrackEnabled",
    "isPuzzleEnabled",
    "sanitizeVisibleEvents",
    "MODES",
    "VALID_TRAIN_SUBMODES",
    "VALID_F2L_MODES",
    "sanitizeTrainSubMode",
    "sanitizeF2lMode",
    "LOG_PAGE_SIZE_OPTIONS",
    "SIM_SPEED_OPTIONS",
    "MAX_SOLVES",
    "MAX_DISPLAY_SOLVES",
    "GROUPS",
    "GROUP_DISPLAY_ORDER",
    "GROUP_NAMES",
    "DEFAULT_POST_SOLVE_COOLDOWN_SEC",
    "sanitizePostSolveCooldownSec",
    "sanitizeSolveLimitMinutes",
    "isTimerViewMode",
    "isSimulateViewMode",
    "normalizedCllList",
    "casesByGroup",
    "caseById",
    "CASE_IDS",
    "sanitizeHexColor",
    "sanitizeStoredStats"
  ];

  for (const key of sharedExports) {
    assert.strictEqual(
      appStoreModule[key],
      appStoreDefaults[key],
      `Expected appStore.${key} === appStoreDefaults.${key}`
    );
  }
});

test("appStoreHydration builds settings/cookie payloads and hydrates sync payload cleanly", () => {
  const store = appStoreModule.appStore;
  const payload = buildSettingsPayload(store.state);
  assert.equal(payload.currentPuzzle, store.state.currentPuzzle);
  assert.equal(payload.currentTrackId, store.state.currentTrackId);
  assert.ok(payload.experimentalFeatures && typeof payload.experimentalFeatures === "object");

  const cookie = buildUiCookiePayload(store.state, payload);
  assert.equal(cookie.currentPuzzle, store.state.currentPuzzle);
  assert.equal(cookie.currentTrackId, store.state.currentTrackId);
  assert.equal(cookie.mode, store.state.mode);

  const prevMode = store.state.mode;
  const prevDark = store.state.darkMode;
  let notified = null;
  const unsub = store.subscribe((event, detail) => {
    if (event === "hydrate") notified = detail;
  });

  try {
    applyHydratedSyncPayload(store, {
      settings: {
        ...payload,
        darkMode: !prevDark,
        statsType: "recog"
      },
      sessions: store.state.sessions
    });
    assert.equal(store.state.darkMode, !prevDark);
    assert.equal(store.state.statsType, "recog");
    assert.equal(notified?.source, "sync");
  } finally {
    unsub();
    applyHydratedSyncPayload(store, {
      settings: {
        ...payload,
        mode: prevMode,
        darkMode: prevDark
      },
      sessions: store.state.sessions
    });
  }
});
