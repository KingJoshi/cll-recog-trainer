import test from "node:test";
import assert from "node:assert/strict";

import { AppStore } from "../src/state/appStore.js";
import { clearPreferredAlgsCache, onPreferredAlgChange, setPreferredAlg } from "../src/data/algRegistry.js";
import { initSyncTracking, loadSyncMeta } from "../src/services/syncStorage.js";
import { GoogleDriveSyncService } from "../src/services/googleDriveSync.js";
import {
  LEGACY_DRIVE_SYNC_FILENAME,
  DRIVE_MANIFEST_FILENAME,
  DRIVE_MANIFEST_BACKUP_FILENAME
} from "../src/services/driveShardStore.js";
import { isGzipBytes, gunzipJson } from "../src/services/syncShards.js";

function createMemoryStorage() {
  const store = new Map();
  return {
    get length() { return store.size; },
    key(i) { return [...store.keys()][i] ?? null; },
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); }
  };
}

function installStorageEnv() {
  const prevLocal = globalThis.localStorage;
  const prevSession = globalThis.sessionStorage;
  globalThis.localStorage = createMemoryStorage();
  globalThis.sessionStorage = createMemoryStorage();
  clearPreferredAlgsCache();
  return () => {
    clearPreferredAlgsCache();
    if (prevLocal === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLocal;
    if (prevSession === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = prevSession;
  };
}

function createFakeGis(tokenPrefix = "tok") {
  let seq = 0;
  return async () => ({
    accounts: {
      oauth2: {
        initTokenClient(cfg) {
          return {
            callback: cfg.callback,
            error_callback: cfg.error_callback,
            requestAccessToken() {
              seq += 1;
              this.callback({ access_token: `${tokenPrefix}-${seq}`, expires_in: 3600 });
            }
          };
        }
      }
    }
  });
}

function parseBinaryMultipartBody(body, contentType) {
  const m = String(contentType || "").match(/boundary=([^\s;]+)/);
  assert.ok(m, `Missing multipart boundary in ${contentType}`);
  const boundaryBytes = new TextEncoder().encode(`--${m[1]}`);
  const buf = body instanceof Uint8Array
    ? body
    : (body instanceof ArrayBuffer ? new Uint8Array(body) : new TextEncoder().encode(String(body || "")));

  const indexOfSeq = (haystack, needle, from = 0) => {
    outer: for (let i = from; i <= haystack.byteLength - needle.byteLength; i++) {
      for (let j = 0; j < needle.byteLength; j++) {
        if (haystack[i + j] !== needle[j]) continue outer;
      }
      return i;
    }
    return -1;
  };

  const sep = new TextEncoder().encode("\r\n\r\n");
  const b1 = indexOfSeq(buf, boundaryBytes, 0);
  const metaHeaderEnd = indexOfSeq(buf, sep, b1);
  const b2 = indexOfSeq(buf, boundaryBytes, metaHeaderEnd + sep.byteLength);
  const metaBytes = buf.slice(metaHeaderEnd + sep.byteLength, b2 - 2);
  const metadata = JSON.parse(new TextDecoder().decode(metaBytes));

  const dataHeaderEnd = indexOfSeq(buf, sep, b2);
  const b3 = indexOfSeq(buf, boundaryBytes, dataHeaderEnd + sep.byteLength);
  const dataBytes = buf.slice(dataHeaderEnd + sep.byteLength, b3 - 2);
  return { metadata, dataBytes };
}

function createMemoryDriveServer({ initialFiles = [], clockRef = () => Date.now(), onManifestMetaQuery = null } = {}) {
  const files = new Map();
  let nextId = 1;
  const uploads = [];

  for (const init of initialFiles) {
    const id = init.id || `drive-${nextId++}`;
    files.set(id, {
      id,
      name: init.name,
      mimeType: init.mimeType || "application/json",
      modifiedTime: init.modifiedTime || new Date(clockRef()).toISOString(),
      content: typeof init.content === "string"
        ? new TextEncoder().encode(init.content)
        : (init.content instanceof Uint8Array ? init.content : new Uint8Array())
    });
  }

  const fetchImpl = async (url, options = {}) => {
    const method = (options.method || "GET").toUpperCase();
    const sUrl = String(url);

    if (sUrl.startsWith("https://www.googleapis.com/oauth2/v3/userinfo")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ sub: "sub-shard-1", email: "cuber@example.com", name: "Cuber" })
      };
    }

    if (sUrl.startsWith("https://www.googleapis.com/drive/v3/files?")) {
      const urlObj = new URL(sUrl);
      const q = urlObj.searchParams.get("q") || "";
      const nameMatch = q.match(/name='([^']+)'/);
      if (nameMatch && nameMatch[1] === DRIVE_MANIFEST_FILENAME && typeof onManifestMetaQuery === "function") {
        await onManifestMetaQuery({ files, findByName });
      }
      let list = [...files.values()];
      if (nameMatch) {
        list = list.filter(f => f.name === nameMatch[1]);
      }
      list.sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          files: list.map(f => ({
            id: f.id,
            name: f.name,
            modifiedTime: f.modifiedTime,
            size: String(f.content.byteLength)
          }))
        })
      };
    }

    const dlMatch = sUrl.match(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)\?alt=media/);
    if (dlMatch && method === "GET") {
      const file = files.get(decodeURIComponent(dlMatch[1]));
      if (!file) return { ok: false, status: 404, text: async () => "Not Found" };
      const bytesCopy = file.content.slice();
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => bytesCopy.buffer,
        text: async () => new TextDecoder().decode(bytesCopy)
      };
    }

    if (sUrl.startsWith("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart") && method === "POST") {
      const ct = options.headers?.["Content-Type"] || "";
      const { metadata, dataBytes } = parseBinaryMultipartBody(options.body, ct);
      const id = `drive-${nextId++}`;
      const modifiedTime = new Date(clockRef() + nextId).toISOString();
      files.set(id, {
        id,
        name: metadata.name,
        mimeType: metadata.mimeType || "application/octet-stream",
        modifiedTime,
        content: dataBytes
      });
      uploads.push({ op: "POST", id, name: metadata.name, byteLength: dataBytes.byteLength });
      return {
        ok: true,
        status: 200,
        json: async () => ({ id, modifiedTime, size: String(dataBytes.byteLength) })
      };
    }

    const patchMatch = sUrl.match(/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\/([^?]+)\?uploadType=media/);
    if (patchMatch && method === "PATCH") {
      const id = decodeURIComponent(patchMatch[1]);
      const existing = files.get(id);
      if (!existing) return { ok: false, status: 404, text: async () => "Not Found" };
      const bytes = options.body instanceof Uint8Array
        ? options.body.slice()
        : new TextEncoder().encode(String(options.body || ""));
      existing.content = bytes;
      existing.modifiedTime = new Date(clockRef() + (++nextId)).toISOString();
      uploads.push({ op: "PATCH", id, name: existing.name, byteLength: bytes.byteLength });
      return {
        ok: true,
        status: 200,
        json: async () => ({ id, modifiedTime: existing.modifiedTime, size: String(bytes.byteLength) })
      };
    }

    const delMatch = sUrl.match(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)$/);
    if (delMatch && method === "DELETE") {
      const id = decodeURIComponent(delMatch[1]);
      files.delete(id);
      return { ok: true, status: 200, text: async () => "" };
    }

    return { ok: false, status: 500, text: async () => `Unhandled ${method} ${sUrl}` };
  };

  const findByName = (name) => [...files.values()].find(f => f.name === name) || null;
  const resetUploadLog = () => { uploads.length = 0; };

  return { files, uploads, fetchImpl, findByName, resetUploadLog };
}

