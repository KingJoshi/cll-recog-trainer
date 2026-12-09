import test from "node:test";
import assert from "node:assert/strict";

import { AppStore } from "../src/state/appStore.js";
import { GoogleDriveSyncService } from "../src/services/googleDriveSync.js";
import { DRIVE_MANIFEST_FILENAME, DRIVE_DELTA_SHARD_PREFIX } from "../src/services/driveShardStore.js";
import { computeSessionDelta, applySessionDeltas, shouldUseDeltaChunk } from "../src/services/syncDeltaLog.js";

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
  return () => {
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
  const metadata = JSON.parse(new TextDecoder().decode(buf.slice(metaHeaderEnd + sep.byteLength, b2 - 2)));
  const dataHeaderEnd = indexOfSeq(buf, sep, b2);
  const b3 = indexOfSeq(buf, boundaryBytes, dataHeaderEnd + sep.byteLength);
  const dataBytes = buf.slice(dataHeaderEnd + sep.byteLength, b3 - 2);
  return { metadata, dataBytes };
}

function createMemoryDrive({ clockRef = () => Date.now() } = {}) {
  const files = new Map();
  let nextId = 1;
  const uploads = [];
  const deletes = [];

  const fetchImpl = async (url, options = {}) => {
    const method = (options.method || "GET").toUpperCase();
    const sUrl = String(url);

    if (sUrl.startsWith("https://www.googleapis.com/oauth2/v3/userinfo")) {
      return { ok: true, status: 200, json: async () => ({ sub: "sub-delta-1", email: "delta@example.com", name: "Delta" }) };
    }
    if (sUrl.startsWith("https://www.googleapis.com/drive/v3/files?")) {
      const urlObj = new URL(sUrl);
      const q = urlObj.searchParams.get("q") || "";
      const nameMatch = q.match(/name='([^']+)'/);
      let list = [...files.values()];
      if (nameMatch) list = list.filter(f => f.name === nameMatch[1]);
      list.sort((a, b) => String(b.modifiedTime).localeCompare(String(a.modifiedTime)));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          files: list.map(f => ({ id: f.id, name: f.name, modifiedTime: f.modifiedTime, size: String(f.content.byteLength) }))
        })
      };
    }
    const dlMatch = sUrl.match(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)\?alt=media/);
    if (dlMatch && method === "GET") {
      const file = files.get(decodeURIComponent(dlMatch[1]));
      if (!file) return { ok: false, status: 404, text: async () => "Not Found" };
      const copy = file.content.slice();
      return { ok: true, status: 200, arrayBuffer: async () => copy.buffer, text: async () => new TextDecoder().decode(copy) };
    }
    if (sUrl.startsWith("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart") && method === "POST") {
      const { metadata, dataBytes } = parseBinaryMultipartBody(options.body, options.headers?.["Content-Type"] || "");
      const id = `drive-${nextId++}`;
      const modifiedTime = new Date(clockRef() + nextId).toISOString();
      files.set(id, { id, name: metadata.name, modifiedTime, content: dataBytes });
      uploads.push({ op: "POST", id, name: metadata.name, byteLength: dataBytes.byteLength });
      return { ok: true, status: 200, json: async () => ({ id, modifiedTime }) };
    }
    const patchMatch = sUrl.match(/^https:\/\/www\.googleapis\.com\/upload\/drive\/v3\/files\/([^?]+)\?uploadType=media/);
    if (patchMatch && method === "PATCH") {
      const id = decodeURIComponent(patchMatch[1]);
      const existing = files.get(id);
      if (!existing) return { ok: false, status: 404, text: async () => "Not Found" };
      const bytes = options.body instanceof Uint8Array ? options.body.slice() : new TextEncoder().encode(String(options.body || ""));
      existing.content = bytes;
      existing.modifiedTime = new Date(clockRef() + (++nextId)).toISOString();
      uploads.push({ op: "PATCH", id, name: existing.name, byteLength: bytes.byteLength });
      return { ok: true, status: 200, json: async () => ({ id, modifiedTime: existing.modifiedTime }) };
    }
    const delMatch = sUrl.match(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)$/);
    if (delMatch && method === "DELETE") {
      const id = decodeURIComponent(delMatch[1]);
      files.delete(id);
      deletes.push(id);
      return { ok: true, status: 200, text: async () => "" };
    }
    return { ok: false, status: 500, text: async () => `Unhandled ${method} ${sUrl}` };
  };

  const findByName = (name) => [...files.values()].find(f => f.name === name) || null;
  const resetLogs = () => { uploads.length = 0; deletes.length = 0; };

  return { files, uploads, deletes, fetchImpl, findByName, resetLogs };
}

function makeLargeSolves(count, startAt = 1_700_000_000_000) {
  return Array.from({ length: count }, (_, i) => ({
    uid: `lg-${i}`,
    puzzle: "333",
    id: "full",
    ms: 10000 + (i % 500),
    rawMs: 10000 + (i % 500),
    scramble: "R U R' U' R' F R2 U' R' U' R U R' F'",
    at: startAt + i * 1000
  }));
}

