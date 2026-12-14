// Sharded, gzip-compressed Google Drive appDataFolder storage with SHA-256 verification and rotating manifest backup.

import { SYNC_SCHEMA_VERSION, mergeSyncPayloads } from './syncMerge.js';
import {
  SYNC_MANIFEST_VERSION,
  ShardCorruptionError,
  gzipJson,
  gunzipJson,
  wrapVerifiedEnvelope,
  unwrapVerifiedEnvelope,
  sanitizeSessionFileKey,
  splitPayloadIntoShards,
  reassembleShardsToPayload,
  diffManifestShards
} from './syncShards.js';
import {
  computeSessionDelta,
  applySessionDeltas,
  shouldUseDeltaChunk
} from './syncDeltaLog.js';

import { DRIVE_FILES_URL, DRIVE_UPLOAD_URL, DRIVE_PREFIX, DRIVE_SYNC_FILENAME } from "./driveProtocol.js";

export { DRIVE_FILES_URL, DRIVE_UPLOAD_URL };
export const LEGACY_DRIVE_SYNC_FILENAME = DRIVE_SYNC_FILENAME;
export const DRIVE_MANIFEST_FILENAME = DRIVE_PREFIX + "cubing-sync-manifest.json";
export const DRIVE_MANIFEST_BACKUP_FILENAME = DRIVE_PREFIX + "cubing-sync-manifest.prev.json";
export const DRIVE_SETTINGS_SHARD_PREFIX = DRIVE_PREFIX + "cubing-sync-settings";
export const DRIVE_STATS_SHARD_PREFIX = DRIVE_PREFIX + "cubing-sync-stats";
export const DRIVE_SESSION_SHARD_PREFIX = DRIVE_PREFIX + "cubing-sync-session-";
export const DRIVE_DELTA_SHARD_PREFIX = DRIVE_PREFIX + "cubing-sync-delta-";