test("Sharded Drive sync uploads gzipped shards and performs partial dirty-only updates", async () => {
  const restoreEnv = installStorageEnv();
  let clock = 1_700_000_000_000;
  const drive = createMemoryDriveServer({ clockRef: () => clock });

  let svc;
  let unsubTrack;
  try {
    const store = new AppStore();
    unsubTrack = initSyncTracking(store, { onPreferredAlgChange });

    store.state.darkMode = true;
    store.saveSettings();
    const sessA = store.state.sessions[0];
    sessA.solves.push({ uid: "s-a1", puzzle: "222", id: "H1", ms: 1200, rawMs: 1200, scramble: "R U R'", at: ++clock });
    const sessB = {
      id: "sess-333-main",
      name: "3x3 Main",
      puzzle: "333",
      target: "full",
      solves: [{ uid: "s-b1", puzzle: "333", id: "full", ms: 11200, rawMs: 11200, scramble: "F R U", at: ++clock }],
      createdAt: clock,
      updatedAt: clock
    };
    store.state.sessions.push(sessB);
    store.saveSessions();
    setPreferredAlg("H1", "cll-h1-1", "222");

    svc = new GoogleDriveSyncService({
      appStore: store,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokS"),
      getClientId: () => "client-1",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });

    const first = await svc.signIn({ interactive: true });
    assert.equal(first.syncResult.ok, true);
    assert.equal(first.syncResult.remoteChanged, true);

    const manifestFile = drive.findByName(DRIVE_MANIFEST_FILENAME);
    assert.ok(manifestFile, "Expected primary manifest on Drive");
    assert.equal(loadSyncMeta().manifestModifiedTime, manifestFile.modifiedTime);
    const manifestEnv = JSON.parse(new TextDecoder().decode(manifestFile.content));
    const manifest = manifestEnv.data;

    // Verify all shards stored as gzip
    const settingsFile = drive.files.get(manifest.settings.fileId);
    assert.ok(isGzipBytes(settingsFile.content), "Expected gzip bytes for settings shard");
    const sessAFile = drive.files.get(manifest.sessions[sessA.id].fileId);
    assert.ok(isGzipBytes(sessAFile.content), "Expected gzip bytes for session A shard");
    const sessBFile = drive.files.get(manifest.sessions[sessB.id].fileId);
    assert.ok(isGzipBytes(sessBFile.content), "Expected gzip bytes for session B shard");
    assert.deepEqual(manifest.sessions[sessB.id].deltas, []);

    // 2nd sync: Add 1 solve ONLY to session B -> ONLY session B shard + manifests should upload!
    drive.resetUploadLog();
    clock += 1000;
    sessB.solves.push({ uid: "s-b2", puzzle: "333", id: "full", ms: 10900, rawMs: 10900, scramble: "L U2 R", at: ++clock });
    sessB.updatedAt = clock;
    store.saveSessions();

    const solveOnlySync = await svc.syncNow({ reason: "manual", interactive: false });
    assert.equal(solveOnlySync.ok, true);
    assert.equal(solveOnlySync.remoteChanged, true);
    assert.equal(loadSyncMeta().manifestModifiedTime, drive.findByName(DRIVE_MANIFEST_FILENAME).modifiedTime);

    const uploadedNames2 = drive.uploads.map(u => u.name);
    assert.equal(uploadedNames2.some(n => n.startsWith("cubing-sync-settings")), false, "Settings must not re-upload on solve change");
    assert.equal(uploadedNames2.some(n => n.startsWith("cubing-sync-stats")), false, "Stats must not re-upload on solve change");
    assert.equal(uploadedNames2.some(n => n.includes(sessA.id)), false, "Untouched Session A must not re-upload");
    assert.equal(uploadedNames2.filter(n => n.startsWith("cubing-sync-session-")).length, 1, "Only Session B should upload");
    assert.ok(uploadedNames2.includes(DRIVE_MANIFEST_BACKUP_FILENAME), "Rotating backup manifest must be written");
    assert.ok(uploadedNames2.includes(DRIVE_MANIFEST_FILENAME), "Primary manifest must be updated");

    // 3rd sync: Change ONLY a setting -> ONLY settings shard + manifests should upload!
    drive.resetUploadLog();
    clock += 1000;
    store.state.simSpeed = 1.5;
    store.saveSettings();

    const settingsOnlySync = await svc.syncNow({ reason: "manual", interactive: false });
    assert.equal(settingsOnlySync.ok, true);
    const uploadedNames3 = drive.uploads.map(u => u.name);
    assert.equal(uploadedNames3.filter(n => n.startsWith("cubing-sync-settings")).length, 1);
    assert.equal(uploadedNames3.some(n => n.startsWith("cubing-sync-session-")), false, "No sessions should re-upload on settings change");
    assert.equal(uploadedNames3.some(n => n.startsWith("cubing-sync-stats")), false);
  } finally {
    unsubTrack?.();
    svc?.destroy();
    restoreEnv();
  }
});

