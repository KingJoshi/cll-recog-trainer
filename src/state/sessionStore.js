// Multi-session store & lossless localStorage -> IndexedDB migration (preserving `cllTrainerSessions` user data)

import { readStorageRaw, writeStorageRaw, readStorageJSON, writeStorageJSON, removeStorageKey } from './storage.js';
import {
  isIndexedDbAvailable,
  idbGetResult,
  idbGetMany,
  updateIndexedRecords,
  onIndexedDbCacheReset
} from './indexedDbStore.js';
import {
  inferSolvePuzzleAndTarget,
  normalizeSessionTimingMode,
  sessionInput,
  inferSolveTimingMode,
  getTimingModeLabel
} from '../services/solveIdentity.js';

export {
  inferSolvePuzzleAndTarget,
  normalizeSessionTimingMode,
  inferSolveTimingMode,
  getTimingModeLabel
};

export const SESSIONS_STORAGE_KEY = "cllTrainerSessions";
export const SESSIONS_INDEX_KEY = "cllTrainerSessionsIndex";
export const SESSION_RECORD_PREFIX = "cllTrainerSession:";
export const sessionRecordKey = (id) => `${SESSION_RECORD_PREFIX}${id}`;
export const LEGACY_V2_SESSIONS_KEY = "cll_speedcube_sessions_v2";
export const LEGACY_V1_SESSIONS_KEY = "cll_solve_sessions_v1";
export const LEGACY_SOLVES_KEY = "cllTrainerSolves";
export const LEGACY_LAYER_SOLVES_KEY = "cllTrainerLayerSolves";
export const LEGACY_SESSION_STORAGE_KEYS = [
  SESSIONS_STORAGE_KEY,
  LEGACY_V2_SESSIONS_KEY,
  LEGACY_V1_SESSIONS_KEY,
  LEGACY_SOLVES_KEY,
  LEGACY_LAYER_SOLVES_KEY
];
export const ACTIVE_SESSION_STORAGE_KEY = "cll_active_session_id_v2";

export function getDefaultTimingForTarget(target, cubeAvailable = true) {
  return !cubeAvailable || !target || target === "full" || target === "timer-drill" ? "timer" : "cube";
}

export function getEffectiveSessionTimingMode(sess, cubeAvailable = true) {
  const explicit = normalizeSessionTimingMode(sess?.timingMode);
  if (explicit) return explicit;
  const solves = Array.isArray(sess?.solves) ? sess.solves : [];
  if (solves.length === 0) {
    return getDefaultTimingForTarget(sess?.target, cubeAvailable);
  }
  let hasTimer = false;
  let hasCube = false;
  for (const sv of solves) {
    if (!sv) continue;
    const mode = inferSolveTimingMode(sv, "timer");
    if (mode === "timer") hasTimer = true;
    else hasCube = true;
    if (hasTimer && hasCube) return "mixed";
  }
  return hasCube ? "cube" : "timer";
}

export function createDefaultSession(puzzle = "222", name = "Session 1") {
  return {
    id: "session-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    puzzle,
    name: name || (puzzle === "333" ? "3x3 Session" : "2x2 Session"),
    target: "full",
    timingMode: "timer",
    size: "medium",
    showCube: true,
    inspection: true,
    solves: []
  };
}

function normalizeSession(s) {
  const timingMode = normalizeSessionTimingMode(s.timingMode);
  const out = {
    ...s,
    id: s.id || "session-" + Math.random().toString(36).slice(2, 7),
    name: s.name || "Session",
    puzzle: s.puzzle || undefined,
    target: s.target || "full",
    size: s.widgetSize || s.size || "medium",
    showCube: s.showCube !== false,
    inspection: s.inspection !== false,
    hiddenFromDropdown: Boolean(s.hiddenFromDropdown),
    solves: Array.isArray(s.solves) ? s.solves : []
  };
  if (timingMode) {
    out.timingMode = timingMode;
  }
  if (!sessionInput(out)) delete out.inputMode;
  if (typeof s.lastUsedAt === "number" && Number.isFinite(s.lastUsedAt) && s.lastUsedAt > 0) {
    out.lastUsedAt = s.lastUsedAt;
  }
  if (typeof s.splitAt === "number" && Number.isFinite(s.splitAt) && s.splitAt > 0) {
    out.splitAt = s.splitAt;
  }
  return out;
}

function getValidLegacySolves(key) {
  const arr = readStorageJSON(key);
  if (!Array.isArray(arr)) return [];
  return arr.filter(x => x && Number.isFinite(x.ms));
}

function createInitialMainSessions() {
  const legacySolves = getValidLegacySolves(LEGACY_SOLVES_KEY);
  const legacyLayerSolves = getValidLegacySolves(LEGACY_LAYER_SOLVES_KEY);
  if (!legacySolves.length && !legacyLayerSolves.length) {
    return [
      { id: "default", puzzle: "333", name: "3x3 Main", target: "full", inspection: true, showCube: true, solves: [] }
    ];
  }
  const initial = [
    { id: "default", name: "Session 1 (Full Solve)", target: "full", inspection: true, showCube: true, solves: [] },
    { id: "layer", name: "1st Layer Practice", target: "layer", inspection: true, showCube: true, solves: [] }
  ];
  if (legacySolves.length) {
    initial[0].solves = [...legacySolves];
  }
  if (legacyLayerSolves.length) {
    initial[1].solves = [...legacyLayerSolves];
  }
  return initial;
}

export function loadSessions({ persistIfEmpty = !isIndexedDbAvailable() } = {}) {
  try {
    const primary = readStorageJSON(SESSIONS_STORAGE_KEY);
    if (Array.isArray(primary) && primary.length > 0) {
      const normalized = primary.map(normalizeSession);
      // Preserve legacy layer solve backfill if "layer" session exists empty
      const layerSess = normalized.find(s => s.id === "layer");
      if (layerSess && layerSess.solves.length === 0) {
        const legacyLayer = getValidLegacySolves(LEGACY_LAYER_SOLVES_KEY);
        if (legacyLayer.length) {
          layerSess.solves = [...legacyLayer];
          if (persistIfEmpty) saveSessions(normalized);
        }
      }
      // Also merge any orphan v2 sessions that were stored separately
      const v2 = readStorageJSON(LEGACY_V2_SESSIONS_KEY);
      if (Array.isArray(v2) && v2.length > 0) {
        const existingIds = new Set(normalized.map(s => s.id));
        const extra = v2
          .filter(s => s && !existingIds.has(s.id) && Array.isArray(s.solves) && s.solves.length > 0)
          .map(normalizeSession);
        if (extra.length > 0) {
          normalized.push(...extra);
          if (persistIfEmpty) saveSessions(normalized);
        }
      }
      return normalized;
    }

    const v2 = readStorageJSON(LEGACY_V2_SESSIONS_KEY);
    if (Array.isArray(v2) && v2.length > 0) {
      const migrated = v2.map(normalizeSession);
      if (persistIfEmpty) saveSessions(migrated);
      return migrated;
    }

    const v1 = readStorageJSON(LEGACY_V1_SESSIONS_KEY);
    if (Array.isArray(v1) && v1.length > 0) {
      const migrated = v1.map(s => normalizeSession({ ...s, puzzle: s.puzzle || "222" }));
      if (persistIfEmpty) saveSessions(migrated);
      return migrated;
    }

    const initial = createInitialMainSessions();
    if (persistIfEmpty) {
      saveSessions(initial);
    }
    if (!getActiveSessionId()) {
      setActiveSessionId(initial[0].id);
    }
    return initial;
  } catch (e) {
    console.error("Failed to load sessions:", e);
    return createInitialMainSessions();
  }
}