test("computeSessionDelta and applySessionDeltas handle adds, penalty edits, deletes, and metadata patches", () => {
  const base = {
    id: "default",
    name: "3x3 Main",
    puzzle: "333",
    target: "full",
    size: "medium",
    showCube: true,
    inspection: true,
    hiddenFromDropdown: false,
    updatedAt: 1000,
    solves: makeLargeSolves(10, 1000)
  };

  const next = structuredClone(base);
  next.name = "3x3 Speed";
  next.solves[2].penalty = "+2";
  next.solves[2].ms += 2000;
  next.solves.splice(5, 1); // delete lg-5
  next.solves.push({ uid: "lg-10", puzzle: "333", id: "full", ms: 9500, rawMs: 9500, scramble: "L U R", at: 20000 });
  next.updatedAt = 20000;

  const delta = computeSessionDelta(base, next, 20000);
  assert.equal(delta.metaPatch.name, "3x3 Speed");
  assert.equal(delta.upsertedSolves.length, 2); // edited lg-2 + new lg-10
  assert.deepEqual(delta.deletedSolveKeys.length, 1);
  assert.equal(delta.opCount, 4);

  const materialized = applySessionDeltas(base, [delta]);
  assert.deepEqual(materialized, next);
});

test("Large sessions append tiny delta chunks without replacing base and recover when 1 delta corrupts", async () => {
  let clock = 1_700_100_000_000;
  const drive = createMemoryDrive({ clockRef: () => clock });

  const restoreA = installStorageEnv();
  let svcA;
  let baseFileId;
  let baseByteLen;
  try {
    const storeA = new AppStore();
    storeA.state.sessions[0].solves = makeLargeSolves(220, clock);
    storeA.state.sessions[0].updatedAt = clock;
    storeA.saveSessions();

    svcA = new GoogleDriveSyncService({
      appStore: storeA,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokD"),
      getClientId: () => "client-delta",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });
    await svcA.signIn({ interactive: true });

    const m1 = JSON.parse(new TextDecoder().decode(drive.findByName(DRIVE_MANIFEST_FILENAME).content)).data;
    baseFileId = m1.sessions.default.fileId;
    baseByteLen = drive.files.get(baseFileId).content.byteLength;

    // Add 1 solve -> must upload ONLY tiny delta + manifests, leaving baseFileId untouched
    drive.resetLogs();
    clock += 1000;
    storeA.state.sessions[0].solves.push({ uid: "lg-delta-1", puzzle: "333", id: "full", ms: 9900, rawMs: 9900, scramble: "R2 U2", at: ++clock });
    storeA.state.sessions[0].updatedAt = clock;
    storeA.saveSessions();

    const deltaSync = await svcA.syncNow({ reason: "manual", interactive: false });
    assert.equal(deltaSync.ok, true);
    const deltaUpload = drive.uploads.find(u => u.name.startsWith(DRIVE_DELTA_SHARD_PREFIX));
    assert.ok(deltaUpload, "Expected a delta chunk upload for 220-solve session");
    assert.ok(deltaUpload.byteLength < baseByteLen / 2, `Delta (${deltaUpload.byteLength}B) should be much smaller than base (${baseByteLen}B)`);
    assert.equal(drive.uploads.some(u => u.name.startsWith("cubing-sync-session-")), false, "Base snapshot must NOT re-upload");

    const m2 = JSON.parse(new TextDecoder().decode(drive.findByName(DRIVE_MANIFEST_FILENAME).content)).data;
    assert.equal(m2.sessions.default.fileId, baseFileId);
    assert.equal(m2.sessions.default.deltas.length, 1);

    // Append a 2nd delta solve
    clock += 1000;
    storeA.state.sessions[0].solves.push({ uid: "lg-delta-2", puzzle: "333", id: "full", ms: 9700, rawMs: 9700, scramble: "F2 D'", at: ++clock });
    storeA.state.sessions[0].updatedAt = clock;
    storeA.saveSessions();
    await svcA.syncNow({ reason: "manual", interactive: false });

    // No-op re-sync must perform zero uploads because effectiveSha256 matches
    drive.resetLogs();
    const noopSync = await svcA.syncNow({ reason: "manual", interactive: false });
    assert.equal(noopSync.ok, true);
    assert.equal(noopSync.remoteChanged, false);
    assert.equal(drive.uploads.length, 0, "Expected zero uploads when effectiveSha256 matches");
  } finally {
    svcA?.destroy();
    restoreA();
  }

  // Fresh Machine B receives all 222 solves cleanly
  const restoreB = installStorageEnv();
  let svcB;
  try {
    const storeB = new AppStore();
    svcB = new GoogleDriveSyncService({
      appStore: storeB,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokDB"),
      getClientId: () => "client-delta",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });
    const resB = await svcB.signIn({ interactive: true });
    assert.equal(resB.syncResult.ok, true);
    assert.equal(storeB.getSolves().length, 222);
    assert.equal(storeB.getSolves().some(s => s.uid === "lg-delta-2"), true);
  } finally {
    svcB?.destroy();
    restoreB();
  }

  // Corrupt delta #1 while keeping base + delta #2 intact -> Machine C still recovers base + delta #2!
  const mCur = JSON.parse(new TextDecoder().decode(drive.findByName(DRIVE_MANIFEST_FILENAME).content)).data;
  drive.files.get(mCur.sessions.default.deltas[0].fileId).content = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0xba, 0xad]);

  const restoreC = installStorageEnv();
  let svcC;
  try {
    const storeC = new AppStore();
    svcC = new GoogleDriveSyncService({
      appStore: storeC,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokDC"),
      getClientId: () => "client-delta",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false
    });
    const resC = await svcC.signIn({ interactive: true });
    assert.equal(resC.syncResult.ok, true);
    const uids = new Set(storeC.getSolves().map(s => s.uid));
    assert.equal(uids.size, 221);
    assert.equal(uids.has("lg-delta-2"), true);
    assert.equal(uids.has("lg-delta-1"), false);
  } finally {
    svcC?.destroy();
    restoreC();
  }
});

