// Shared solve identity and legacy inference policy for local storage and sync.
const KNOWN_CASE_TARGETS = new Set([
  "cll", "pll", "oll", "f2l", "ortega", "eg1", "eg2",
  "lbl", "coll", "cmll", "wv", "parity", "timer-drill",
  "cuboss", "l2c", "olp", "tcp", "l3t"
]);

export function isCaseTarget(target) {
  return KNOWN_CASE_TARGETS.has(target);
}

const KNOWN_PLL_IDS = new Set([
  "Aa", "Ab", "E", "F", "Ga", "Gb", "Gc", "Gd",
  "H", "Ja", "Jb", "Na", "Nb", "Ra", "Rb", "T", "Ua", "Ub", "V", "Y", "Z"
]);

/**
 * Resolve canonical `{ puzzle, target, inferredFromLegacy }` for a solve record,
 * handling legacy solves that omitted `sv.target` or `sv.puzzle`.
 */
export function inferSolvePuzzleAndTarget(sv, fallbackPuzzle = "222", fallbackTarget = "full") {
  const puzzle = (typeof sv?.puzzle === "string" && sv.puzzle.trim())
    ? sv.puzzle.trim()
    : (fallbackPuzzle || "222");

  const explicitTarget = typeof sv?.target === "string" ? sv.target.trim() : "";
  if (explicitTarget) {
    return {
      puzzle,
      target: explicitTarget,
      inferredFromLegacy: !(typeof sv?.puzzle === "string" && sv.puzzle.trim())
    };
  }

  let inferredTarget = "";
  const track = typeof sv?.track === "string" ? sv.track.trim() : "";
  if (track && KNOWN_CASE_TARGETS.has(track)) {
    inferredTarget = track;
  } else if (typeof sv?.id === "string" && sv.id.trim()) {
    const cid = sv.id.trim();
    if (/^EG1-/i.test(cid)) inferredTarget = "eg1";
    else if (/^EG2-/i.test(cid)) inferredTarget = "eg2";
    else if (/^ortega-/i.test(cid)) inferredTarget = "ortega";
    else if (/^lbl-/i.test(cid)) inferredTarget = "lbl";
    else if (/^oll-/i.test(cid)) inferredTarget = "oll";
    else if (/^f2l-/i.test(cid)) inferredTarget = "f2l";
    else if (/^coll-/i.test(cid)) inferredTarget = "coll";
    else if (/^cmll-/i.test(cid)) inferredTarget = "cmll";
    else if (/^wv-/i.test(cid)) inferredTarget = "wv";
    else if (/^parity-/i.test(cid)) inferredTarget = "parity";
    else if ((puzzle === "333" || puzzle === "333oh") && KNOWN_PLL_IDS.has(cid)) inferredTarget = "pll";
    else if (puzzle === "222" && /^[AHLPSTU][1-6]$/i.test(cid)) inferredTarget = "cll";
  }

  return {
    puzzle,
    target: inferredTarget || fallbackTarget || "full",
    inferredFromLegacy: true
  };
}

// The physical setup is a preference. Only timed vs cube-only affects
// historical solve grouping, splitting and compatibility with older clients.
const SESSION_INPUTS = [
  ["plain", "space", "Plain cube · Space bar"],
  ["plain", "hardware", "Plain cube · Smart timer"],
  ["smart", "space", "Smart cube · Space bar"],
  ["smart", "hardware", "Smart cube · Smart timer"],
  ["smart", "auto", "Smart cube · No timer"]
].map(([cube, timer, label]) => ({
  id: cube + "-" + timer, cube, timer, label, timingMode: timer === "auto" ? "cube" : "timer"
}));

export function sessionInput(session) {
  if (!session?.inputMode) return null;
  const input = SESSION_INPUTS.find(item => item.id === session.inputMode);
  return input && input.timingMode === session.timingMode ? input : null;
}

export function normalizeSessionTimingMode(val) {
  const s = typeof val === "string" ? val.trim().toLowerCase() : "";
  if (s === "timer" || s === "cube") return s;
  return null;
}

export function inferSolveTimingMode(sv, fallbackTimingMode = "timer") {
  const explicit = normalizeSessionTimingMode(sv?.timingMode);
  if (explicit) return explicit;
  if (sv && (sv.timer || sv.pickupMs != null || sv.putdownMs != null)) {
    return "timer";
  }
  if (sv && (sv.smartCube || (Array.isArray(sv.moves) && sv.moves.length > 0))) {
    return "cube";
  }
  return normalizeSessionTimingMode(fallbackTimingMode) || "timer";
}

export function getTimingModeLabel(timingMode) {
  return normalizeSessionTimingMode(timingMode) === "cube" ? "No Timer" : "With Timer";
}

export function getCanonicalSolveKey(solve) {
  if (!solve || typeof solve !== "object") return "";
  if (solve.uid) return `uid:${String(solve.uid)}`;
  const at = solve.at || 0;
  const baseMs = (solve.rawMs != null && Number.isFinite(solve.rawMs)) ? solve.rawMs : (solve.ms ?? "");
  const scramble = solve.scramble || "";
  const id = solve.id || "";
  return `legacy:${at}|${baseMs}|${scramble}|${id}`;
}

export function getSolveFingerprint(solve) {
  if (!solve || typeof solve !== "object") return "";
  if (solve.uid) return String(solve.uid);
  const at = solve.at || 0;
  const baseMs = (solve.rawMs != null && Number.isFinite(solve.rawMs)) ? solve.rawMs : (solve.ms ?? "");
  const scramble = solve.scramble || "";
  const puzzle = solve.puzzle || "";
  const target = solve.target || "";
  const id = solve.id || "";
  return `${at}|${baseMs}|${scramble}|${puzzle}|${target}|${id}`;
}