export const KEEP_RAW_MOVES_COUNT = 1000;

export function saveSessions(sessions) {
  if (writeStorageJSON(SESSIONS_STORAGE_KEY, sessions)) {
    return true;
  }
  // Quota fallback: preserve all solve records, stripping verbose `moves` arrays
  // from solves older than the newest KEEP_RAW_MOVES_COUNT smart-cube solves.
  try {
    const list = Array.isArray(sessions) ? sessions : [];
    const moveEntries = [];
    for (let sIdx = 0; sIdx < list.length; sIdx++) {
      const solves = list[sIdx]?.solves;
      if (!Array.isArray(solves)) continue;
      for (let i = 0; i < solves.length; i++) {
        const sv = solves[i];
        if (sv && Array.isArray(sv.moves) && sv.moves.length > 0) {
          moveEntries.push({ sIdx, i, at: Number(sv.at || 0) });
        }
      }
    }
    moveEntries.sort((a, b) => b.at - a.at);
    const stripSet = new Set();
    for (let k = KEEP_RAW_MOVES_COUNT; k < moveEntries.length; k++) {
      stripSet.add(`${moveEntries[k].sIdx}:${moveEntries[k].i}`);
    }
    const compacted = list.map((sess, sIdx) => {
      if (!sess || !Array.isArray(sess.solves)) return sess;
      return {
        ...sess,
        solves: sess.solves.map((sv, i) => {
          if (!sv || !stripSet.has(`${sIdx}:${i}`)) return sv;
          const { moves, ...rest } = sv;
          return rest;
        })
      };
    });
    return writeStorageJSON(SESSIONS_STORAGE_KEY, compacted);
  } catch {
    return false;
  }
}

export function mergeSessionLists(primarySessions = [], secondarySessions = []) {
  const result = [];
  const byId = new Map();

  const upsert = (rawSess, preferIncomingMeta = false) => {
    if (!rawSess || typeof rawSess !== "object") return;
    const norm = normalizeSession(JSON.parse(JSON.stringify(rawSess)));
    const existing = byId.get(norm.id);
    if (!existing) {
      byId.set(norm.id, norm);
      result.push(norm);
      return;
    }
    const existingTs = Number(existing.updatedAt || 0);
    const incomingTs = Number(norm.updatedAt || 0);
    const existingSplitAt = Number(existing.splitAt || 0);
    const incomingSplitAt = Number(norm.splitAt || 0);
    const maxSplitAt = Math.max(existingSplitAt, incomingSplitAt);
    const useIncomingMeta = incomingTs > existingTs || (preferIncomingMeta && incomingTs === existingTs);
    if (useIncomingMeta) {
      existing.name = norm.name;
      existing.puzzle = norm.puzzle || existing.puzzle;
      existing.target = norm.target || existing.target;
      if (norm.timingMode) existing.timingMode = norm.timingMode;
      if (norm.inputMode) existing.inputMode = norm.inputMode;
      existing.size = norm.size || existing.size;
      existing.showCube = norm.showCube;
      existing.inspection = norm.inspection;
      existing.hiddenFromDropdown = Boolean(norm.hiddenFromDropdown);
      existing.updatedAt = Math.max(existingTs, incomingTs);
    }
    if (maxSplitAt > 0) {
      existing.splitAt = maxSplitAt;
      if (incomingSplitAt > existingSplitAt) {
        existing.puzzle = norm.puzzle || existing.puzzle;
        existing.target = norm.target || existing.target;
        if (norm.timingMode) existing.timingMode = norm.timingMode;
      }
    }
    if (!sessionInput(existing)) delete existing.inputMode;
    const maxLastUsed = Math.max(Number(existing.lastUsedAt || 0), Number(norm.lastUsedAt || 0));
    if (maxLastUsed > 0) existing.lastUsedAt = maxLastUsed;
    let mergedSolves = mergeSolveLists(existing.solves || [], norm.solves || []);
    if (maxSplitAt > 0) {
      const homePuzzle = existing.puzzle || "222";
      const homeTarget = existing.target || "full";
      const homeTiming = normalizeSessionTimingMode(existing.timingMode);
      mergedSolves = mergedSolves.filter(sv => {
        const inferred = inferSolvePuzzleAndTarget(sv, homePuzzle, homeTarget);
        if (inferred.puzzle !== homePuzzle || inferred.target !== homeTarget) return false;
        if (homeTiming && inferSolveTimingMode(sv, homeTiming) !== homeTiming) return false;
        return true;
      });
    }
    existing.solves = mergedSolves;
  };

  for (const s of (Array.isArray(primarySessions) ? primarySessions : [])) {
    upsert(s, false);
  }
  for (const s of (Array.isArray(secondarySessions) ? secondarySessions : [])) {
    upsert(s, false);
  }

  return result;
}

let localBaseline = new Map();
let indexRevision = 0;
let writeEpoch = 0;
let activeIdbWrite = null;
let pendingIdbSnapshot = null;
let pendingIdbResolvers = [];
let lastPersistedSessionMeta = new Map();
let lastPersistedOrder = null;
let hasMigratedLegacyKey = false;

export function resetSessionIdbCache() {
  localBaseline = new Map();
  indexRevision = 0;
  writeEpoch++;
  activeIdbWrite = null;
  pendingIdbSnapshot = null;
  pendingIdbResolvers = [];
  lastPersistedSessionMeta = new Map();
  lastPersistedOrder = null;
  hasMigratedLegacyKey = false;
}

onIndexedDbCacheReset(resetSessionIdbCache);

function cloneForIdb(val) {
  return typeof structuredClone === "function"
    ? structuredClone(val)
    : JSON.parse(JSON.stringify(val));
}