function buildBinaryMultipartBody(metadata, dataBytes, dataMimeType) {
  const boundary = `sync_${Math.random().toString(36).slice(2)}_${Date.now()}`;
  const encoder = new TextEncoder();
  const headerPart = encoder.encode(
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: ${dataMimeType}\r\n\r\n`
  );
  const payloadBytes = dataBytes instanceof Uint8Array
    ? dataBytes
    : (dataBytes instanceof ArrayBuffer ? new Uint8Array(dataBytes) : encoder.encode(String(dataBytes ?? "")));
  const closingPart = encoder.encode(`\r\n--${boundary}--`);

  const body = new Uint8Array(headerPart.byteLength + payloadBytes.byteLength + closingPart.byteLength);
  body.set(headerPart, 0);
  body.set(payloadBytes, headerPart.byteLength);
  body.set(closingPart, headerPart.byteLength + payloadBytes.byteLength);
  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body
  };
}

async function runBounded(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const count = Math.max(1, Math.min(limit, items.length || 1));
  const runners = Array.from({ length: count }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function listAppDataFiles(driveFetch, accessToken) {
  const query = new URLSearchParams({
    spaces: "appDataFolder", pageSize: "1000", orderBy: "modifiedTime desc",
    fields: "nextPageToken,incompleteSearch,files(id,name,modifiedTime,size,md5Checksum)",
    q: "trashed=false"
  });
  const files = [];
  const seen = new Set();
  for (;;) {
    const res = await driveFetch(`${DRIVE_FILES_URL}?${query}`, accessToken, { method: "GET" });
    const page = await res.json();
    if (!Array.isArray(page?.files) || page.incompleteSearch || seen.has(page.nextPageToken)) {
      throw new Error("Incomplete Drive listing. Sync paused to protect your files.");
    }
    for (const file of page.files) {
      if (file.name === DRIVE_SYNC_FILENAME || file.name?.startsWith(DRIVE_PREFIX + "cubing-sync-")) {
        files.push(file);
      }
    }
    if (!page.nextPageToken) return files;
    seen.add(page.nextPageToken);
    query.set("pageToken", page.nextPageToken);
  }
}

export async function findDriveFileByName(driveFetch, accessToken, name) {
  const query = `name='${name}' and trashed=false`;
  const url = `${DRIVE_FILES_URL}?spaces=appDataFolder&fields=${encodeURIComponent("files(id,name,modifiedTime,size,md5Checksum)")}&orderBy=${encodeURIComponent("modifiedTime desc")}&q=${encodeURIComponent(query)}`;
  const res = await driveFetch(url, accessToken, { method: "GET" });
  const json = await res.json();
  const files = Array.isArray(json?.files) ? json.files : [];
  return files[0] || null;
}

export async function downloadDriveBinary(driveFetch, fileId, accessToken) {
  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}?alt=media`;
  const res = await driveFetch(url, accessToken, { method: "GET" });
  if (typeof res.arrayBuffer === "function") {
    return new Uint8Array(await res.arrayBuffer());
  }
  return await res.text();
}

export async function createDriveBinaryFile(driveFetch, { name, mimeType, bytes }, accessToken) {
  const { contentType, body } = buildBinaryMultipartBody(
    {
      name,
      parents: ["appDataFolder"],
      mimeType
    },
    bytes,
    mimeType
  );
  const url = `${DRIVE_UPLOAD_URL}?uploadType=multipart&fields=${encodeURIComponent("id,modifiedTime,size,md5Checksum")}`;
  const res = await driveFetch(url, accessToken, {
    method: "POST",
    headers: { "Content-Type": contentType },
    body
  });
  return res.json();
}

export async function updateDriveMediaFile(driveFetch, fileId, { mimeType, bytes }, accessToken, { unload = false } = {}) {
  const body = bytes instanceof Uint8Array
    ? bytes
    : (bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : String(bytes ?? ""));
  const url = `${DRIVE_UPLOAD_URL}/${encodeURIComponent(fileId)}?uploadType=media&fields=${encodeURIComponent("id,modifiedTime,size,md5Checksum")}`;
  const fetchOpts = {
    method: "PATCH",
    headers: { "Content-Type": mimeType },
    body
  };
  const byteLen = typeof body === "string" ? body.length : body.byteLength;
  if (unload && byteLen < 60000) {
    fetchOpts.keepalive = true;
  }
  const res = await driveFetch(url, accessToken, fetchOpts);
  return res.json();
}

export async function deleteDriveFile(driveFetch, fileId, accessToken) {
  if (!fileId) return;
  const url = `${DRIVE_FILES_URL}/${encodeURIComponent(fileId)}`;
  try {
    await driveFetch(url, accessToken, { method: "DELETE" });
  } catch (err) {
    if (err?.status !== 404) {
      // Deletion is post-commit GC only; ignore transient cleanup errors
    }
  }
}

// Authentication and transport failures are not evidence of broken data.
// Propagate them so the caller can renew or retry without replacing a file.
function rethrowTransportError(error) {
  if ((error?.status && error.status !== 404) || error instanceof TypeError ||
      error?.name === "AbortError" || error?.name === "TimeoutError") throw error;
}

async function tryLoadManifestFile(driveFetch, file, accessToken) {
  if (!file?.id) return null;
  try {
    const raw = await downloadDriveBinary(driveFetch, file.id, accessToken);
    const parsed = await gunzipJson(raw);
    const manifest = await unwrapVerifiedEnvelope(parsed, "manifest");
    if (!manifest || typeof manifest !== "object" || manifest.v !== SYNC_MANIFEST_VERSION) {
      return null;
    }
    return manifest;
  } catch (error) {
    rethrowTransportError(error);
    return null;
  }
}

async function loadVerifiedShardWithBackup(driveFetch, kind, entry, accessToken, cacheCtx = null) {
  if (!entry?.fileId) return { ok: false, data: null, corrupted: false, recoveredFromBackup: false, fromCache: false };
  if (cacheCtx?.shardCache && cacheCtx?.cacheState) {
    const cached = cacheCtx.shardCache.getVerifiedEntry(cacheCtx.cacheState, entry.fileId, entry.sha256, kind);
    if (cached !== null) {
      return { ok: true, data: cached, corrupted: false, recoveredFromBackup: false, fromCache: true };
    }
  }
  try {
    const raw = await downloadDriveBinary(driveFetch, entry.fileId, accessToken);
    const parsed = await gunzipJson(raw);
    const data = await unwrapVerifiedEnvelope(parsed, kind, entry.sha256);
    if (cacheCtx?.shardCache && cacheCtx?.cacheState) {
      cacheCtx.shardCache.setEntry(cacheCtx.cacheState, {
        fileId: entry.fileId,
        sha256: entry.sha256,
        kind,
        data,
        nowMs: cacheCtx.nowMs
      });
      cacheCtx.cacheDirty = true;
    }
    return { ok: true, data, corrupted: false, recoveredFromBackup: false, fromCache: false };
  } catch (primaryErr) {
    rethrowTransportError(primaryErr);
    if (entry.prevFileId) {
      try {
        const backupRaw = await downloadDriveBinary(driveFetch, entry.prevFileId, accessToken);
        const backupParsed = await gunzipJson(backupRaw);
        const backupData = await unwrapVerifiedEnvelope(backupParsed, kind, entry.prevSha256 || null);
        return { ok: true, data: backupData, corrupted: true, recoveredFromBackup: true, fromCache: false };
      } catch (error) { rethrowTransportError(error); }
    }
    return { ok: false, data: null, corrupted: true, recoveredFromBackup: false, fromCache: false, error: primaryErr };
  }
}

export async function loadRemoteShardedState(driveFetch, accessToken, { shardCache = null, nowFn = () => Date.now() } = {}) {
  const files = await listAppDataFiles(driveFetch, accessToken);
  const byName = new Map();
  for (const f of files) {
    if (f?.name && !byName.has(f.name)) {
      byName.set(f.name, f);
    }
  }

  const manifestFile = byName.get(DRIVE_MANIFEST_FILENAME) || null;
  const backupManifestFile = byName.get(DRIVE_MANIFEST_BACKUP_FILENAME) || null;
  const legacyFile = byName.get(LEGACY_DRIVE_SYNC_FILENAME) || null;

  let manifest = await tryLoadManifestFile(driveFetch, manifestFile, accessToken);
  let recoveredFromBackup = false;

  if (!manifest && backupManifestFile) {
    manifest = await tryLoadManifestFile(driveFetch, backupManifestFile, accessToken);
    if (manifest) {
      recoveredFromBackup = true;
    }
  }

  if (!manifest) {
    if (manifestFile || backupManifestFile) throw new Error("No valid Drive manifest. Sync paused.");
    if (legacyFile?.id) {
      const legacyRaw = await downloadDriveBinary(driveFetch, legacyFile.id, accessToken);
      const legacyPayload = await gunzipJson(legacyRaw);
      if (legacyPayload && typeof legacyPayload === "object") {
        return {
          mode: "legacy",
          manifest: null,
          manifestFile,
          backupManifestFile,
          legacyFile,
          payload: legacyPayload,
          recoveredFromBackup: false,
          corruptedShards: [],
          files
        };
      }
    }
    return {
      mode: "empty",
      manifest: null,
      manifestFile,
      backupManifestFile,
      legacyFile,
      payload: null,
      recoveredFromBackup: false,
      corruptedShards: [],
      files
    };
  }

  // A Dev manifest must never reference production shards, including backup
  // and delta IDs that might later be garbage collected.
  function checkReferences(candidate) {
    if (!DRIVE_PREFIX) return;
    const allowed = new Set(files.map(f => f.id));
    for (const id of collectManifestLiveFileIds(candidate)) {
      if (!allowed.has(id)) throw new Error("Unexpected file reference outside this Drive workspace.");
    }
  }
  checkReferences(manifest);

  const cacheState = shardCache ? await shardCache.load() : null;
  const cacheCtx = shardCache && cacheState ? { shardCache, cacheState, nowMs: nowFn(), cacheDirty: false } : null;

  const corruptedShards = [];
  const [settingsRes, statsRes] = await Promise.all([
    loadVerifiedShardWithBackup(driveFetch, "settings", manifest.settings, accessToken, cacheCtx),
    loadVerifiedShardWithBackup(driveFetch, "stats", manifest.stats, accessToken, cacheCtx)
  ]);
  let cacheHits = (settingsRes.fromCache ? 1 : 0) + (statsRes.fromCache ? 1 : 0);
  let downloadedCount = (!settingsRes.fromCache && manifest.settings?.fileId ? 1 : 0) + (!statsRes.fromCache && manifest.stats?.fileId ? 1 : 0);

  if (settingsRes.corrupted) {
    corruptedShards.push({ kind: "settings", recoveredFromBackup: settingsRes.recoveredFromBackup });
  }
  if (statsRes.corrupted) {
    corruptedShards.push({ kind: "stats", recoveredFromBackup: statsRes.recoveredFromBackup });
  }

  // If primary manifest settings could not load at all, try backup manifest as last resort
  if (!settingsRes.ok && !recoveredFromBackup && backupManifestFile) {
    const fallbackManifest = await tryLoadManifestFile(driveFetch, backupManifestFile, accessToken);
    if (fallbackManifest) {
      checkReferences(fallbackManifest);
      manifest = fallbackManifest;
      recoveredFromBackup = true;
      const retrySettings = await loadVerifiedShardWithBackup(driveFetch, "settings", manifest.settings, accessToken, cacheCtx);
      if (retrySettings.ok) {
        Object.assign(settingsRes, retrySettings);
      }
    }
  }

  const sessionEntries = Object.entries(manifest.sessions || {});
  const sessionShards = {};
  await runBounded(sessionEntries, 6, async ([sessionId, entry]) => {
    const res = await loadVerifiedShardWithBackup(driveFetch, "session", entry, accessToken, cacheCtx);
    if (res.fromCache) cacheHits += 1;
    else if (entry?.fileId) downloadedCount += 1;
    if (res.corrupted) {
      corruptedShards.push({ kind: "session", sessionId, recoveredFromBackup: res.recoveredFromBackup });
    }
    if (!res.ok || !res.data || typeof res.data !== "object") {
      return;
    }

    let materialized = res.data;
    const deltasList = Array.isArray(entry.deltas) ? entry.deltas : [];
    if (deltasList.length > 0 && !res.recoveredFromBackup) {
      const deltaResults = await runBounded(deltasList, 4, async (deltaEntry) => {
        if (!deltaEntry?.fileId) return { ok: false, corrupted: true, fileId: "", fromCache: false };
        if (cacheCtx) {
          const cachedDelta = cacheCtx.shardCache.getVerifiedEntry(
            cacheCtx.cacheState,
            deltaEntry.fileId,
            deltaEntry.sha256,
            "session-delta"
          );
          if (cachedDelta !== null) {
            return { ok: true, delta: cachedDelta, fromCache: true };
          }
        }
        try {
          const raw = await downloadDriveBinary(driveFetch, deltaEntry.fileId, accessToken);
          const parsed = await gunzipJson(raw);
          const delta = await unwrapVerifiedEnvelope(parsed, "session-delta", deltaEntry.sha256 || null);
          if (cacheCtx) {
            cacheCtx.shardCache.setEntry(cacheCtx.cacheState, {
              fileId: deltaEntry.fileId,
              sha256: deltaEntry.sha256,
              kind: "session-delta",
              data: delta,
              nowMs: cacheCtx.nowMs
            });
            cacheCtx.cacheDirty = true;
          }
          return { ok: true, delta, fromCache: false };
        } catch (error) {
          rethrowTransportError(error);
          return { ok: false, corrupted: true, fileId: deltaEntry.fileId, fromCache: false };
        }
      });

      const validDeltas = [];
      for (const dr of deltaResults) {
        if (dr.fromCache) cacheHits += 1;
        else downloadedCount += 1;
        if (dr.ok && dr.delta) {
          validDeltas.push(dr.delta);
        } else if (dr.corrupted) {
          corruptedShards.push({ kind: "session-delta", sessionId, fileId: dr.fileId });
        }
      }

      if (validDeltas.length > 0) {
        materialized = applySessionDeltas(res.data, validDeltas) || res.data;
      }
    }

    sessionShards[sessionId] = materialized;
  });

  if (cacheCtx) {
    const liveIds = collectManifestLiveFileIds(manifest);
    const pruned = cacheCtx.shardCache.pruneToLiveIds(cacheCtx.cacheState, liveIds);
    if (cacheCtx.cacheDirty || pruned) {
      await cacheCtx.shardCache.save(cacheCtx.cacheState);
    }
  }

  const payload = reassembleShardsToPayload({
    manifest,
    settingsShard: settingsRes.ok ? settingsRes.data : {},
    statsShard: statsRes.ok ? statsRes.data : { stats: {} },
    sessionShards
  });

  return {
    mode: "sharded",
    manifest,
    manifestFile,
    backupManifestFile,
    legacyFile,
    payload,
    remoteSessionShards: sessionShards,
    recoveredFromBackup,
    corruptedShards,
    cacheHits,
    downloadedCount,
    files
  };
}

function makeShardFilename(prefix, key, compressed) {
  return `${prefix}${key}.${compressed ? "json.gz" : "json"}`;
}

async function uploadEncodedEnvelope(driveFetch, { filename, kind, data, nowMs }, accessToken) {
  const { envelope, sha256 } = await wrapVerifiedEnvelope(kind, data, nowMs);
  const encoded = await gzipJson(envelope);
  const created = await createDriveBinaryFile(driveFetch, {
    name: filename,
    mimeType: encoded.mimeType,
    bytes: encoded.bytes
  }, accessToken);
  return {
    fileId: created?.id || "",
    modifiedTime: created?.modifiedTime || "",
    sha256,
    compressed: encoded.compressed,
    byteLength: encoded.bytes.byteLength,
    rawByteLength: encoded.rawByteLength,
    solveCount: kind === "session" && Array.isArray(data?.solves) ? data.solves.length : undefined
  };
}

async function writeManifestFile(driveFetch, existingFile, defaultName, envelope, accessToken, { unload = false } = {}) {
  const jsonText = JSON.stringify(envelope);
  const bytes = new TextEncoder().encode(jsonText);
  const mimeType = "application/json; charset=UTF-8";

  if (existingFile?.id) {
    try {
      const updated = await updateDriveMediaFile(
        driveFetch,
        existingFile.id,
        { mimeType, bytes },
        accessToken,
        { unload }
      );
      return { id: updated?.id || existingFile.id, modifiedTime: updated?.modifiedTime || "" };
    } catch (err) {
      if (err?.status !== 404) throw err;
    }
  }

  const created = await createDriveBinaryFile(driveFetch, {
    name: defaultName,
    mimeType,
    bytes
  }, accessToken);
  return { id: created?.id || "", modifiedTime: created?.modifiedTime || "" };
}

function collectManifestLiveFileIds(manifest) {
  const liveIds = new Set();
  if (!manifest || typeof manifest !== "object") return liveIds;
  if (manifest.settings?.fileId) liveIds.add(manifest.settings.fileId);
  if (manifest.settings?.prevFileId) liveIds.add(manifest.settings.prevFileId);
  if (manifest.stats?.fileId) liveIds.add(manifest.stats.fileId);
  if (manifest.stats?.prevFileId) liveIds.add(manifest.stats.prevFileId);
  for (const sessEntry of Object.values(manifest.sessions || {})) {
    if (sessEntry?.fileId) liveIds.add(sessEntry.fileId);
    if (sessEntry?.prevFileId) liveIds.add(sessEntry.prevFileId);
    if (Array.isArray(sessEntry?.deltas)) {
      for (const d of sessEntry.deltas) {
        if (d?.fileId) liveIds.add(d.fileId);
      }
    }
  }
  return liveIds;
}

export async function commitShardedState(driveFetch, {
  mergedPayload,
  prevManifest = null,
  prevRemoteSessions = {},
  manifestFile = null,
  backupManifestFile = null,
  accessToken,
  nowMs = Date.now(),
  unload = false,
  deltaConfig = null,
  shardCache = null
}) {
  const { settingsShard, statsShard, sessionShards } = splitPayloadIntoShards(mergedPayload);

  const [settingsWrapped, statsWrapped, sessionWrappedList] = await Promise.all([
    wrapVerifiedEnvelope("settings", settingsShard, nowMs),
    wrapVerifiedEnvelope("stats", statsShard, nowMs),
    Promise.all(
      Object.entries(sessionShards).map(async ([sessionId, sess]) => {
        const wrapped = await wrapVerifiedEnvelope("session", sess, nowMs);
        return { sessionId, sess, ...wrapped };
      })
    )
  ]);

  const sessionHashes = {};
  const sessionDataMap = new Map();
  for (const item of sessionWrappedList) {
    sessionHashes[item.sessionId] = item.sha256;
    sessionDataMap.set(item.sessionId, item);
  }

  const diff = diffManifestShards(prevManifest, {
    settingsSha256: settingsWrapped.sha256,
    statsSha256: statsWrapped.sha256,
    sessionHashes
  });

  if (!diff.hasAnyChange && manifestFile?.id) {
    return {
      manifest: prevManifest,
      manifestFileId: manifestFile.id,
      manifestModifiedTime: manifestFile.modifiedTime || "",
      uploadedShards: { settings: false, stats: false, sessions: [], deltas: [] },
      skippedSessions: Object.keys(sessionHashes)
    };
  }

  const stamp = `${nowMs}`;
  const cleanupFileIds = new Set();
  const newlyCachedEntries = [];

  let nextSettingsEntry;
  if (diff.settingsDirty) {
    const encoded = await gzipJson(settingsWrapped.envelope);
    const created = await createDriveBinaryFile(driveFetch, {
      name: makeShardFilename(DRIVE_SETTINGS_SHARD_PREFIX, `-${stamp}`, encoded.compressed),
      mimeType: encoded.mimeType,
      bytes: encoded.bytes
    }, accessToken);
    if (prevManifest?.settings?.prevFileId) {
      cleanupFileIds.add(prevManifest.settings.prevFileId);
    }
    if (created?.id) {
      newlyCachedEntries.push({
        fileId: created.id,
        sha256: settingsWrapped.sha256,
        kind: "settings",
        data: settingsShard
      });
    }
    nextSettingsEntry = {
      fileId: created?.id || "",
      sha256: settingsWrapped.sha256,
      prevFileId: prevManifest?.settings?.fileId || "",
      prevSha256: prevManifest?.settings?.sha256 || "",
      updatedAt: nowMs
    };
  } else {
    nextSettingsEntry = { ...prevManifest.settings };
  }

  let nextStatsEntry;
  if (diff.statsDirty) {
    const encoded = await gzipJson(statsWrapped.envelope);
    const created = await createDriveBinaryFile(driveFetch, {
      name: makeShardFilename(DRIVE_STATS_SHARD_PREFIX, `-${stamp}`, encoded.compressed),
      mimeType: encoded.mimeType,
      bytes: encoded.bytes
    }, accessToken);
    if (prevManifest?.stats?.prevFileId) {
      cleanupFileIds.add(prevManifest.stats.prevFileId);
    }
    if (created?.id) {
      newlyCachedEntries.push({
        fileId: created.id,
        sha256: statsWrapped.sha256,
        kind: "stats",
        data: statsShard
      });
    }
    nextStatsEntry = {
      fileId: created?.id || "",
      sha256: statsWrapped.sha256,
      prevFileId: prevManifest?.stats?.fileId || "",
      prevSha256: prevManifest?.stats?.sha256 || "",
      updatedAt: nowMs
    };
  } else {
    nextStatsEntry = { ...prevManifest.stats };
  }

  const nextSessions = {};
  const uploadedSessionIds = [];
  const uploadedDeltaSessionIds = [];
  const skippedSessions = [];

  for (const [sessionId, item] of sessionDataMap.entries()) {
    const prevEntry = prevManifest?.sessions?.[sessionId];
    if (!diff.dirtySessionIds.includes(sessionId) && prevEntry?.fileId) {
      nextSessions[sessionId] = { ...prevEntry };
      skippedSessions.push(sessionId);
    }
  }

  if (diff.dirtySessionIds.length > 0) {
    await runBounded(diff.dirtySessionIds, 4, async (sessionId) => {
      const item = sessionDataMap.get(sessionId);
      const prevEntry = prevManifest?.sessions?.[sessionId];
      const prevRemoteSess = prevRemoteSessions?.[sessionId] || null;
      const safeKey = sanitizeSessionFileKey(sessionId);
      const delta = prevRemoteSess ? computeSessionDelta(prevRemoteSess, item.sess, nowMs) : null;

      if (delta && shouldUseDeltaChunk({
        prevSession: prevRemoteSess,
        nextSession: item.sess,
        prevManifestEntry: prevEntry,
        delta,
        config: deltaConfig
      })) {
        const existingDeltas = Array.isArray(prevEntry.deltas) ? prevEntry.deltas : [];
        const deltaSeq = existingDeltas.length + 1;
        const deltaWrapped = await wrapVerifiedEnvelope("session-delta", delta, nowMs);
        const encodedDelta = await gzipJson(deltaWrapped.envelope);
        const createdDelta = await createDriveBinaryFile(driveFetch, {
          name: makeShardFilename(DRIVE_DELTA_SHARD_PREFIX, `${safeKey}-${stamp}-${deltaSeq}`, encodedDelta.compressed),
          mimeType: encodedDelta.mimeType,
          bytes: encodedDelta.bytes
        }, accessToken);

        if (createdDelta?.id) {
          newlyCachedEntries.push({
            fileId: createdDelta.id,
            sha256: deltaWrapped.sha256,
            kind: "session-delta",
            data: delta
          });
        }

        nextSessions[sessionId] = {
          ...prevEntry,
          effectiveSha256: item.sha256,
          solveCount: Array.isArray(item.sess?.solves) ? item.sess.solves.length : 0,
          updatedAt: Number(item.sess?.updatedAt || nowMs),
          deltas: [
            ...existingDeltas,
            {
              fileId: createdDelta?.id || "",
              sha256: deltaWrapped.sha256,
              opCount: delta.opCount,
              createdAt: nowMs
            }
          ]
        };
        uploadedDeltaSessionIds.push(sessionId);
        return;
      }

      // Full immutable base snapshot (new/small session or compaction threshold reached)
      const encoded = await gzipJson(item.envelope);
      const created = await createDriveBinaryFile(driveFetch, {
        name: makeShardFilename(DRIVE_SESSION_SHARD_PREFIX, `${safeKey}-${stamp}`, encoded.compressed),
        mimeType: encoded.mimeType,
        bytes: encoded.bytes
      }, accessToken);
      if (prevEntry?.prevFileId) {
        cleanupFileIds.add(prevEntry.prevFileId);
      }
      if (Array.isArray(prevEntry?.deltas)) {
        for (const oldDelta of prevEntry.deltas) {
          if (oldDelta?.fileId) cleanupFileIds.add(oldDelta.fileId);
        }
      }
      if (created?.id) {
        newlyCachedEntries.push({
          fileId: created.id,
          sha256: item.sha256,
          kind: "session",
          data: item.sess
        });
      }
      nextSessions[sessionId] = {
        fileId: created?.id || "",
        sha256: item.sha256,
        effectiveSha256: item.sha256,
        prevFileId: prevEntry?.fileId || "",
        prevSha256: prevEntry?.sha256 || "",
        solveCount: Array.isArray(item.sess?.solves) ? item.sess.solves.length : 0,
        updatedAt: Number(item.sess?.updatedAt || nowMs),
        deltas: []
      };
      uploadedSessionIds.push(sessionId);
    });
  }

  for (const removedId of diff.removedSessionIds) {
    const oldEntry = prevManifest?.sessions?.[removedId];
    if (oldEntry?.fileId) cleanupFileIds.add(oldEntry.fileId);
    if (oldEntry?.prevFileId) cleanupFileIds.add(oldEntry.prevFileId);
    if (Array.isArray(oldEntry?.deltas)) {
      for (const oldDelta of oldEntry.deltas) {
        if (oldDelta?.fileId) cleanupFileIds.add(oldDelta.fileId);
      }
    }
  }

  const nextManifest = {
    v: SYNC_MANIFEST_VERSION,
    schemaVersion: mergedPayload.schemaVersion ?? SYNC_SCHEMA_VERSION,
    updatedAt: nowMs,
    settings: nextSettingsEntry,
    stats: nextStatsEntry,
    sessions: nextSessions
  };

  // Write rotating backup of previous manifest BEFORE updating primary manifest
  if (prevManifest && typeof prevManifest === "object") {
    const { envelope: backupEnv } = await wrapVerifiedEnvelope("manifest", prevManifest, nowMs);
    await writeManifestFile(
      driveFetch,
      backupManifestFile,
      DRIVE_MANIFEST_BACKUP_FILENAME,
      backupEnv,
      accessToken,
      { unload: false }
    );
  }

  const { envelope: nextManifestEnv } = await wrapVerifiedEnvelope("manifest", nextManifest, nowMs);
  const writtenManifest = await writeManifestFile(
    driveFetch,
    manifestFile,
    DRIVE_MANIFEST_FILENAME,
    nextManifestEnv,
    accessToken,
    { unload }
  );

  // Never delete any file still referenced in nextManifest or backup manifest
  const manifestLiveIds = collectManifestLiveFileIds(nextManifest);
  const liveIds = new Set([
    writtenManifest.id,
    backupManifestFile?.id,
    ...manifestLiveIds
  ].filter(Boolean));

  const toDelete = [...cleanupFileIds].filter(id => id && !liveIds.has(id));
  if (toDelete.length > 0 && !unload) {
    void Promise.all(toDelete.map(id => deleteDriveFile(driveFetch, id, accessToken)));
  }

  if (shardCache) {
    const cacheState = await shardCache.load();
    for (const entry of newlyCachedEntries) {
      shardCache.setEntry(cacheState, { ...entry, nowMs });
    }
    shardCache.pruneToLiveIds(cacheState, manifestLiveIds);
    await shardCache.save(cacheState);
  }

  return {
    manifest: nextManifest,
    manifestFileId: writtenManifest.id || manifestFile?.id || "",
    manifestModifiedTime: writtenManifest.modifiedTime || "",
    uploadedShards: {
      settings: diff.settingsDirty,
      stats: diff.statsDirty,
      sessions: uploadedSessionIds,
      deltas: uploadedDeltaSessionIds
    },
    skippedSessions
  };
}

export async function performShardedDriveSync({
  driveFetch,
  accessToken,
  appStore,
  accountKey = "",
  reason = "manual",
  nowFn = () => Date.now(),
  loadBaseSnapshot,
  saveBaseSnapshot,
  exportLocalPayload,
  applyMergedPayload,
  onDataHydrated,
  countTotalSolves,
  isStaleSession,
  deltaConfig = null,
  shardCache = null
}) {
  let remoteState = await loadRemoteShardedState(driveFetch, accessToken, { shardCache, nowFn });
  if (isStaleSession()) return { aborted: true };

  const localPayload = exportLocalPayload(appStore);
  const baseSnapshot = loadBaseSnapshot(accountKey);

  let merged;
  let summary;
  let localChanged = false;
  let remoteChanged = false;
  let commitRes;

  const hasRemoteData = remoteState.mode !== "empty" && remoteState.payload && typeof remoteState.payload === "object";

  if (hasRemoteData) {
    const mergeResult = mergeSyncPayloads(localPayload, remoteState.payload, baseSnapshot, nowFn());
    merged = mergeResult.merged;
    summary = mergeResult.summary;
    localChanged = mergeResult.localChanged;
    remoteChanged = mergeResult.remoteChanged || remoteState.mode === "legacy";

    if (localChanged) {
      applyMergedPayload(appStore, merged);
      onDataHydrated?.(summary, merged, reason);
    }

    if (remoteChanged) {
      // Optimistic concurrency check on manifest before committing
      if (remoteState.manifestFile?.id && remoteState.manifestFile?.modifiedTime) {
        const latestManifestFile = await findDriveFileByName(driveFetch, accessToken, DRIVE_MANIFEST_FILENAME);
        if (isStaleSession()) return { aborted: true };
        if (
          latestManifestFile &&
          latestManifestFile.id === remoteState.manifestFile.id &&
          latestManifestFile.modifiedTime &&
          latestManifestFile.modifiedTime !== remoteState.manifestFile.modifiedTime
        ) {
          remoteState = await loadRemoteShardedState(driveFetch, accessToken, { shardCache, nowFn });
          if (isStaleSession()) return { aborted: true };
          if (remoteState.payload && typeof remoteState.payload === "object") {
            const freshLocal = exportLocalPayload(appStore);
            const remerge = mergeSyncPayloads(freshLocal, remoteState.payload, baseSnapshot, nowFn());
            merged = remerge.merged;
            summary = remerge.summary;
            localChanged = localChanged || remerge.localChanged;
            remoteChanged = remerge.remoteChanged || remoteState.mode === "legacy";
            if (remerge.localChanged) {
              applyMergedPayload(appStore, merged);
              onDataHydrated?.(summary, merged, reason);
            }
          }
        }
      }

      if (remoteChanged) {
        const isUnload = reason === "unload" || reason === "hide";
        commitRes = await commitShardedState(driveFetch, {
          mergedPayload: merged,
          prevManifest: remoteState.manifest,
          prevRemoteSessions: remoteState.remoteSessionShards || {},
          manifestFile: remoteState.manifestFile,
          backupManifestFile: remoteState.backupManifestFile,
          accessToken,
          nowMs: nowFn(),
          unload: isUnload,
          deltaConfig,
          shardCache
        });
      }
    }
  } else {
    const normalizedSessions = (Array.isArray(localPayload.sessions) ? localPayload.sessions : [])
      .filter(sess => sess && sess.id)
      .map(sess => {
        const out = {
          id: sess.id,
          name: sess.name || "Session",
          puzzle: sess.puzzle || undefined,
          target: sess.target || "full",
          size: sess.size || sess.widgetSize || "medium",
          showCube: sess.showCube !== false,
          inspection: sess.inspection !== false,
          hiddenFromDropdown: Boolean(sess.hiddenFromDropdown),
          solves: Array.isArray(sess.solves) ? sess.solves : []
        };
        if (Number(sess.updatedAt || 0) > 0) out.updatedAt = Number(sess.updatedAt);
        if (Number(sess.lastUsedAt || 0) > 0) out.lastUsedAt = Number(sess.lastUsedAt);
        if (Number(sess.splitAt || 0) > 0) out.splitAt = Number(sess.splitAt);
        return out;
      });
    merged = {
      ...localPayload,
      schemaVersion: SYNC_SCHEMA_VERSION,
      hasLocalSettings: true,
      sessions: normalizedSessions
    };
    const isUnload = reason === "unload" || reason === "hide";
    commitRes = await commitShardedState(driveFetch, {
      mergedPayload: merged,
      prevManifest: null,
      manifestFile: remoteState.manifestFile,
      backupManifestFile: remoteState.backupManifestFile,
      accessToken,
      nowMs: nowFn(),
      unload: isUnload,
      shardCache
    });
    localChanged = false;
    remoteChanged = true;
    summary = {
      addedSolves: 0,
      uploadedSolves: countTotalSolves(merged),
      addedSessions: 0,
      updatedSettings: 0,
      mergedStatsCases: 0,
      mergedTags: 0,
      mergedLabels: 0,
      mergedPreferredAlgs: 0
    };
  }

  if (isStaleSession()) return { aborted: true };

  saveBaseSnapshot(merged, accountKey);

  return {
    aborted: false,
    merged,
    summary,
    localChanged,
    remoteChanged,
    fileId: commitRes?.manifestFileId || remoteState.manifestFile?.id || "",
    manifestModifiedTime: commitRes?.manifestModifiedTime ?? remoteState.manifestFile?.modifiedTime ?? "",
    recoveredFromBackup: Boolean(remoteState.recoveredFromBackup),
    corruptedShards: remoteState.corruptedShards || [],
    cacheHits: remoteState.cacheHits || 0,
    downloadedCount: remoteState.downloadedCount || 0
  };
}