test("Sharded Drive sync recovers cleanly from corrupted manifest AND corrupted primary session shard", async () => {
  let clock = 1_700_005_000_000;
  const drive = createMemoryDriveServer({ clockRef: () => clock });

  // Machine A seeds 2 synced revisions so rotating backups exist on Drive
  const restoreA = installStorageEnv();
  let svcA;
  try {
    const storeA = new AppStore();
    storeA.state.sessions[0].solves.push({ uid: "rev-1", puzzle: "222", id: "H1", ms: 1000, rawMs: 1000, scramble: "R U", at: ++clock });
    storeA.saveSessions();

    svcA = new GoogleDriveSyncService({
      appStore: storeA,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokA"),
      getClientId: () => "client-1",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });
    await svcA.signIn({ interactive: true });

    // Revision 2 adds another solve and writes manifest.prev + session prevFileId
    clock += 500;
    storeA.state.sessions[0].solves.push({ uid: "rev-2", puzzle: "222", id: "U1", ms: 1100, rawMs: 1100, scramble: "F U", at: ++clock });
    storeA.state.sessions[0].updatedAt = clock;
    storeA.saveSessions();
    await svcA.syncNow({ reason: "manual", interactive: false });
  } finally {
    svcA?.destroy();
    restoreA();
  }

  // Case 1: Corrupt primary cubing-sync-manifest.json -> fresh Machine B recovers from manifest.prev.json!
  const manifestFile = drive.findByName(DRIVE_MANIFEST_FILENAME);
  const validManifestBytes = manifestFile.content.slice();
  manifestFile.content = new TextEncoder().encode("{truncated-corrupt-json");

  const restoreB = installStorageEnv();
  let svcB;
  try {
    const storeB = new AppStore();
    svcB = new GoogleDriveSyncService({
      appStore: storeB,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokB"),
      getClientId: () => "client-1",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });
    const resB = await svcB.signIn({ interactive: true });
    assert.equal(resB.syncResult.ok, true);
    assert.ok(storeB.getSolves().some(s => s.uid === "rev-1"), "Recovered solves from backup manifest");
  } finally {
    svcB?.destroy();
    restoreB();
  }

  // Case 2: Restore valid manifest, then corrupt the primary session gzip bytes -> recovers from prevFileId!
  manifestFile.content = validManifestBytes;
  const parsedManifest = JSON.parse(new TextDecoder().decode(validManifestBytes)).data;
  const firstSessionEntry = Object.values(parsedManifest.sessions)[0];
  drive.files.get(firstSessionEntry.fileId).content = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xde, 0xad, 0xbe, 0xef]);

  const restoreC = installStorageEnv();
  let svcC;
  try {
    const storeC = new AppStore();
    svcC = new GoogleDriveSyncService({
      appStore: storeC,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokC"),
      getClientId: () => "client-1",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });
    const resC = await svcC.signIn({ interactive: true });
    assert.equal(resC.syncResult.ok, true);
    assert.ok(storeC.getSolves().some(s => s.uid === "rev-1"), "Recovered session from rolling prevFileId backup");
  } finally {
    svcC?.destroy();
    restoreC();
  }
});