function sessionPersistSignature(sess) {
  const solves = Array.isArray(sess?.solves) ? sess.solves : [];
  const n = solves.length;
  let modSum = 0;
  let penSum = 0;
  for (let i = 0; i < n; i++) {
    const sv = solves[i];
    if (!sv) continue;
    modSum += Number(sv.updatedAt || sv.at || 0);
    if (sv.penalty === "+2") penSum += 1;
    else if (sv.penalty === "DNF") penSum += 2;
  }
  const first = n > 0 ? solves[0] : null;
  const last = n > 0 ? solves[n - 1] : null;
  return [
    sess?.name || "",
    sess?.puzzle || "",
    sess?.target || "",
    sess?.timingMode || "",
    sess?.inputMode || "",
    sess?.size || "",
    sess?.showCube !== false ? 1 : 0,
    sess?.inspection !== false ? 1 : 0,
    sess?.hiddenFromDropdown ? 1 : 0,
    Number(sess?.updatedAt || 0),
    Number(sess?.lastUsedAt || 0),
    Number(sess?.splitAt || 0),
    n,
    modSum,
    penSum,
    first?.uid || first?.id || "",
    Number(first?.ms ?? -1),
    last?.uid || last?.id || "",
    Number(last?.ms ?? -1)
  ].join("|");
}

function recordCommittedSessionMeta(sessions, revision) {
  indexRevision = revision;
  localBaseline = new Map(sessions.map(s => [s.id, cloneForIdb(s)]));
  const nextMeta = new Map();
  const nextOrder = [];
  for (const s of (Array.isArray(sessions) ? sessions : [])) {
    if (!s || !s.id) continue;
    nextOrder.push(s.id);
    nextMeta.set(s.id, sessionPersistSignature(s));
  }
  lastPersistedSessionMeta = nextMeta;
  lastPersistedOrder = nextOrder;
  hasMigratedLegacyKey = true;
}

// Replay only fields this tab changed since its last snapshot. In particular,
// absence is a deletion only for solves that this tab had actually seen.
function patchFields(base, local, disk, omit = "") {
  const result = { ...disk };
  for (const key of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (key === omit || JSON.stringify(base[key]) === JSON.stringify(local[key])) continue;
    if (Object.hasOwn(local, key)) result[key] = local[key];
    else delete result[key];
  }
  return result;
}

export function reconcileSession(base, local, disk) {
  if (!disk) return local;
  const next = patchFields(base || {}, local, disk, "solves");
  const keyed = session => new Map((session?.solves || []).map(s => [getSolveDedupeKey(s), s]));
  const before = keyed(base);
  const persisted = keyed(disk);
  for (const solve of local.solves || []) {
    const key = getSolveDedupeKey(solve);
    const previous = before.get(key);
    if (!previous) persisted.set(key, solve);
    else if (persisted.has(key)) {
      persisted.set(key, patchFields(previous, solve, persisted.get(key)));
    }
    before.delete(key);
  }
  for (const key of before.keys()) persisted.delete(key);
  next.solves = [...persisted.values()].sort((a, b) => (a.at || 0) - (b.at || 0));
  next.lastUsedAt = Math.max(local.lastUsedAt || 0, disk.lastUsedAt || 0);
  return next;
}

function flushPendingIdbWrite() {
  if (activeIdbWrite || !pendingIdbSnapshot) return;
  const snapshot = pendingIdbSnapshot;
  const resolvers = pendingIdbResolvers;
  pendingIdbSnapshot = null;
  pendingIdbResolvers = [];

  const dirty = new Map();
  const deletes = [];
  const nextOrder = [];
  const nextMeta = new Map();
  const curIds = new Set();

  for (const entry of snapshot) {
    if (!entry || !entry.id) continue;
    curIds.add(entry.id);
    nextOrder.push(entry.id);
    nextMeta.set(entry.id, entry.sig);
    if (lastPersistedSessionMeta.get(entry.id) !== entry.sig) {
      dirty.set(entry.id, entry.data || cloneForIdb(entry.raw));
    }
  }

  for (const prevId of lastPersistedSessionMeta.keys()) {
    if (!curIds.has(prevId)) {
      deletes.push(sessionRecordKey(prevId));
    }
  }

  if (!hasMigratedLegacyKey) {
    deletes.push(SESSIONS_STORAGE_KEY);
  }

  const orderChanged =
    !lastPersistedOrder ||
    lastPersistedOrder.length !== nextOrder.length ||
    nextOrder.some((id, i) => id !== lastPersistedOrder[i]);

  if (dirty.size === 0 && deletes.length === 0 && !orderChanged) {
    for (const { resolve } of resolvers) resolve(true);
    return;
  }

  let stale = false;
  let revision;
  activeIdbWrite = updateIndexedRecords(SESSIONS_INDEX_KEY, index => {
    const latest = index?.revision ?? index?.updatedAt ?? 0;
    revision = latest + 1;
    stale = latest !== indexRevision;
    return stale ? [...dirty.keys()].map(sessionRecordKey) : [];
  }, (index, records) => {
    const puts = [];
    const diskIds = new Set(index?.order || []);
    const order = stale
      ? nextOrder.filter(id => !localBaseline.has(id) || diskIds.has(id))
      : nextOrder;
    if (stale) {
      for (const id of diskIds) {
        if (!curIds.has(id) && !localBaseline.has(id)) order.push(id);
      }
    }
    for (const [id, local] of dirty) {
      const key = sessionRecordKey(id);
      const base = localBaseline.get(id);
      if (stale && base && !diskIds.has(id)) {
        // Another tab deleted this session. Preserve only newly recorded times.
        const seen = new Set((base.solves || []).map(getSolveDedupeKey));
        const added = local.solves.filter(s => !seen.has(getSolveDedupeKey(s)));
        if (!added.length) continue;
        const recovered = createDefaultSession(local.puzzle, local.name + " (recovered)");
        order.push(recovered.id);
        puts.push([sessionRecordKey(recovered.id), { ...local, id: recovered.id, name: recovered.name, solves: added }]);
        continue;
      }
      puts.push([key, stale ? reconcileSession(base, local, records.get(key)) : local]);
    }
    puts.push([SESSIONS_INDEX_KEY, { version: 2, order, revision, updatedAt: Date.now() }]);
    return { puts, deletes };
  })
    .then(
      ok => Boolean(ok),
      () => false
    )
    .then(ok => {
      if (ok) {
        // Until a fresh reload, our local snapshot still lacks the other
        // tab's changes. Later queued writes must also reconcile against disk.
        indexRevision = stale ? null : revision;
        for (const id of localBaseline.keys()) if (!curIds.has(id)) localBaseline.delete(id);
        for (const [id, snapshot] of dirty) localBaseline.set(id, snapshot);
        lastPersistedSessionMeta = nextMeta;
        lastPersistedOrder = nextOrder;
        hasMigratedLegacyKey = true;
      }
      for (const { resolve, onConflict } of resolvers) {
        resolve(ok);
        if (ok && stale) onConflict?.();
      }
      activeIdbWrite = null;
      if (pendingIdbSnapshot) {
        flushPendingIdbWrite();
      }
      return ok;
    });
}

export async function waitForSessionWrites() {
  while (activeIdbWrite) {
    if (!await activeIdbWrite) return false;
  }
  return true;
}

