import test from "node:test";
import assert from "node:assert/strict";

import { AppStore } from "../src/state/appStore.js";
import { GoogleDriveSyncService } from "../src/services/googleDriveSync.js";
import { DRIVE_MANIFEST_FILENAME } from "../src/services/driveShardStore.js";
import { createSyncShardCache } from "../src/services/syncShardCache.js";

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

function createDeviceEnv() {
  const local = createMemoryStorage();
  const session = createMemoryStorage();
  return { local, session };
}

function withDeviceEnv(env, fn) {
  const prevLocal = globalThis.localStorage;
  const prevSession = globalThis.sessionStorage;
  globalThis.localStorage = env.local;
  globalThis.sessionStorage = env.session;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prevLocal === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = prevLocal;
      if (prevSession === undefined) delete globalThis.sessionStorage;
      else globalThis.sessionStorage = prevSession;
    });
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

function createTrackedDrive({ clockRef = () => Date.now() } = {}) {
  const files = new Map();
  let nextId = 1;
  const downloads = [];

  const fetchImpl = async (url, options = {}) => {
    const method = (options.method || "GET").toUpperCase();
    const sUrl = String(url);

    if (sUrl.startsWith("https://www.googleapis.com/oauth2/v3/userinfo")) {
      return { ok: true, status: 200, json: async () => ({ sub: "sub-cache-1", email: "cache@example.com", name: "Cache" }) };
    }
    if (sUrl.startsWith("https://oauth2.googleapis.com/revoke")) {
      return { ok: true, status: 200, text: async () => "" };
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
      const id = decodeURIComponent(dlMatch[1]);
      const file = files.get(id);
      if (!file) return { ok: false, status: 404, text: async () => "Not Found" };
      downloads.push({ id, name: file.name });
      const copy = file.content.slice();
      return { ok: true, status: 200, arrayBuffer: async () => copy.buffer, text: async () => new TextDecoder().decode(copy) };
    }
    if (sUrl.startsWith("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart") && method === "POST") {
      const { metadata, dataBytes } = parseBinaryMultipartBody(options.body, options.headers?.["Content-Type"] || "");
      const id = `drive-${nextId++}`;
      const modifiedTime = new Date(clockRef() + nextId).toISOString();
      files.set(id, { id, name: metadata.name, modifiedTime, content: dataBytes });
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
      return { ok: true, status: 200, json: async () => ({ id, modifiedTime: existing.modifiedTime }) };
    }
    const delMatch = sUrl.match(/^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)$/);
    if (delMatch && method === "DELETE") {
      files.delete(decodeURIComponent(delMatch[1]));
      return { ok: true, status: 200, text: async () => "" };
    }
    return { ok: false, status: 500, text: async () => `Unhandled ${method} ${sUrl}` };
  };

  return { files, downloads, fetchImpl, clearDownloads: () => { downloads.length = 0; } };
}

function makeSolves(count, startAt = 1_700_000_000_000) {
  return Array.from({ length: count }, (_, i) => ({
    uid: `sc-${i}`,
    puzzle: "333",
    id: "full",
    ms: 10000 + i,
    rawMs: 10000 + i,
    scramble: "R U R'",
    at: startAt + i * 1000
  }));
}

test("Shard cache skips unchanged downloads on subsequent syncs and pulls ONLY new delta chunks across devices", async () => {
  let clock = 1_700_300_000_000;
  const drive = createTrackedDrive({ clockRef: () => clock });
  const envA = createDeviceEnv();
  const envB = createDeviceEnv();

  let storeA;
  let cacheA;
  let svcA;

  await withDeviceEnv(envA, async () => {
    storeA = new AppStore();
    storeA.state.sessions[0].solves = makeSolves(10, clock);
    storeA.state.sessions.push({
      id: "sess-333-big",
      name: "3x3 Big",
      puzzle: "333",
      target: "full",
      solves: makeSolves(220, clock),
      createdAt: clock,
      updatedAt: clock
    });
    storeA.saveSessions();

    cacheA = createSyncShardCache("sub-cache-1");
    svcA = new GoogleDriveSyncService({
      appStore: storeA,
      fetchImpl: drive.fetchImpl,
      loadGis: createFakeGis("tokA"),
      getClientId: () => "client-c",
      nowFn: () => ++clock,
      autoAttachBrowserListeners: false,
      shardCache: cacheA
    });
    await svcA.signIn({ interactive: true });
  });

  let storeB;
  let cacheB;
  let svcB;

  try {
    await withDeviceEnv(envB, async () => {
      storeB = new AppStore();
      cacheB = createSyncShardCache("sub-cache-1");
      svcB = new GoogleDriveSyncService({
        appStore: storeB,
        fetchImpl: drive.fetchImpl,
        loadGis: createFakeGis("tokB"),
        getClientId: () => "client-c",
        nowFn: () => ++clock,
        autoAttachBrowserListeners: false,
        shardCache: cacheB
      });

      drive.clearDownloads();
      await svcB.signIn({ interactive: true });
      const initialDownloads = drive.downloads.map(d => d.name);
      assert.ok(initialDownloads.includes(DRIVE_MANIFEST_FILENAME));
      assert.ok(initialDownloads.some(n => n.startsWith("cubing-sync-session-")));
    });

    // Machine A adds 1 solve to big session -> downloads ONLY manifest on subsequent sync, uploads 1 delta chunk
    await withDeviceEnv(envA, async () => {
      drive.clearDownloads();
      clock += 1000;
      storeA.state.sessions[1].solves.push({ uid: "sc-delta-next", puzzle: "333", id: "full", ms: 9400, rawMs: 9400, scramble: "F U", at: ++clock });
      storeA.state.sessions[1].updatedAt = clock;
      storeA.saveSessions();
      await svcA.syncNow({ reason: "manual", interactive: false });

      const machineADownloads = drive.downloads.map(d => d.name);
      assert.deepEqual(
        machineADownloads,
        [DRIVE_MANIFEST_FILENAME],
        `Uploader should hit cache for all unchanged shards and download only manifest (got ${JSON.stringify(machineADownloads)})`
      );
    });

    // Machine B pulls -> must download ONLY manifest + the 1 new delta chunk!
    await withDeviceEnv(envB, async () => {
      drive.clearDownloads();
      await svcB.syncNow({ reason: "manual", interactive: false });
      const machineBDownloads = drive.downloads.map(d => d.name);
      assert.equal(machineBDownloads[0], DRIVE_MANIFEST_FILENAME);
      assert.equal(machineBDownloads.length, 2, `Expected ONLY manifest + 1 delta download, got: ${JSON.stringify(machineBDownloads)}`);
      assert.ok(machineBDownloads[1].startsWith("cubing-sync-delta-"));
      assert.equal(storeB.state.sessions.find(s => s.id === "sess-333-big").solves.length, 221);

      // signOut clears Machine B shard cache cleanly; reloading cache returns empty entries
      await svcB.signOut();
      const clearedState = await cacheB.load();
      assert.deepEqual(clearedState.entries, {});
    });
  } finally {
    svcB?.destroy();
    svcA?.destroy();
  }
});