test("Sharded Drive sync migrates legacy speedcube-trainer-sync.json intact without deleting it", async () => {
  let clock = 1_700_010_000_000;
  const legacyPayload = {
    schemaVersion: 1,
    updatedAt: 1000,
    settings: { currentPuzzle: "222", darkMode: true },
    sessions: [{
      id: "default",
      name: "2x2 CLL",
      puzzle: "222",
      target: "cll",
      solves: [{ uid: "legacy-1", puzzle: "222", id: "H1", ms: 1350, rawMs: 1350, scramble: "R U R'", at: 900 }],
      updatedAt: 1000
    }],
    stats: { "222": { cll: { H1: { shown: 4, correct: 3 } } }, H1: { shown: 4, correct: 3 } }
  };

  const drive = createMemoryDriveServer({
    initialFiles: [{
      id: "legacy-single-file",
      name: LEGACY_DRIVE_SYNC_FILENAME,
      content: JSON.stringify(legacyPayload),
      modifiedTime: "2026-12-09T00:00:00.000Z"
    }],
    clockRef: () => clock
  });

  const restore = installStorageEnv();
  let svc;
  try {
    const store = new AppStore();
    svc = new GoogleDriveSyncService({
      appStore: store,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokMig"),
      getClientId: () => "client-1",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });

    const res = await svc.signIn({ interactive: true });
    assert.equal(res.syncResult.ok, true);
    assert.equal(res.syncResult.localChanged, true);
    assert.equal(res.syncResult.remoteChanged, true);

    assert.equal(store.state.darkMode, true);
    assert.ok(store.getSolves().some(s => s.uid === "legacy-1"));
    assert.ok(drive.findByName(DRIVE_MANIFEST_FILENAME), "Migrated account wrote sharded manifest");
    assert.ok(drive.files.get("legacy-single-file"), "Legacy single file preserved untouched as fallback");
    const legacyStillValid = await gunzipJson(drive.files.get("legacy-single-file").content);
    assert.equal(legacyStillValid.sessions[0].solves[0].uid, "legacy-1");
  } finally {
    svc?.destroy();
    restore();
  }
});