export function saveSessionsToIdb(sessions, onConflict) {
  writeEpoch++;
  if (!isIndexedDbAvailable()) {
    return Promise.resolve(saveSessions(sessions));
  }
  const list = Array.isArray(sessions) ? sessions : [];
  pendingIdbSnapshot = list
    .filter(s => s && s.id)
    .map(s => {
      const sig = sessionPersistSignature(s);
      const isDirty = lastPersistedSessionMeta.get(s.id) !== sig;
      return {
        id: s.id,
        sig,
        data: isDirty ? cloneForIdb(s) : null,
        raw: s
      };
    });
  return new Promise(resolve => {
    pendingIdbResolvers.push({ resolve, onConflict });
    flushPendingIdbWrite();
  });
}

async function readIdbSessionsV2OrLegacy() {
  // Do not let a late broadcast install a snapshot from before a local edit.
  while (activeIdbWrite) await activeIdbWrite;
  const epoch = writeEpoch;
  const idxRes = await idbGetResult(SESSIONS_INDEX_KEY);
  if (epoch !== writeEpoch) return readIdbSessionsV2OrLegacy();
  if (!idxRes.ok) {
    return { ok: false, sessions: null, isV2: false };
  }
  const idxVal = idxRes.value;
  if (idxVal && idxVal.version === 2 && Array.isArray(idxVal.order)) {
    const order = idxVal.order.filter(Boolean);
    const manyRes = await idbGetMany(order.map(sessionRecordKey));
    if (!manyRes.ok) {
      return { ok: false, sessions: null, isV2: true };
    }
    const rawList = [];
    for (const id of order) {
      const rec = manyRes.values.get(sessionRecordKey(id));
      if (rec && typeof rec === "object") {
        rawList.push(normalizeSession(rec));
      }
    }
    if (epoch !== writeEpoch) return readIdbSessionsV2OrLegacy();
    recordCommittedSessionMeta(rawList, idxVal.revision ?? idxVal.updatedAt ?? 0);
    return {
      ok: true,
      sessions: rawList.length > 0 ? rawList : null,
      isV2: true
    };
  }

  const legacyRes = await idbGetResult(SESSIONS_STORAGE_KEY);
  if (!legacyRes.ok) {
    return { ok: false, sessions: null, isV2: false };
  }
  const legacyRaw = legacyRes.value;
  return {
    ok: true,
    sessions: Array.isArray(legacyRaw) && legacyRaw.length > 0 ? legacyRaw.map(normalizeSession) : null,
    isV2: false
  };
}

/**
 * Read sessions directly from IndexedDB without localStorage migration side effects.
 */
export async function loadSessionsFromIdbOnly() {
  if (!isIndexedDbAvailable()) {
    return { ok: true, sessions: loadSessions() };
  }
  const res = await readIdbSessionsV2OrLegacy();
  return { ok: res.ok, sessions: res.sessions };
}

function readLegacyLocalStorageSessions() {
  const hasAnyKey = LEGACY_SESSION_STORAGE_KEYS.some(k => readStorageRaw(k) !== null);
  if (!hasAnyKey) return { hasAnyKey: false, sessions: null };

  const primary = readStorageJSON(SESSIONS_STORAGE_KEY);
  const v2 = readStorageJSON(LEGACY_V2_SESSIONS_KEY);
  const v1 = readStorageJSON(LEGACY_V1_SESSIONS_KEY);
  const legacySolves = getValidLegacySolves(LEGACY_SOLVES_KEY);
  const legacyLayerSolves = getValidLegacySolves(LEGACY_LAYER_SOLVES_KEY);

  let sessions = null;
  if (Array.isArray(primary) && primary.length > 0) {
    sessions = primary.map(normalizeSession);
    const layerSess = sessions.find(s => s.id === "layer");
    if (layerSess && layerSess.solves.length === 0 && legacyLayerSolves.length) {
      layerSess.solves = [...legacyLayerSolves];
    }
    if (Array.isArray(v2) && v2.length > 0) {
      const existingIds = new Set(sessions.map(s => s.id));
      const extra = v2
        .filter(s => s && !existingIds.has(s.id) && Array.isArray(s.solves) && s.solves.length > 0)
        .map(normalizeSession);
      if (extra.length > 0) sessions.push(...extra);
    }
  } else if (Array.isArray(v2) && v2.length > 0) {
    sessions = v2.map(normalizeSession);
  } else if (Array.isArray(v1) && v1.length > 0) {
    sessions = v1.map(s => normalizeSession({ ...s, puzzle: s.puzzle || "222" }));
  } else if (legacySolves.length || legacyLayerSolves.length) {
    sessions = createInitialMainSessions();
  }

  return { hasAnyKey: true, sessions };
}

export async function loadAndMigrateSessionsFromIdb() {
  if (!isIndexedDbAvailable()) {
    return { migrated: false, sessions: null, backend: "localStorage" };
  }

  const idbRead = await readIdbSessionsV2OrLegacy();
  if (!idbRead.ok) {
    return { migrated: false, sessions: null, backend: "indexeddb", readError: true };
  }
  const idbSessions = idbRead.sessions;
  const { hasAnyKey, sessions: lsSessions } = readLegacyLocalStorageSessions();

  if (idbSessions && lsSessions && lsSessions.length > 0) {
    const merged = mergeSessionLists(idbSessions, lsSessions);
    const ok = await saveSessionsToIdb(merged);
    if (ok) {
      for (const k of LEGACY_SESSION_STORAGE_KEYS) removeStorageKey(k);
    }
    return { migrated: ok, sessions: merged, backend: "indexeddb" };
  }

  if (!idbSessions && lsSessions && lsSessions.length > 0) {
    const ok = await saveSessionsToIdb(lsSessions);
    if (ok) {
      for (const k of LEGACY_SESSION_STORAGE_KEYS) removeStorageKey(k);
    }
    return { migrated: ok, sessions: lsSessions, backend: "indexeddb" };
  }

  if (idbSessions) {
    if (hasAnyKey) {
      for (const k of LEGACY_SESSION_STORAGE_KEYS) removeStorageKey(k);
    }
    return { migrated: false, sessions: idbSessions, backend: "indexeddb" };
  }

  return { migrated: false, sessions: null, backend: "indexeddb" };
}

export function getActiveSessionId() {
  return readStorageRaw(ACTIVE_SESSION_STORAGE_KEY) || "";
}

export function setActiveSessionId(id) {
  writeStorageRaw(ACTIVE_SESSION_STORAGE_KEY, id || "");
}

export function getSessionsForPuzzle(sessions, puzzle) {
  return (sessions || []).filter(s => s && (s.puzzle || "222") === puzzle);
}

/**
 * Most recent activity timestamp for a session (lastUsedAt, updatedAt, or newest solve).
 */
