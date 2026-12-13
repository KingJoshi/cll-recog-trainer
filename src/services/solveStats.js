// Pure solve timing, penalty handling, WCA trimmed averages, and CSV export helpers

export function getSolveTime(solve) {
  if (!solve) return null;
  const isDNF = solve.penalty === -1 || solve.penalty === "DNF";
  if (isDNF) return Infinity;
  const isPlus2 = solve.penalty === 2 || solve.penalty === "+2";
  if (solve.rawMs != null && Number.isFinite(solve.rawMs)) {
    return isPlus2 ? solve.rawMs + 2000 : solve.rawMs;
  }
  const baseMs = solve.ms != null ? solve.ms : (solve.time != null ? solve.time : 0);
  return isPlus2 ? baseMs + 2000 : baseMs;
}

export function normalizeSolvePenalty(penalty) {
  if (penalty === "+2" || penalty === 2) return "+2";
  if (penalty === "DNF" || penalty === -1) return "DNF";
  return null;
}

/**
 * Mutates `solve` in place to set (or toggle) its penalty (`null` | `"+2"` | `"DNF"`),
 * preserving `rawMs` and keeping `ms` and `updatedAt` in sync.
 * Returns the resulting normalized penalty (`null` | `"+2"` | `"DNF"`).
 */
export function applySolvePenalty(solve, targetPenalty, { toggle = false, now = Date.now() } = {}) {
  if (!solve) return null;
  const current = normalizeSolvePenalty(solve.penalty);
  const desired = normalizeSolvePenalty(targetPenalty);
  const next = (toggle && desired !== null && current === desired) ? null : desired;
  const raw = (solve.rawMs != null && Number.isFinite(solve.rawMs))
    ? solve.rawMs
    : (solve.ms != null && Number.isFinite(solve.ms) ? solve.ms : 0);
  solve.rawMs = raw;
  solve.penalty = next;
  solve.ms = next === "+2" ? raw + 2000 : raw;
  solve.updatedAt = now;
  return next;
}

export const DEFAULT_TURN_METRIC = "htm";
export const DEFAULT_DOUBLE_TURN_DELAY_MS = 250;
export const VALID_DOUBLE_TURN_DELAYS_MS = [150, 200, 250, 350, 500];

export function sanitizeTurnMetric(val, fallback = DEFAULT_TURN_METRIC) {
  if (val == null || val === "") return fallback;
  return String(val).trim().toLowerCase() === "qtm" ? "qtm" : "htm";
}

export function sanitizeDoubleTurnDelayMs(val, fallback = DEFAULT_DOUBLE_TURN_DELAY_MS) {
  if (val == null || val === "") return fallback;
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(50, Math.min(1000, Math.round(num)));
}

const SINGLE_QUARTER_FACE_RE = /^[UDLRFBMESudlrfb]'?$/;
const DOUBLE_FACE_RE = /^[UDLRFBMESudlrfb]2'?$/;
const ROTATION_TOKEN_RE = /^[xyz](?:2'|2|')?$/i;

function reduceTimedMoves(moves = [], {
  turnMetric = DEFAULT_TURN_METRIC,
  doubleTurnDelayMs = DEFAULT_DOUBLE_TURN_DELAY_MS,
  includeRotations = true
} = {}) {
  if (!Array.isArray(moves) || moves.length === 0) return [];
  const metric = sanitizeTurnMetric(turnMetric);
  const delayMs = sanitizeDoubleTurnDelayMs(doubleTurnDelayMs);
  const out = [];

  for (const raw of moves) {
    const isObj = raw && typeof raw === "object";
    const str = String(isObj ? (raw.move ?? "") : (raw ?? "")).trim();
    if (!str) continue;
    const isRot = Boolean(isObj && raw.isRotation) || ROTATION_TOKEN_RE.test(str);
    if (!includeRotations && isRot) continue;

    const t = isObj && typeof raw.t === "number" && Number.isFinite(raw.t) ? raw.t : null;
    const split = isObj && typeof raw.split === "number" && Number.isFinite(raw.split) ? raw.split : null;

    if (metric === "htm" && out.length > 0) {
      const prev = out[out.length - 1];
      if (!prev.merged && prev.str === str && SINGLE_QUARTER_FACE_RE.test(str)) {
        const dt = (t != null && prev.t != null && t >= prev.t)
          ? (t - prev.t)
          : (split != null ? split : 0);
        if (dt <= delayMs) {
          out[out.length - 1] = { str: `${str[0]}2`, t, merged: true, isRot: false };
          continue;
        }
      }
    }

    out.push({ str, t, merged: false, isRot });
  }

  return out;
}