test("Delta chunks auto-compact into a new immutable base snapshot and delete compacted deltas", async () => {
  let clock = 1_700_200_000_000;
  const drive = createMemoryDrive({ clockRef: () => clock });
  const restore = installStorageEnv();
  let svc;
  try {
    const store = new AppStore();
    store.state.sessions[0].solves = makeLargeSolves(60, clock);
    store.state.sessions[0].updatedAt = clock;
    store.saveSessions();

    svc = new GoogleDriveSyncService({
      appStore: store,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokCmp"),
      getClientId: () => "client-cmp",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false,
      deltaConfig: { minSolves: 50, maxChunks: 2, maxOps: 100 }
    });
    await svc.signIn({ interactive: true });
    const initialBaseId = JSON.parse(new TextDecoder().decode(drive.findByName(DRIVE_MANIFEST_FILENAME).content)).data.sessions.default.fileId;

    // Delta 1 & Delta 2
    for (let k = 1; k <= 2; k++) {
      clock += 500;
      store.state.sessions[0].solves.push({ uid: `cmp-${k}`, puzzle: "333", id: "full", ms: 9000 + k, rawMs: 9000 + k, scramble: "U", at: ++clock });
      store.state.sessions[0].updatedAt = clock;
      store.saveSessions();
      await svc.syncNow({ reason: "manual", interactive: false });
    }
    const beforeCompact = JSON.parse(new TextDecoder().decode(drive.findByName(DRIVE_MANIFEST_FILENAME).content)).data.sessions.default;
    assert.equal(beforeCompact.deltas.length, 2);
    const oldDeltaIds = beforeCompact.deltas.map(d => d.fileId);

    // 3rd edit exceeds maxChunks: 2 -> triggers compaction into new full base + clears deltas + GC old deltas!
    drive.resetLogs();
    clock += 500;
    store.state.sessions[0].solves.push({ uid: "cmp-3", puzzle: "333", id: "full", ms: 9003, rawMs: 9003, scramble: "R", at: ++clock });
    store.state.sessions[0].updatedAt = clock;
    store.saveSessions();
    await svc.syncNow({ reason: "manual", interactive: false });
    await new Promise(r => setTimeout(r, 10));

    const afterCompact = JSON.parse(new TextDecoder().decode(drive.findByName(DRIVE_MANIFEST_FILENAME).content)).data.sessions.default;
    assert.notEqual(afterCompact.fileId, initialBaseId, "Compaction must allocate new base snapshot");
    assert.equal(afterCompact.prevFileId, initialBaseId, "Old base snapshot retained as prevFileId backup");
    assert.deepEqual(afterCompact.deltas, []);
    assert.equal(afterCompact.solveCount, 63);
    for (const did of oldDeltaIds) {
      assert.equal(drive.files.has(did), false, `Compacted delta ${did} should be deleted post-commit`);
    }
  } finally {
    svc?.destroy();
    restore();
  }
});

test("splitAt metadata change forces full session compaction and preserves splitAt in deltas", () => {
  const prevSession = {
    id: "default",
    name: "Main",
    puzzle: "222",
    target: "full",
    solves: makeLargeSolves(220, 1000)
  };
  const nextSession = {
    ...structuredClone(prevSession),
    splitAt: 50000,
    updatedAt: 50000,
    solves: prevSession.solves.slice(0, 215)
  };
  const delta = computeSessionDelta(prevSession, nextSession, 50000);
  assert.equal(delta.metaPatch.splitAt, 50000);
  assert.equal(
    shouldUseDeltaChunk({
      prevSession,
      nextSession,
      prevManifestEntry: { fileId: "f-1", deltas: [] },
      delta
    }),
    false,
    "Changing splitAt must compact into a fresh clean base shard instead of appending a delta chunk"
  );

  const applied = applySessionDeltas(prevSession, [delta]);
  assert.equal(applied.splitAt, 50000);
  assert.equal(applied.solves.length, 215);
});