export function getSessionLastUsedAt(sess) {
  if (!sess || typeof sess !== "object") return 0;
  let maxTs = Math.max(Number(sess.lastUsedAt || 0), Number(sess.updatedAt || 0));
  if (Array.isArray(sess.solves)) {
    for (const sv of sess.solves) {
      const t = Number(sv?.at || 0);
      if (Number.isFinite(t) && t > maxTs) maxTs = t;
    }
  }
  return Number.isFinite(maxTs) ? maxTs : 0;
}

/**
 * Most recent solve timestamp (`sv.at`) in a session, ignoring session metadata updates.
 */
export function getSessionLastSolveAt(sess) {
  if (!sess || typeof sess !== "object" || !Array.isArray(sess.solves)) return 0;
  let maxTs = 0;
  for (const sv of sess.solves) {
    const t = Number(sv?.at || 0);
    if (Number.isFinite(t) && t > maxTs) maxTs = t;
  }
  return maxTs;
}

/**
 * Order sessions by most recent solve timestamp (`sv.at`) first, tie-breaking equal/empty
 * sessions by lastUsedAt/updatedAt, active session, and original order.
 */
export function sortSessionsByLastSolve(sessions = [], activeSessionId = "") {
  const pool = (Array.isArray(sessions) ? sessions : []).filter(Boolean);
  const origIdx = new Map(pool.map((sess, i) => [sess, i]));
  const lastSolveMap = new Map(pool.map(sess => [sess, getSessionLastSolveAt(sess)]));
  const lastUsedMap = new Map(pool.map(sess => [sess, getSessionLastUsedAt(sess)]));
  return [...pool].sort((a, b) => {
    const solveDiff = (lastSolveMap.get(b) || 0) - (lastSolveMap.get(a) || 0);
    if (solveDiff !== 0) return solveDiff;
    const usedDiff = (lastUsedMap.get(b) || 0) - (lastUsedMap.get(a) || 0);
    if (usedDiff !== 0) return usedDiff;
    if (a.id === activeSessionId && b.id !== activeSessionId) return -1;
    if (b.id === activeSessionId && a.id !== activeSessionId) return 1;
    return (origIdx.get(a) ?? 0) - (origIdx.get(b) ?? 0);
  });
}

/**
 * Return puzzle sessions filtered by dropdown visibility and ordered by most recent solve first.
 * Always keeps the active session visible (and falls back to all matching if none remain).
 */
export function getDropdownSessionsForPuzzle(sessions = [], puzzle = "222", activeSessionId = "") {
  const matching = (Array.isArray(sessions) ? sessions : []).filter(
    sess => sess && (sess.puzzle || "222") === puzzle
  );
  const visible = matching.filter(
    sess => !sess.hiddenFromDropdown || sess.id === activeSessionId
  );
  const pool = visible.length > 0 ? visible : matching;
  return sortSessionsByLastSolve(pool, activeSessionId);
}

/**
 * Returns zero-solve sessions eligible for bulk deletion under `puzzleFilter` and `targetFilter`,
 * guaranteeing at least one session remains for every puzzle group.
 */
export function collectDeletableEmptySessions(
  sessions = [],
  { puzzleFilter = "all", targetFilter = "all", timingFilter = "all", activeSessionId = "" } = {}
) {
  const list = Array.isArray(sessions) ? sessions.filter(Boolean) : [];
  const byPuzzle = new Map();
  for (const sess of list) {
    const puzzle = sess.puzzle || "222";
    if (!byPuzzle.has(puzzle)) byPuzzle.set(puzzle, []);
    byPuzzle.get(puzzle).push(sess);
  }

  const matchesFilters = (sess) => (
    (puzzleFilter === "all" || (sess.puzzle || "222") === puzzleFilter) &&
    (targetFilter === "all" || (sess.target || "full") === targetFilter) &&
    (timingFilter === "all" || getEffectiveSessionTimingMode(sess) === timingFilter)
  );

  const deletableIds = new Set();
  for (const group of byPuzzle.values()) {
    const candidateEmpty = group.filter(
      sess => matchesFilters(sess) && (!Array.isArray(sess.solves) || sess.solves.length === 0)
    );
    if (candidateEmpty.length === 0) continue;

    if (candidateEmpty.length < group.length) {
      for (const sess of candidateEmpty) deletableIds.add(sess.id);
      continue;
    }

    // All sessions in this puzzle group are empty and matched by filters: preserve active (or MRU).
    let keep = candidateEmpty.find(sess => sess.id === activeSessionId);
    if (!keep) {
      keep = candidateEmpty[0];
      let bestTs = getSessionLastUsedAt(keep);
      for (let i = 1; i < candidateEmpty.length; i++) {
        const ts = getSessionLastUsedAt(candidateEmpty[i]);
        if (ts > bestTs) {
          keep = candidateEmpty[i];
          bestTs = ts;
        }
      }
    }
    for (const sess of candidateEmpty) {
      if (sess !== keep) deletableIds.add(sess.id);
    }
  }

  return list.filter(sess => matchesFilters(sess) && deletableIds.has(sess.id));
}

/**
 * Merge solves from one or more source sessions of the same puzzle into `targetId`,
 * deduplicating and sorting chronologically via `mergeSolveLists`.
 */
export function mergeMultipleSessions(
  sessions = [],
  { sourceIds = [], targetId = "", deleteSources = true, allowCrossTarget = false, now = Date.now() } = {}
) {
  const list = Array.isArray(sessions) ? sessions : [];
  const target = list.find(s => s && s.id === targetId);
  if (!target) {
    return { ok: false, reason: "Target session not found." };
  }

  const seenSourceIds = new Set();
  const sources = [];
  for (const rawId of (Array.isArray(sourceIds) ? sourceIds : [])) {
    if (!rawId || rawId === targetId || seenSourceIds.has(rawId)) continue;
    seenSourceIds.add(rawId);
    const found = list.find(s => s && s.id === rawId);
    if (found) sources.push(found);
  }
  if (sources.length === 0) {
    return { ok: false, reason: "Select at least one session to merge." };
  }

  const targetPuzzle = target.puzzle || "222";
  if (sources.some(src => (src.puzzle || "222") !== targetPuzzle)) {
    return { ok: false, reason: "Only sessions for the same puzzle can be merged." };
  }

  const targetSolveTarget = target.target || "full";
  if (!allowCrossTarget && sources.some(src => (src.target || "full") !== targetSolveTarget)) {
    return { ok: false, reason: "Only sessions with the same solve target can be merged." };
  }

  let mergedSolves = mergeSolveLists([], target.solves || []);
  const targetBeforeCount = Array.isArray(target.solves) ? target.solves.length : 0;
  for (const src of sources) {
    mergedSolves = mergeSolveLists(mergedSolves, src.solves || []);
  }
  const addedSolves = Math.max(0, mergedSolves.length - targetBeforeCount);
  const maxLastUsedAt = Math.max(
    getSessionLastUsedAt(target),
    ...sources.map(getSessionLastUsedAt)
  );

  const updatedTarget = {
    ...target,
    puzzle: targetPuzzle,
    target: targetSolveTarget,
    solves: mergedSolves,
    updatedAt: now
  };
  if (maxLastUsedAt > 0) {
    updatedTarget.lastUsedAt = maxLastUsedAt;
  }

  const removedIds = deleteSources ? sources.map(s => s.id) : [];
  const removedSet = new Set(removedIds);
  const nextSessions = list
    .filter(s => s && !removedSet.has(s.id))
    .map(s => (s.id === targetId ? updatedTarget : s));

  return {
    ok: true,
    sessions: nextSessions,
    target: updatedTarget,
    removedIds,
    addedSolves,
    totalSolves: mergedSolves.length
  };
}