/**
 * Collapse consecutive identical quarter turns into half-turns (`U U` -> `U2`)
 * in HTM mode when the inter-move delay is within `doubleTurnDelayMs`.
 */
export function collapseTimedDoubleFlicks(moves = [], options = {}) {
  return reduceTimedMoves(moves, { ...options, includeRotations: true }).map(m => m.str);
}

/**
 * Count face turns (ignoring cube rotations) under HTM (with delay-aware double-turn merging)
 * or QTM (every 90-degree quarter turn counted separately).
 */
export function countMovesForMetric(moves = [], options = {}) {
  const metric = sanitizeTurnMetric(options?.turnMetric);
  const reduced = reduceTimedMoves(moves, { ...options, includeRotations: false });
  if (metric === "qtm") {
    let total = 0;
    for (const m of reduced) {
      total += DOUBLE_FACE_RE.test(m.str) ? 2 : 1;
    }
    return total;
  }
  return reduced.length;
}

export function computeMedian(vals = []) {
  const clean = (Array.isArray(vals) ? vals : [])
    .filter(v => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  return clean.length % 2 !== 0
    ? Math.round(clean[mid])
    : Math.round((clean[mid - 1] + clean[mid]) / 2);
}

export function computeTrimmedMean(vals = [], trimRatio = 0.10) {
  const clean = (Array.isArray(vals) ? vals : [])
    .filter(v => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (clean.length === 0) return null;
  if (clean.length < 3) {
    return Math.round(clean.reduce((a, b) => a + b, 0) / clean.length);
  }
  const trimCount = Math.max(1, Math.min(Math.floor((clean.length - 1) / 2), Math.round(clean.length * trimRatio)));
  const sliced = clean.slice(trimCount, clean.length - trimCount);
  return Math.round(sliced.reduce((a, b) => a + b, 0) / sliced.length);
}

export function computeMedianFloat(vals = [], decimals = 1) {
  const clean = (Array.isArray(vals) ? vals : [])
    .filter(v => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const mid = Math.floor(clean.length / 2);
  const med = clean.length % 2 !== 0 ? clean[mid] : (clean[mid - 1] + clean[mid]) / 2;
  return Number(med.toFixed(decimals));
}

export function computeTrimmedMeanFloat(vals = [], decimals = 1, trimRatio = 0.10) {
  const clean = (Array.isArray(vals) ? vals : [])
    .filter(v => typeof v === "number" && Number.isFinite(v))
    .sort((a, b) => a - b);
  if (clean.length === 0) return null;
  if (clean.length < 3) {
    const avg = clean.reduce((a, b) => a + b, 0) / clean.length;
    return Number(avg.toFixed(decimals));
  }
  const trimCount = Math.max(1, Math.min(Math.floor((clean.length - 1) / 2), Math.round(clean.length * trimRatio)));
  const sliced = clean.slice(trimCount, clean.length - trimCount);
  const avg = sliced.reduce((a, b) => a + b, 0) / sliced.length;
  return Number(avg.toFixed(decimals));
}

export function filterSolves(solves = [], criteria = {}) {
  return solves.filter(s => {
    if (criteria.puzzle && s.puzzle && s.puzzle !== criteria.puzzle) return false;
    if (criteria.track && s.track && s.track !== criteria.track) return false;
    if (criteria.target && s.target !== criteria.target) return false;
    if (criteria.caseId && s.id !== criteria.caseId) return false;
    return true;
  });
}

export function groupSolvesByCase(solves = [], caseIds = []) {
  const caseIdSet = new Set(caseIds);
  const map = new Map();
  for (const s of solves) {
    if (s.id && (caseIds.length === 0 || caseIdSet.has(s.id))) {
      if (!map.has(s.id)) map.set(s.id, []);
      const t = getSolveTime(s);
      if (Number.isFinite(t)) {
        map.get(s.id).push(t);
      }
    }
  }
  return map;
}

export function minOf(arr) {
  if (!arr || arr.length === 0) return Infinity;
  let m = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] < m) m = arr[i];
  }
  return m;
}

export function maxOf(arr) {
  if (!arr || arr.length === 0) return -Infinity;
  let m = arr[0];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] > m) m = arr[i];
  }
  return m;
}

