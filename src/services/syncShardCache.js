// IndexedDB-backed (with in-instance fallback) cache of verified Drive shards & delta chunks.
// Eliminates redundant ?alt=media downloads for unchanged settings, stats, sessions, and delta bases.

import { isIndexedDbAvailable, idbGet, idbSet, idbDelete } from '../state/indexedDbStore.js';

export const SYNC_SHARD_CACHE_PREFIX = "sync_shard_cache_v1:";
export const MAX_SHARD_CACHE_ENTRIES = 500;

function sanitizeCacheState(raw) {
  const entries = {};
  if (raw && typeof raw === "object" && raw.entries && typeof raw.entries === "object") {
    const valid = Object.entries(raw.entries)
      .filter(([fid, entry]) => (
        Boolean(fid) &&
        entry &&
        typeof entry === "object" &&
        typeof entry.sha256 === "string" &&
        entry.data !== undefined
      ))
      .sort((a, b) => Number(b[1].cachedAt || 0) - Number(a[1].cachedAt || 0))
      .slice(0, MAX_SHARD_CACHE_ENTRIES);

    for (const [fid, entry] of valid) {
      entries[fid] = {
        sha256: String(entry.sha256).toLowerCase(),
        kind: String(entry.kind || ""),
        data: entry.data,
        cachedAt: Number(entry.cachedAt || 0)
      };
    }
  }
  return { entries };
}

export function createSyncShardCache(accountKey = "") {
  const cacheKey = `${SYNC_SHARD_CACHE_PREFIX}${accountKey || "default"}`;
  let fallbackState = { entries: {} };

  async function load() {
    if (isIndexedDbAvailable()) {
      const stored = await idbGet(cacheKey);
      if (stored && typeof stored === "object") {
        fallbackState = sanitizeCacheState(stored);
        return fallbackState;
      }
    }
    fallbackState = sanitizeCacheState(fallbackState);
    return fallbackState;
  }

  function getVerifiedEntry(cacheState, fileId, expectedSha256, expectedKind = null) {
    if (!cacheState?.entries || !fileId || !expectedSha256) return null;
    const entry = cacheState.entries[fileId];
    if (!entry || entry.data === undefined) return null;
    if (String(entry.sha256 || "").toLowerCase() !== String(expectedSha256).toLowerCase()) {
      return null;
    }
    if (expectedKind && entry.kind !== expectedKind) {
      return null;
    }
    return entry.data;
  }

  function setEntry(cacheState, { fileId, sha256, kind, data, nowMs = Date.now() }) {
    if (!cacheState?.entries || !fileId || !sha256 || data === undefined) return false;
    cacheState.entries[fileId] = {
      sha256: String(sha256).toLowerCase(),
      kind: String(kind || ""),
      data,
      cachedAt: Number(nowMs) || Date.now()
    };
    return true;
  }

  function pruneToLiveIds(cacheState, liveFileIds) {
    if (!cacheState?.entries) return false;
    const liveSet = liveFileIds instanceof Set ? liveFileIds : new Set(liveFileIds || []);
    let changed = false;
    for (const fid of Object.keys(cacheState.entries)) {
      if (!liveSet.has(fid)) {
        delete cacheState.entries[fid];
        changed = true;
      }
    }
    const keys = Object.keys(cacheState.entries);
    if (keys.length > MAX_SHARD_CACHE_ENTRIES) {
      const sorted = keys.sort(
        (a, b) => Number(cacheState.entries[b]?.cachedAt || 0) - Number(cacheState.entries[a]?.cachedAt || 0)
      );
      for (const staleKey of sorted.slice(MAX_SHARD_CACHE_ENTRIES)) {
        delete cacheState.entries[staleKey];
        changed = true;
      }
    }
    return changed;
  }

  async function save(cacheState) {
    fallbackState = sanitizeCacheState(cacheState);
    if (isIndexedDbAvailable()) {
      await idbSet(cacheKey, fallbackState);
    }
  }

  async function clear() {
    fallbackState = { entries: {} };
    if (isIndexedDbAvailable()) {
      await idbDelete(cacheKey);
    }
  }

  return {
    cacheKey,
    load,
    getVerifiedEntry,
    setEntry,
    pruneToLiveIds,
    save,
    clear
  };
}