function makeUniqueSessionName(sessions = [], baseName = "Session") {
  const existingNames = new Set((sessions || []).map(s => (s?.name || "").trim().toLowerCase()));
  let finalName = baseName;
  let suffix = 2;
  while (existingNames.has(finalName.toLowerCase())) {
    finalName = `${baseName} ${suffix}`;
    suffix++;
  }
  return finalName;
}

function rankBestMatchingSession(matching = []) {
  if (matching.length <= 1) return matching[0] || null;
  const lastUsedMap = new Map(matching.map(sess => [sess, getSessionLastUsedAt(sess)]));
  const ranked = [...matching].sort((a, b) => {
    const diff = (lastUsedMap.get(b) || 0) - (lastUsedMap.get(a) || 0);
    if (diff !== 0) return diff;
    const aSolves = Array.isArray(a.solves) ? a.solves.length : 0;
    const bSolves = Array.isArray(b.solves) ? b.solves.length : 0;
    return bSolves - aSolves;
  });
  return ranked[0];
}

export function pickMostRecentSession(sessions = [], { puzzle = null, target = null } = {}) {
  const list = (Array.isArray(sessions) ? sessions : []).filter(s => s && typeof s === "object");
  if (list.length === 0) return null;

  let pool = list;
  if (puzzle) {
    const byPuzzle = pool.filter(s => (s.puzzle || "222") === puzzle);
    if (byPuzzle.length > 0) pool = byPuzzle;
  }
  if (target) {
    const byTarget = pool.filter(s => (s.target || "full") === target);
    if (byTarget.length > 0) pool = byTarget;
  }
  return rankBestMatchingSession(pool);
}

function getSolveDedupeKey(sv) {
  if (!sv) return "";
  if (sv.uid) return `uid:${sv.uid}`;
  const raw = sv.rawMs != null && Number.isFinite(sv.rawMs) ? sv.rawMs : sv.ms;
  return `at:${sv.at || 0}|${raw || 0}|${sv.scramble || ""}`;
}

function mergeSolveLists(existingSolves = [], incomingSolves = []) {
  const byKey = new Map();
  for (const sv of existingSolves) {
    if (!sv) continue;
    byKey.set(getSolveDedupeKey(sv), sv);
  }
  for (const sv of incomingSolves) {
    if (!sv) continue;
    const key = getSolveDedupeKey(sv);
    if (!byKey.has(key)) byKey.set(key, sv);
  }
  const merged = [...byKey.values()];
  merged.sort((a, b) => (a.at || 0) - (b.at || 0));
  return merged;
}

/**
 * Resolve which session should be active when selecting a Solve Target for a puzzle.
 * - Keeps the active session if its puzzle & target already match.
 * - Switches to the most-recently-active existing session for (puzzle, target) if one exists.
 * - Retargets the current session if it belongs to `puzzle` and still has 0 solves.
 * - Otherwise creates a dedicated session for (puzzle, target) so solves never mix across targets.
 */
export function resolveSessionForTarget(
  sessions = [],
  activeSessionId = "",
  puzzleId = "222",
  targetId = "full",
  { puzzleShortName = "", targetLabel = "", timingMode = null, inputMode = null } = {}
) {
  const puzzle = puzzleId || "222";
  const target = targetId || "full";
  const list = Array.isArray(sessions) ? sessions : [];
  const current = list.find(s => s && s.id === activeSessionId) || null;

  const compatible = s => s && (s.puzzle || "222") === puzzle && (s.target || "full") === target
    && (!inputMode || sessionInput(s)?.id === inputMode)
    && (!timingMode || getEffectiveSessionTimingMode(s) === timingMode);
  if (compatible(current)) return { action: "unchanged", session: current };

  const matching = list.filter(compatible);
  if (matching.length > 0) {
    return { action: "switched", session: rankBestMatchingSession(matching) };
  }

  if (!timingMode && !inputMode && current && (current.puzzle || "222") === puzzle && (!current.solves || current.solves.length === 0)) {
    current.puzzle = puzzle;
    current.target = target;
    current.updatedAt = Date.now();
    return { action: "retargeted", session: current };
  }

  const baseName = `${puzzleShortName || puzzle} ${targetLabel || target}`.trim();
  const newSession = {
    id: "session-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7),
    puzzle,
    name: makeUniqueSessionName(list, baseName),
    target,
    ...(timingMode ? { timingMode } : {}),
    ...(inputMode ? { inputMode } : {}),
    size: current?.size || "medium",
    showCube: current?.showCube ?? true,
    inspection: current?.inspection ?? true,
    solves: [],
    updatedAt: Date.now()
  };

  return { action: "created", session: newSession };
}

/**
 * Compute a dry-run plan for splitting a mixed-puzzle / mixed-target session (or fixing a single-target mismatch)
 * into dedicated target-pure sessions.
 */