export function computeCaseStats(times = []) {
  if (!times || times.length === 0) {
    return { attempts: 0, best: null, worst: null, mean: null, median: null };
  }
  const attempts = times.length;
  const best = minOf(times);
  const worst = maxOf(times);
  const sum = times.reduce((acc, t) => acc + t, 0);
  const mean = Math.round(sum / attempts);
  const median = computeMedian(times);
  return { attempts, best, worst, mean, median };
}

/**
 * Compare a recent window median (e.g., last 100 solves) against the overall session median.
 * Negative delta means faster / improved.
 */
export function computeMedianDelta(recentMs, sessionMs) {
  if (typeof recentMs !== "number" || !Number.isFinite(recentMs)) return null;
  if (typeof sessionMs !== "number" || !Number.isFinite(sessionMs)) return null;
  const deltaMs = Math.round(recentMs - sessionMs);
  const deltaPct = sessionMs > 0
    ? Number((((recentMs - sessionMs) / sessionMs) * 100).toFixed(1))
    : null;
  const direction = deltaMs <= -5 ? "faster" : (deltaMs >= 5 ? "slower" : "same");
  const absSec = (Math.abs(deltaMs) / 1000).toFixed(2);
  const formattedDelta = direction === "same"
    ? "0.00s"
    : `${deltaMs < 0 ? "-" : "+"}${absSec}s`;
  let formattedPct = null;
  if (deltaPct != null) {
    if (direction === "same") {
      formattedPct = "0%";
    } else {
      const sign = deltaPct > 0 ? "+" : (deltaPct < 0 ? "-" : "");
      const absPct = Math.abs(deltaPct);
      formattedPct = `${sign}${absPct >= 10 ? Math.round(absPct) : absPct.toFixed(1)}%`;
    }
  }
  return {
    recentMs,
    sessionMs,
    deltaMs,
    deltaPct,
    direction,
    formattedDelta,
    formattedPct
  };
}

export function computeAverageOfN(solves, n) {
  if (!solves || solves.length < n) return null;
  const recent = solves.slice(0, n);
  const times = recent.map(s => getSolveTime(s));
  const trim = n < 40 ? 1 : Math.ceil(n * 0.05);

  const dnfCount = times.filter(t => t === Infinity).length;
  if (dnfCount > trim) return -1; // DNF

  // Sort ascending, drop `trim` fastest and `trim` slowest (WCA 5% trimming)
  times.sort((a, b) => a - b);
  const trimmed = times.slice(trim, n - trim);
  if (trimmed.some(t => !Number.isFinite(t))) return -1;
  const sum = trimmed.reduce((acc, t) => acc + t, 0);
  return Math.round(sum / trimmed.length);
}

function insertionIndex(sorted, time) {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (sorted[mid] < time) low = mid + 1;
    else high = mid;
  }
  return low;
}

// Cold loads and historical edits need every window. Consecutive windows
// differ by just two entries, so only sort the first one. DNF sorts last.
export function getBestAverageOfN(solves, n) {
  if (!solves || solves.length < n || n < 3) return null;
  const trim = n < 40 ? 1 : Math.ceil(n * 0.05);
  const times = solves.map(s => getSolveTime(s));
  const windowTimes = times.slice(0, n).sort((a, b) => a - b);
  let best = null;
  for (let end = n; end <= solves.length; end++) {
    if (end > n) {
      const leaving = times[end - n - 1];
      const arriving = times[end - 1];
      windowTimes.splice(insertionIndex(windowTimes, leaving), 1);
      windowTimes.splice(insertionIndex(windowTimes, arriving), 0, arriving);
    }
    if (!Number.isFinite(windowTimes[n - trim - 1])) continue;
    let sum = 0;
    for (let i = trim; i < n - trim; i++) {
      if (!Number.isFinite(windowTimes[i])) { sum = Infinity; break; }
      sum += windowTimes[i];
    }
    const avg = Math.round(sum / (n - 2 * trim));
    if (Number.isFinite(avg) && (best === null || avg < best)) best = avg;
  }
  return best;
}

const summaries = new WeakMap();
const averageSizes = [5, 12, 100];

function betterTime(previous, next) {
  if (!Number.isFinite(next) || next < 0) return previous;
  return previous == null ? next : Math.min(previous, next);
}