test("Sharded Drive sync re-reads and re-merges when remote manifest modifiedTime changes before commit", async () => {
  let clock = 1_700_020_000_000;
  let injectRemoteConflictOnce = false;
  let concurrentSyncFn = null;

  const drive = createMemoryDriveServer({
    clockRef: () => clock,
    onManifestMetaQuery: async () => {
      if (injectRemoteConflictOnce && concurrentSyncFn) {
        injectRemoteConflictOnce = false;
        await concurrentSyncFn();
      }
    }
  });

  // Machine A seeds initial sharded state
  const restoreA = installStorageEnv();
  let storeA;
  let svcA;
  try {
    storeA = new AppStore();
    storeA.state.sessions[0].solves.push({ uid: "seed-1", puzzle: "222", id: "H1", ms: 1500, rawMs: 1500, scramble: "R U", at: ++clock });
    storeA.saveSessions();

    svcA = new GoogleDriveSyncService({
      appStore: storeA,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokConA"),
      getClientId: () => "client-1",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });
    await svcA.signIn({ interactive: true });
  } finally {
    svcA?.destroy();
    restoreA();
  }

  // Machine B signs in (gets seed-1), then adds local-B while Machine A concurrently commits remote-A right before B's optimistic check
  const restoreB = installStorageEnv();
  let svcB;
  try {
    const storeB = new AppStore();
    svcB = new GoogleDriveSyncService({
      appStore: storeB,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokConB"),
      getClientId: () => "client-1",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });
    await svcB.signIn({ interactive: true });
    assert.deepEqual(storeB.getSolves().map(s => s.uid), ["seed-1"]);

    // Add local solve on Machine B
    clock += 500;
    storeB.state.sessions[0].solves.push({ uid: "local-B", puzzle: "222", id: "U1", ms: 1400, rawMs: 1400, scramble: "F U", at: ++clock });
    storeB.state.sessions[0].updatedAt = clock;
    storeB.saveSessions();

    // Prepare concurrent commit from Machine A right when Machine B checks manifest modifiedTime
    injectRemoteConflictOnce = true;
    concurrentSyncFn = async () => {
      const mFile = drive.findByName(DRIVE_MANIFEST_FILENAME);
      const curManifest = JSON.parse(new TextDecoder().decode(mFile.content)).data;
      const sEntry = Object.values(curManifest.sessions)[0];
      const sessEnv = await gunzipJson(drive.files.get(sEntry.fileId).content);
      sessEnv.data.solves.push({ uid: "concurrent-A", puzzle: "222", id: "T1", ms: 1250, rawMs: 1250, scramble: "R2 U", at: ++clock });
      sessEnv.data.updatedAt = clock;
      const { wrapVerifiedEnvelope, gzipJson } = await import("../src/services/syncShards.js");
      const wrappedSess = await wrapVerifiedEnvelope("session", sessEnv.data, clock);
      const gzSess = await gzipJson(wrappedSess.envelope);
      const newSessId = "drive-concurrent-sess";
      drive.files.set(newSessId, {
        id: newSessId,
        name: "cubing-sync-session-concurrent.json.gz",
        mimeType: "application/gzip",
        modifiedTime: new Date(++clock).toISOString(),
        content: gzSess.bytes
      });
      curManifest.sessions[sessEnv.data.id] = {
        ...sEntry,
        fileId: newSessId,
        sha256: wrappedSess.sha256,
        prevFileId: sEntry.fileId,
        prevSha256: sEntry.sha256,
        solveCount: sessEnv.data.solves.length,
        updatedAt: clock
      };
      const wrappedMan = await wrapVerifiedEnvelope("manifest", curManifest, clock);
      mFile.content = new TextEncoder().encode(JSON.stringify(wrappedMan.envelope));
      mFile.modifiedTime = new Date(clock + 999).toISOString();
    };

    const res = await svcB.syncNow({ reason: "manual", interactive: false });
    assert.equal(res.ok, true);
    const finalUids = storeB.getSolves().map(s => s.uid);
    assert.ok(finalUids.includes("seed-1"));
    assert.ok(finalUids.includes("concurrent-A"), "Concurrent remote solve must be preserved on re-merge");
    assert.ok(finalUids.includes("local-B"), "Local solve must be preserved on re-merge");
  } finally {
    svcB?.destroy();
    restoreB();
  }
});