export function planSessionSplitByTarget(
  sessions = [],
  sessionId = "",
  {
    puzzleShortName = "",
    getPuzzleShortName = null,
    getTargetLabel = (t) => t || "Full Solve",
    destinationMode = "merge",
    reservedSessions = null
  } = {}
) {
  const list = Array.isArray(sessions) ? sessions : [];
  const sess = list.find(s => s && s.id === sessionId) || null;
  if (!sess || !Array.isArray(sess.solves) || sess.solves.length === 0) {
    return {
      canSplit: false,
      needsRetargetOnly: false,
      hasTargetSplit: false,
      hasTimingSplit: false,
      movedCount: 0,
      legacyUntaggedCount: 0,
      destinations: []
    };
  }

  const sessPuzzle = sess.puzzle || "222";
  const sessTarget = sess.target || "full";
  const explicitSessTiming = normalizeSessionTimingMode(sess.timingMode);
  const defaultTiming = explicitSessTiming || "timer";
  const byGroup = new Map();
  let legacyUntaggedCount = 0;

  for (const sv of sess.solves) {
    const { puzzle: p, target: t, inferredFromLegacy } = inferSolvePuzzleAndTarget(sv, sessPuzzle, sessTarget);
    if (inferredFromLegacy) legacyUntaggedCount += 1;
    const tm = inferSolveTimingMode(sv, defaultTiming);
    const key = `${p}::${t}::${tm}`;
    if (!byGroup.has(key)) byGroup.set(key, { puzzle: p, target: t, timingMode: tm, solves: [] });
    byGroup.get(key).solves.push(sv);
  }

  if (byGroup.size === 1) {
    const [onlyGroup] = byGroup.values();
    const samePuzzleTarget = onlyGroup.puzzle === sessPuzzle && onlyGroup.target === sessTarget;
    const sameTiming = !explicitSessTiming || onlyGroup.timingMode === explicitSessTiming;
    if (samePuzzleTarget && sameTiming) {
      return {
        canSplit: false,
        needsRetargetOnly: false,
        hasTargetSplit: false,
        hasTimingSplit: false,
        movedCount: 0,
        legacyUntaggedCount,
        destinations: []
      };
    }
    return {
      canSplit: true,
      needsRetargetOnly: true,
      hasTargetSplit: !samePuzzleTarget,
      hasTimingSplit: !sameTiming,
      sourceSessionId: sess.id,
      sourceSessionName: sess.name,
      puzzle: sessPuzzle,
      keepPuzzle: onlyGroup.puzzle,
      keepTarget: onlyGroup.target,
      keepTargetLabel: getTargetLabel(onlyGroup.target, onlyGroup.puzzle),
      keepTimingMode: onlyGroup.timingMode,
      keepTimingLabel: getTimingModeLabel(onlyGroup.timingMode),
      keepSolves: onlyGroup.solves,
      keepCount: onlyGroup.solves.length,
      movedCount: 0,
      legacyUntaggedCount,
      destinations: []
    };
  }

  const homeExactKey = explicitSessTiming ? `${sessPuzzle}::${sessTarget}::${explicitSessTiming}` : null;
  let keepKey = (homeExactKey && byGroup.has(homeExactKey)) ? homeExactKey : null;
  if (!keepKey) {
    const matchingHome = [...byGroup.entries()].filter(
      ([, grp]) => grp.puzzle === sessPuzzle && grp.target === sessTarget
    );
    const candidates = matchingHome.length > 0 ? matchingHome : [...byGroup.entries()];
    let bestCount = -1;
    for (const [k, grp] of candidates) {
      if (grp.solves.length > bestCount) {
        bestCount = grp.solves.length;
        keepKey = k;
      }
    }
  }
  const keepGroup = byGroup.get(keepKey);
  const groups = [...byGroup.values()];
  const hasTargetSplit = groups.some(g => g.puzzle !== keepGroup.puzzle || g.target !== keepGroup.target);
  const hasTimingSplit = groups.some(g => g.timingMode !== keepGroup.timingMode);

  const reservedNames = Array.isArray(reservedSessions) ? reservedSessions : [...list];
  const destinations = [];
  let movedCount = 0;

  for (const [key, grp] of byGroup.entries()) {
    if (key === keepKey) continue;
    movedCount += grp.solves.length;
    const matches = destinationMode === "create"
      ? []
      : list.filter((s) => {
          if (!s || s.id === sess.id) return false;
          if ((s.puzzle || "222") !== grp.puzzle || (s.target || "full") !== grp.target) return false;
          if (hasTimingSplit) {
            const explicitTm = normalizeSessionTimingMode(s.timingMode);
            if (explicitTm) return explicitTm === grp.timingMode;
            const effTm = getEffectiveSessionTimingMode(s);
            return effTm === grp.timingMode;
          }
          return true;
        });
    const existingDest = matches.length > 0 ? rankBestMatchingSession(matches) : null;
    const pShort = typeof getPuzzleShortName === "function"
      ? getPuzzleShortName(grp.puzzle)
      : (grp.puzzle === sessPuzzle ? (puzzleShortName || grp.puzzle) : grp.puzzle);
    const targetLabel = getTargetLabel(grp.target, grp.puzzle);
    const timingLabel = getTimingModeLabel(grp.timingMode);
    if (existingDest) {
      destinations.push({
        puzzle: grp.puzzle,
        puzzleLabel: pShort,
        target: grp.target,
        targetLabel,
        timingMode: grp.timingMode,
        timingLabel,
        count: grp.solves.length,
        solves: grp.solves,
        action: "merge",
        sessionId: existingDest.id,
        sessionName: existingDest.name
      });
    } else {
      let baseName;
      if (hasTimingSplit && grp.puzzle === keepGroup.puzzle && grp.target === keepGroup.target) {
        baseName = `${sess.name} (${timingLabel})`;
      } else if (hasTimingSplit) {
        baseName = `${pShort || grp.puzzle} ${targetLabel} (${timingLabel})`.trim();
      } else {
        baseName = `${pShort || grp.puzzle} ${targetLabel}`.trim();
      }
      const newName = makeUniqueSessionName(reservedNames, baseName);
      reservedNames.push({ name: newName });
      destinations.push({
        puzzle: grp.puzzle,
        puzzleLabel: pShort,
        target: grp.target,
        targetLabel,
        timingMode: grp.timingMode,
        timingLabel,
        count: grp.solves.length,
        solves: grp.solves,
        action: "create",
        sessionId: null,
        sessionName: newName
      });
    }
  }

  return {
    canSplit: destinations.length > 0,
    needsRetargetOnly: false,
    hasTargetSplit,
    hasTimingSplit,
    sourceSessionId: sess.id,
    sourceSessionName: sess.name,
    puzzle: sessPuzzle,
    keepPuzzle: keepGroup.puzzle,
    keepTarget: keepGroup.target,
    keepTargetLabel: getTargetLabel(keepGroup.target, keepGroup.puzzle),
    keepTimingMode: keepGroup.timingMode,
    keepTimingLabel: getTimingModeLabel(keepGroup.timingMode),
    keepSolves: keepGroup.solves,
    keepCount: keepGroup.solves.length,
    movedCount,
    legacyUntaggedCount,
    destinations
  };
}

function stampSolvePuzzleTarget(sv, puzzle, target, now = 0, timingMode = null) {
  if (!sv || typeof sv !== "object") return sv;
  const tm = normalizeSessionTimingMode(timingMode);
  if (sv.puzzle === puzzle && sv.target === target && (!tm || sv.timingMode === tm)) return sv;
  return {
    ...sv,
    puzzle,
    target,
    ...(tm ? { timingMode: tm } : {}),
    ...(now > 0 ? { updatedAt: Math.max(Number(sv.updatedAt || 0), now) } : {})
  };
}

/**
 * Execute a puzzle/target/timing split (or single-target/timing mismatch fix) on `sessionId`,
 * stamping normalized `puzzle`, `target`, and `timingMode` on kept and moved solves so sessions stay unmixed.
 */