function calculateSummary(solves, previous) {
  const recent = solves.slice(-100).reverse();
  const summary = { count: solves.length, bestSingle: previous?.bestSingle ?? null };
  if (previous) {
    summary.bestSingle = betterTime(summary.bestSingle, getSolveTime(recent[0]));
  } else {
    for (const solve of solves) summary.bestSingle = betterTime(summary.bestSingle, getSolveTime(solve));
  }
  for (const n of averageSizes) {
    const current = computeAverageOfN(recent, n);
    summary["curAo" + n] = current;
    summary["bestAo" + n] = previous
      ? betterTime(previous["bestAo" + n], current)
      : getBestAverageOfN(solves, n);
  }
  summaries.set(solves, summary);
  return summary;
}

// The store explicitly announces appends. Imports, edits, removals and
// truncations cannot be inferred from length and must invalidate the cache.
export function updateSolveSummary(solves, appended = false) {
  const cached = summaries.get(solves);
  if (appended && cached && cached.count === solves.length - 1) {
    calculateSummary(solves, cached);
  } else {
    summaries.delete(solves);
  }
}

export function getSolveSummary(solves) {
  const cached = summaries.get(solves);
  return cached?.count === solves.length ? cached : calculateSummary(solves);
}

export function computeStats(solves = []) {
  const validTimes = solves
    .map(s => getSolveTime(s))
    .filter(t => t != null && Number.isFinite(t));

  if (validTimes.length === 0) {
    return { count: solves.length, validCount: 0, best: null, worst: null, ao5: null, ao12: null, ao100: null, mean: null, median: null };
  }

  const best = minOf(validTimes);
  const worst = maxOf(validTimes);
  const sum = validTimes.reduce((acc, t) => acc + t, 0);
  const mean = Math.round(sum / validTimes.length);
  const median = computeMedian(validTimes);

  return {
    count: solves.length,
    validCount: validTimes.length,
    best,
    worst,
    mean,
    median,
    ao5: computeAverageOfN(solves, 5),
    ao12: computeAverageOfN(solves, 12),
    ao100: computeAverageOfN(solves, 100)
  };
}

