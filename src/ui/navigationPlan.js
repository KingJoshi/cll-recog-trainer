import { PUZZLES, getSolveTargetsForPuzzle } from "../data/algRegistry.js";
import {
  DEFAULT_VISIBLE_EVENTS, VALID_PUZZLES, isBetaPuzzle, isExperimentalEnabled,
  isPuzzleEnabled, isTrackEnabled, isSimulateViewMode, sanitizeVisibleEvents
} from "../state/appStore.js";

export function puzzleOptionsFor(state) {
  const visible = sanitizeVisibleEvents(state.visibleEvents, state.showExtraWcaEvents)
    .filter(id => isPuzzleEnabled(state, id));
  const enabled = visible.length ? visible : DEFAULT_VISIBLE_EVENTS;
  const options = VALID_PUZZLES
    .filter(id => enabled.includes(id) || (id === state.currentPuzzle && isPuzzleEnabled(state, id)))
    .map(id => ({ id, label: PUZZLES[id].shortName + (isBetaPuzzle(id) ? " β" : "") }));
  if (isExperimentalEnabled(state, "customEvents")) {
    for (const event of state.customEvents || []) {
      options.push({ id: event.id, label: (event.shortName || event.name) + " β" });
    }
  }
  return options;
}

export function visibleTracksFor(state) {
  const { mode, currentPuzzle, trainSubMode } = state;
  return (PUZZLES[currentPuzzle]?.tracks || []).filter(track => {
    if (!isTrackEnabled(state, currentPuzzle, track.id)) return false;
    if (mode === "study") return !track.practiceOnly;
    if (mode !== "practice") return true;
    return !track.studyOnly && (trainSubMode !== "alg-drill" || track.cases?.length > 0);
  });
}

// On a fresh entry from Learn/Recognition, prefer the case just studied.
// Restoring a session or loading saved settings preserves its explicit target.
export function planNavigation(state, { preferTrack = false } = {}) {
  const { currentPuzzle } = state;
  const puzzle = PUZZLES[currentPuzzle];
  let { mode, trainSubMode, currentTrackId, solveTarget } = state;
  if (puzzle?.solveOnly && mode !== "notation") mode = "solve";
  if (puzzle?.hideSimulate && isSimulateViewMode(state)) {
    mode = "solve";
    trainSubMode = "recog";
  }
  if (mode === "solve") solveTarget = "full";
  else if (mode === "practice" && trainSubMode === "timed-drill") {
    const targets = getSolveTargetsForPuzzle(currentPuzzle).filter(t =>
      t.id !== "full" && isTrackEnabled(state, currentPuzzle, t.id));
    const choices = preferTrack ? [currentTrackId, solveTarget] : [solveTarget, currentTrackId];
    solveTarget = choices.find(id => targets.some(t => t.id === id))
      || targets.find(t => t.id !== "timer-drill")?.id || targets[0]?.id || "full";
    if (puzzle?.tracks?.some(t => t.id === solveTarget)) currentTrackId = solveTarget;
  } else if (mode === "study" || (mode === "practice" && trainSubMode !== "simulate")) {
    const tracks = visibleTracksFor(state);
    if (tracks.length && !tracks.some(t => t.id === currentTrackId)) {
      currentTrackId = (tracks.find(t => t.id === puzzle?.defaultTrack) || tracks[0]).id;
    }
  }
  return { mode, trainSubMode, currentTrackId, solveTarget };
}
