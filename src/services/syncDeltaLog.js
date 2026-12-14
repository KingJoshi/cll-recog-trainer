// Pure immutable delta-log generator and materializer for large session sync logs.
// Zero DOM dependencies so it runs identically in browser and Node tests.

import {
  getSolveFingerprint,
  canonicalEqual,
  stripDerivedSolveAnalysis
} from './syncMerge.js';

export const DELTA_SESSION_MIN_SOLVES = 200;
export const DELTA_COMPACT_MAX_CHUNKS = 20;
export const DELTA_COMPACT_MAX_OPS = 250;
export const DELTA_MAX_CHANGE_RATIO = 0.4;

const SESSION_META_FIELDS = [
  "name",
  "puzzle",
  "target",
  "timingMode",
  "inputMode",
  "size",
  "showCube",
  "inspection",
  "hiddenFromDropdown",
  "updatedAt",
  "lastUsedAt",
  "splitAt"
];

const OPTIONAL_DELETABLE_META_FIELDS = new Set(["puzzle", "timingMode", "inputMode", "updatedAt", "lastUsedAt", "splitAt"]);

function stripSingleSession(sess) {
  if (!sess || typeof sess !== "object") return null;
  const cleaned = stripDerivedSolveAnalysis({ sessions: [sess] });
  return cleaned?.sessions?.[0] || sess;
}

export function computeSessionDelta(baseSession, nextSession, nowMs = Date.now()) {
  const cleanBase = stripSingleSession(baseSession) || {};
  const cleanNext = stripSingleSession(nextSession) || {};

  let metaPatch = null;
  for (const field of SESSION_META_FIELDS) {
    const prevVal = cleanBase[field];
    const nextVal = cleanNext[field];
    if (!canonicalEqual(prevVal, nextVal)) {
      if (!metaPatch) metaPatch = {};
      metaPatch[field] = nextVal === undefined ? null : nextVal;
    }
  }

  const baseSolves = Array.isArray(cleanBase.solves) ? cleanBase.solves : [];
  const nextSolves = Array.isArray(cleanNext.solves) ? cleanNext.solves : [];

  const baseMap = new Map();
  for (const sv of baseSolves) {
    if (!sv || typeof sv !== "object") continue;
    const fp = getSolveFingerprint(sv);
    if (fp) baseMap.set(fp, sv);
  }

  const nextFpSet = new Set();
  const upsertedSolves = [];
  for (const sv of nextSolves) {
    if (!sv || typeof sv !== "object") continue;
    const fp = getSolveFingerprint(sv);
    if (!fp) {
      upsertedSolves.push(sv);
      continue;
    }
    nextFpSet.add(fp);
    const prevSv = baseMap.get(fp);
    if (!prevSv || !canonicalEqual(prevSv, sv)) {
      upsertedSolves.push(sv);
    }
  }

  const deletedSolveKeys = [];
  for (const fp of baseMap.keys()) {
    if (!nextFpSet.has(fp)) {
      deletedSolveKeys.push(fp);
    }
  }

  const opCount = upsertedSolves.length + deletedSolveKeys.length + (metaPatch ? 1 : 0);

  return {
    sessionId: cleanNext.id || cleanBase.id || "",
    createdAt: Number(nowMs) || Date.now(),
    metaPatch,
    upsertedSolves,
    deletedSolveKeys,
    opCount
  };
}

export function applySessionDeltas(baseSession, deltas = []) {
  if (!baseSession || typeof baseSession !== "object") return null;

  const out = {
    ...baseSession,
    solves: Array.isArray(baseSession.solves) ? [...baseSession.solves] : []
  };

  const list = Array.isArray(deltas) ? deltas : [];
  if (list.length === 0) return out;

  const solveByFp = new Map();
  const unkeyedSolves = [];
  for (const sv of out.solves) {
    if (!sv || typeof sv !== "object") continue;
    const fp = getSolveFingerprint(sv);
    if (fp) solveByFp.set(fp, sv);
    else unkeyedSolves.push(sv);
  }

  for (const delta of list) {
    if (!delta || typeof delta !== "object") continue;

    if (delta.metaPatch && typeof delta.metaPatch === "object") {
      for (const [k, v] of Object.entries(delta.metaPatch)) {
        if (v === null && OPTIONAL_DELETABLE_META_FIELDS.has(k)) {
          delete out[k];
        } else {
          out[k] = v;
        }
      }
    }

    if (Array.isArray(delta.deletedSolveKeys)) {
      for (const fp of delta.deletedSolveKeys) {
        if (fp) solveByFp.delete(fp);
      }
    }

    if (Array.isArray(delta.upsertedSolves)) {
      for (const sv of delta.upsertedSolves) {
        if (!sv || typeof sv !== "object") continue;
        const fp = getSolveFingerprint(sv);
        if (fp) solveByFp.set(fp, sv);
        else unkeyedSolves.push(sv);
      }
    }
  }

  const mergedSolves = [...solveByFp.values(), ...unkeyedSolves];
  mergedSolves.sort((a, b) => Number(a?.at || 0) - Number(b?.at || 0));
  out.solves = mergedSolves;
  return out;
}

export function shouldUseDeltaChunk({
  prevSession,
  nextSession,
  prevManifestEntry,
  delta,
  config = null
} = {}) {
  if (!prevManifestEntry?.fileId || !prevSession || !nextSession || !delta) {
    return false;
  }

  const cfg = {
    minSolves: DELTA_SESSION_MIN_SOLVES,
    maxChunks: DELTA_COMPACT_MAX_CHUNKS,
    maxOps: DELTA_COMPACT_MAX_OPS,
    maxChangeRatio: DELTA_MAX_CHANGE_RATIO,
    ...(config && typeof config === "object" ? config : {})
  };

  const prevCount = Array.isArray(prevSession.solves) ? prevSession.solves.length : 0;
  if (prevCount < cfg.minSolves) return false;
  if (!Number.isFinite(delta.opCount) || delta.opCount <= 0) return false;
  // Splitting/retargeting a session must compact into a clean base shard rather than appending deltas
  if (delta.metaPatch && delta.metaPatch.splitAt !== undefined) return false;

  const existingDeltas = Array.isArray(prevManifestEntry.deltas) ? prevManifestEntry.deltas : [];
  if (existingDeltas.length + 1 > cfg.maxChunks) return false;

  const existingOps = existingDeltas.reduce((sum, d) => sum + Math.max(1, Number(d?.opCount || 1)), 0);
  if (existingOps + delta.opCount > cfg.maxOps) return false;

  const nextCount = Array.isArray(nextSession.solves) ? nextSession.solves.length : 0;
  const maxChangedOps = Math.max(25, Math.floor(nextCount * cfg.maxChangeRatio));
  if (delta.opCount > maxChangedOps) return false;

  return true;
}