export function exportSolvesToCSV(solves = [], sessionName = "Session") {
  const headers = [
    "No",
    "Time(s)",
    "Penalty",
    "Raw Time(ms)",
    "Puzzle",
    "Track",
    "Case",
    "Target",
    "Scramble",
    "Date",
    "Cross(s)",
    "F2L1(s)",
    "F2L2(s)",
    "F2L3(s)",
    "F2L4(s)",
    "OLL(s)",
    "PLL(s)",
    "OLL Case",
    "PLL Case",
    "Pauses",
    "Pause Time(s)",
    "Inspection(s)",
    "Pickup(s)",
    "Cube Time(s)",
    "Putdown(s)",
    "Timer",
    "Move Count",
    "TPS",
    "Recon",
    "Recon Timings(ms)",
    "2x2 Method",
    "1st Layer Color",
    "1st Layer(s)",
    "1st Layer Moves",
    "CLL(s)",
    "CLL Case",
    "CLL Recog(s)",
    "CLL Setup",
    "CLL Exec(s)",
    "CLL Moves",
    "AUF(s)",
    "AUF Moves",
    "Analysis Steps"
  ];

  const fmtSec = (ms) => (typeof ms === "number" && Number.isFinite(ms) ? (ms / 1000).toFixed(2) : "");
  const csvQuote = (val) => `"${String(val ?? "").replace(/"/g, '""')}"`;

  const formatAnalysisSteps = (s) => {
    const analysis = s.twoByTwo || s.cfop;
    if (!analysis || !Array.isArray(analysis.steps) || analysis.steps.length === 0) return "";
    const parts = analysis.steps.map(st => {
      const meta = [
        st.caseId && st.caseId !== "-" ? st.caseId : "",
        st.moveCount != null ? `${st.moveCount}m` : "",
        st.ms != null ? `${fmtSec(st.ms)}s` : ""
      ].filter(Boolean).join(", ");
      const stepMoves = st.moves || st.execMoves || "";
      return `${st.label || st.phase}${meta ? ` (${meta})` : ""}${stepMoves ? `: ${stepMoves}` : ""}`;
    });
    if (analysis.aufSummary && analysis.aufSummary.caseId && analysis.aufSummary.caseId !== "None") {
      parts.push(`AUF (${analysis.aufSummary.caseId}, ${fmtSec(analysis.aufSummary.ms)}s)`);
    }
    return parts.join(" | ");
  };

  const rows = solves.map((s, idx) => {
    const rawMs = (s.rawMs != null && Number.isFinite(s.rawMs))
      ? s.rawMs
      : (s.ms != null ? s.ms : (s.time != null ? s.time : 0));
    const effectiveMs = getSolveTime(s);
    const penalty = (s.penalty === -1 || s.penalty === "DNF") ? "DNF" : ((s.penalty === 2 || s.penalty === "+2") ? "+2" : "OK");
    const finalSec = penalty === "DNF" ? "DNF" : (effectiveMs / 1000).toFixed(2);
    const dateStr = s.at ? new Date(s.at).toISOString().replace("T", " ").substring(0, 19) : "";
    const cleanScramble = (s.scramble || "").replace(/"/g, '""');
    const sp = s.cfop?.splits || {};
    const ollName = (s.cfop?.ollCase?.shortName || s.cfop?.ollCase?.id || "").replace(/"/g, '""');
    const pllName = (s.cfop?.pllCase?.shortName || s.cfop?.pllCase?.id || "").replace(/"/g, '""');
    const pauseInfo = s.cfop?.pauses ?? s.twoByTwo?.pauses;
    const pauseCount = pauseInfo?.totalCount != null ? pauseInfo.totalCount : "";
    const pauseSec = pauseInfo?.totalMs != null ? fmtSec(pauseInfo.totalMs) : "";

    const movesArr = Array.isArray(s.moves) ? s.moves : [];
    const moveCountVal = s.moveCount ?? (movesArr.length ? movesArr.length : "");
    const tpsVal = s.tps ?? "";
    const reconStr = movesArr.length ? movesArr.map(m => m.move).join(" ") : "";
    const reconTimingsStr = movesArr.length ? movesArr.map(m => `${m.move}@${Math.round(m.t ?? 0)}`).join(" ") : "";

    const two = s.twoByTwo;
    const layerStep = two?.steps?.find(st => st.phase === "layer" || st.phase === "face");
    const llCaseObj = two?.cllCase || two?.egCase;
    const llStep = two?.steps?.find(st => st.phase === "cll" || st.phase === "eg1" || st.phase === "eg2");
    const twoMethod = two?.method || "";
    const twoLayerColor = two?.layerColor || "";
    const twoLayerSec = fmtSec(two?.splits?.layer ?? two?.splits?.face);
    const twoLayerMoves = layerStep?.moveCount ?? "";
    const twoCllSec = fmtSec(two?.splits?.cll ?? two?.splits?.eg);
    const twoCllCase = llCaseObj?.shortName || llCaseObj?.id || "";
    const twoCllRecogSec = fmtSec(llCaseObj?.recogMs ?? llStep?.recogMs);
    const twoCllSetup = llCaseObj?.setupMoves ?? llStep?.setupMoves ?? "";
    const twoCllExecSec = fmtSec(llCaseObj?.execMs ?? llStep?.execMs);
    const twoCllMoves = llCaseObj?.moveCount ?? llStep?.moveCount ?? "";
    const twoAufSec = fmtSec(two?.splits?.auf);
    const twoAufMoves = two?.aufSummary?.caseId || "";
    const analysisStepsStr = formatAnalysisSteps(s);

    return [
      idx + 1,
      finalSec,
      penalty,
      rawMs,
      s.puzzle || "",
      s.track || "",
      s.id || s.caseTag || "",
      s.target || "",
      `"${cleanScramble}"`,
      `"${dateStr}"`,
      fmtSec(sp.cross),
      fmtSec(sp.f2l1),
      fmtSec(sp.f2l2),
      fmtSec(sp.f2l3),
      fmtSec(sp.f2l4),
      fmtSec(sp.oll),
      fmtSec(sp.pll),
      `"${ollName}"`,
      `"${pllName}"`,
      pauseCount,
      pauseSec,
      fmtSec(s.inspectionMs),
      fmtSec(s.pickupMs),
      fmtSec(s.cubeMs),
      fmtSec(s.putdownMs),
      s.timer ? `"${String(s.timer).replace(/"/g, '""')}"` : "",
      moveCountVal,
      tpsVal,
      csvQuote(reconStr),
      csvQuote(reconTimingsStr),
      csvQuote(twoMethod),
      csvQuote(twoLayerColor),
      twoLayerSec,
      twoLayerMoves,
      twoCllSec,
      csvQuote(twoCllCase),
      twoCllRecogSec,
      csvQuote(twoCllSetup),
      twoCllExecSec,
      twoCllMoves,
      twoAufSec,
      csvQuote(twoAufMoves),
      csvQuote(analysisStepsStr)
    ].join(",");
  });

  return [headers.join(","), ...rows].join("\r\n");
}

export function downloadCSV(content, filename = "speedcube-solves.csv") {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