export function splitSessionByTarget(
  sessions = [],
  sessionId = "",
  opts = {}
) {
  const plan = planSessionSplitByTarget(sessions, sessionId, opts);
  if (!plan.canSplit) {
    return { ...plan, createdSessions: [], modifiedSessions: [] };
  }

  const list = Array.isArray(sessions) ? sessions : [];
  const sess = list.find(s => s && s.id === sessionId);
  if (!sess) {
    return { canSplit: false, needsRetargetOnly: false, movedCount: 0, destinations: [], createdSessions: [], modifiedSessions: [] };
  }
  const now = Number(opts?.now) || Date.now();
  const createdSessions = [];
  const modifiedSessions = [];

  const finalKeepPuzzle = plan.keepPuzzle || plan.puzzle;
  const finalKeepTarget = plan.keepTarget || "full";
  const finalKeepTiming = (plan.hasTimingSplit || normalizeSessionTimingMode(sess.timingMode))
    ? (plan.keepTimingMode || "timer")
    : null;
  sess.puzzle = finalKeepPuzzle;
  sess.target = finalKeepTarget;
  if (finalKeepTiming) sess.timingMode = finalKeepTiming;
  if (!sessionInput(sess)) delete sess.inputMode;
  sess.solves = plan.keepSolves.map(sv => stampSolvePuzzleTarget(sv, finalKeepPuzzle, finalKeepTarget, now, finalKeepTiming));
  sess.splitAt = Math.max(Number(sess.splitAt || 0), now);
  sess.updatedAt = now;
  modifiedSessions.push(sess);

  for (const dest of plan.destinations) {
    const destPuzzle = dest.puzzle || plan.puzzle;
    const destTarget = dest.target || "full";
    const destTiming = (plan.hasTimingSplit || normalizeSessionTimingMode(dest.timingMode))
      ? (dest.timingMode || "timer")
      : null;
    const stampedSolves = dest.solves.map(sv => stampSolvePuzzleTarget(sv, destPuzzle, destTarget, now, destTiming));

    if (dest.action === "merge") {
      const targetSess = list.find(s => s && s.id === dest.sessionId);
      if (targetSess) {
        if (destTiming && !normalizeSessionTimingMode(targetSess.timingMode)) {
          targetSess.timingMode = destTiming;
        }
        targetSess.solves = mergeSolveLists(targetSess.solves || [], stampedSolves);
        targetSess.updatedAt = now;
        modifiedSessions.push(targetSess);
      }
    } else {
      const newSession = {
        id: "session-" + now + "-" + Math.random().toString(36).slice(2, 7),
        puzzle: destPuzzle,
        name: dest.sessionName,
        target: destTarget,
        ...(destTiming ? { timingMode: destTiming } : {}),
        size: sess.size || "medium",
        showCube: sess.showCube ?? true,
        inspection: sess.inspection ?? true,
        solves: mergeSolveLists([], stampedSolves),
        splitAt: now,
        updatedAt: now
      };
      dest.sessionId = newSession.id;
      createdSessions.push(newSession);
    }
  }

  return {
    ...plan,
    createdSessions,
    modifiedSessions
  };
}

/**
 * Dry-run preview of bulk-splitting / restructuring all mixed or mismatched sessions
 * matching `puzzleFilter`, `targetFilter`, and `timingFilter`.
 */
export function planRestructureSessionsByTarget(
  sessions = [],
  {
    puzzleFilter = "all",
    targetFilter = "all",
    timingFilter = "all",
    destinationMode = "merge",
    getPuzzleShortName = null,
    getTargetLabel = (t) => t || "Full Solve"
  } = {}
) {
  const list = Array.isArray(sessions) ? sessions.filter(Boolean) : [];
  const reservedSessions = list.map(s => ({ name: s.name || "" }));
  const plans = [];
  let totalMovedSolves = 0;
  let totalRetargetedSessions = 0;

  for (const sess of list) {
    const pid = sess.puzzle || "222";
    const tgt = sess.target || "full";
    const tm = getEffectiveSessionTimingMode(sess);
    if (puzzleFilter !== "all" && pid !== puzzleFilter) continue;
    if (targetFilter !== "all" && tgt !== targetFilter) continue;
    if (timingFilter !== "all" && tm !== timingFilter) continue;

    const pShort = typeof getPuzzleShortName === "function" ? getPuzzleShortName(pid) : pid;
    const plan = planSessionSplitByTarget(list, sess.id, {
      puzzleShortName: pShort,
      getPuzzleShortName,
      getTargetLabel,
      destinationMode,
      reservedSessions
    });
    if (!plan.canSplit) continue;
    plans.push(plan);
    totalMovedSolves += plan.movedCount;
    if (plan.needsRetargetOnly) totalRetargetedSessions += 1;
  }

  return {
    totalMixedSessions: plans.length,
    totalMovedSolves,
    totalRetargetedSessions,
    plans
  };
}

/**
 * Bulk split/restructure every mixed or mismatched session matching `(puzzleFilter, targetFilter, timingFilter)`
 * into clean single-target, single-timing sessions.
 */
export function restructureSessionsByTarget(
  sessions = [],
  {
    puzzleFilter = "all",
    targetFilter = "all",
    timingFilter = "all",
    destinationMode = "merge",
    getPuzzleShortName = null,
    getTargetLabel = (t) => t || "Full Solve",
    now = Date.now()
  } = {}
) {
  const working = Array.isArray(sessions) ? sessions.filter(Boolean).map(s => ({ ...s, solves: Array.isArray(s.solves) ? [...s.solves] : [] })) : [];
  const candidateIds = working
    .filter(sess => (
      (puzzleFilter === "all" || (sess.puzzle || "222") === puzzleFilter) &&
      (targetFilter === "all" || (sess.target || "full") === targetFilter) &&
      (timingFilter === "all" || getEffectiveSessionTimingMode(sess) === timingFilter)
    ))
    .map(s => s.id);

  let restructuredCount = 0;
  let movedCount = 0;
  let retargetedCount = 0;
  const createdSessions = [];
  const modifiedIds = new Set();
  const plans = [];

  for (let i = 0; i < candidateIds.length; i++) {
    const id = candidateIds[i];
    const sess = working.find(s => s.id === id);
    if (!sess) continue;
    const pid = sess.puzzle || "222";
    const pShort = typeof getPuzzleShortName === "function" ? getPuzzleShortName(pid) : pid;

    const res = splitSessionByTarget(working, id, {
      puzzleShortName: pShort,
      getPuzzleShortName,
      getTargetLabel,
      destinationMode,
      now: now + i
    });
    if (!res.canSplit) continue;

    if (res.createdSessions.length > 0) {
      working.push(...res.createdSessions);
      createdSessions.push(...res.createdSessions);
    }
    for (const ms of res.modifiedSessions) {
      if (ms?.id) modifiedIds.add(ms.id);
    }
    restructuredCount += 1;
    movedCount += res.movedCount;
    if (res.needsRetargetOnly) retargetedCount += 1;
    plans.push(res);
  }

  return {
    changed: restructuredCount > 0,
    restructuredCount,
    movedCount,
    retargetedCount,
    createdSessions,
    modifiedSessions: working.filter(s => modifiedIds.has(s.id)),
    plans,
    sessions: working
  };
}
