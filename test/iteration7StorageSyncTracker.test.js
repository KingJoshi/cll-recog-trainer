import test from "node:test";
import assert from "node:assert/strict";

import { resetIndexedDbCache, idbGet, idbSet } from "../src/state/indexedDbStore.js";
import {
  SESSIONS_STORAGE_KEY,
  SESSIONS_INDEX_KEY,
  sessionRecordKey,
  saveSessionsToIdb,
  loadSessionsFromIdbOnly,
  resetSessionIdbCache
} from "../src/state/sessionStore.js";
import {
  SYNC_SCHEMA_VERSION,
  stripDerivedSolveAnalysis,
  mergeSyncPayloads
} from "../src/services/syncMerge.js";
import { GoogleDriveSyncService } from "../src/services/googleDriveSync.js";
import { conjugateTokensToHardwareMoves } from "../src/scrambleTracker.js";

function createCountingMockIdb(initialKv = {}) {
  const kv = new Map(Object.entries(initialKv));
  const puts = [];
  const deletes = [];
  let storeExists = kv.size > 0;

  return {
    _kv: kv,
    _puts: puts,
    _deletes: deletes,
    open() {
      const req = {
        result: null,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null
      };
      const db = {
        objectStoreNames: { contains: (n) => n === "kv" && storeExists },
        createObjectStore: (n) => {
          if (n === "kv") storeExists = true;
          return {};
        },
        close: () => {},
        transaction: () => {
          const tx = {
            oncomplete: null,
            onerror: null,
            onabort: null,
            objectStore: () => ({
              get: (k) => {
                const gReq = { result: undefined, onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  gReq.result = kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : undefined;
                  gReq.onsuccess?.();
                  tx.oncomplete?.();
                });
                return gReq;
              },
              put: (val, k) => {
                const pReq = { onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  puts.push(k);
                  kv.set(k, JSON.parse(JSON.stringify(val)));
                  pReq.onsuccess?.();
                  tx.oncomplete?.();
                });
                return pReq;
              },
              delete: (k) => {
                const dReq = { onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  deletes.push(k);
                  kv.delete(k);
                  dReq.onsuccess?.();
                  tx.oncomplete?.();
                });
                return dReq;
              }
            })
          };
          return tx;
        }
      };
      queueMicrotask(() => {
        req.result = db;
        if (!storeExists) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    }
  };
}

test("per-session IDB writes only dirty sessions, deletes removed ones, and reads legacy fallback", async () => {
  const prevIdb = globalThis.indexedDB;
  const mockIdb = createCountingMockIdb({
    [SESSIONS_STORAGE_KEY]: [{ id: "legacy-a", puzzle: "222", name: "Legacy", solves: [] }]
  });
  globalThis.indexedDB = mockIdb;
  resetIndexedDbCache();
  resetSessionIdbCache();

  try {
    // Transparent legacy read before v2 migration
    const legacyLoad = await loadSessionsFromIdbOnly();
    assert.equal(legacyLoad.ok, true);
    assert.equal(legacyLoad.sessions[0].id, "legacy-a");

    const s1 = { id: "s1", puzzle: "222", name: "S1", updatedAt: 100, solves: [{ uid: "a1", ms: 2000, at: 100 }] };
    const s2 = { id: "s2", puzzle: "333", name: "S2", updatedAt: 200, solves: [{ uid: "b1", ms: 9000, at: 200 }] };
    const s3 = { id: "s3", puzzle: "333", name: "S3", updatedAt: 300, solves: [{ uid: "c1", ms: 8500, at: 300 }] };

    assert.equal(await saveSessionsToIdb([s1, s2, s3]), true);
    assert.equal(mockIdb._kv.has(SESSIONS_STORAGE_KEY), false, "legacy single key should be deleted after v2 write");
    assert.deepEqual((await idbGet(SESSIONS_INDEX_KEY)).order, ["s1", "s2", "s3"]);

    // Modify only s2 -> s1 & s3 must NOT be rewritten
    mockIdb._puts.length = 0;
    s2.solves.push({ uid: "b2", ms: 8100, at: 400 });
    s2.updatedAt = 400;
    assert.equal(await saveSessionsToIdb([s1, s2, s3]), true);
    assert.deepEqual(mockIdb._puts.sort(), [sessionRecordKey("s2"), SESSIONS_INDEX_KEY].sort());

    // Delete s3 -> removes only s3 key
    mockIdb._puts.length = 0;
    mockIdb._deletes.length = 0;
    assert.equal(await saveSessionsToIdb([s1, s2]), true);
    assert.deepEqual(mockIdb._deletes, [sessionRecordKey("s3")]);
    assert.equal(mockIdb._kv.has(sessionRecordKey("s3")), false);

    resetSessionIdbCache();
    const loaded = await loadSessionsFromIdbOnly();
    assert.equal(loaded.ok, true);
    assert.deepEqual(loaded.sessions.map(s => s.id), ["s1", "s2"]);
    assert.equal(loaded.sessions[1].solves.length, 2);
  } finally {
    resetIndexedDbCache();
    globalThis.indexedDB = prevIdb;
  }
});

test("stripDerivedSolveAnalysis omits cached cfop/twoByTwo only when moves exist and avoids redundant remoteChanged", () => {
  const smartSolve = {
    uid: "sm1",
    ms: 10500,
    rawMs: 10500,
    at: 1000,
    scramble: "R U R'",
    moves: [{ move: "R", t: 100 }],
    cfop: { cross: 1200 },
    twoByTwo: { layer: 900 }
  };
  const manualSolve = {
    uid: "mn1",
    ms: 3000,
    rawMs: 3000,
    at: 1100,
    scramble: "U R2",
    cfop: { note: "manual" }
  };
  const local = {
    schemaVersion: SYNC_SCHEMA_VERSION,
    updatedAt: 2000,
    hasLocalSettings: true,
    settings: { currentPuzzle: "333", activeSessionId: "default" },
    sessions: [{ id: "default", puzzle: "333", name: "Main", solves: [smartSolve, manualSolve] }],
    stats: {}
  };
  const stripped = stripDerivedSolveAnalysis(local);
  assert.equal("cfop" in stripped.sessions[0].solves[0], false);
  assert.equal("twoByTwo" in stripped.sessions[0].solves[0], false);
  assert.deepEqual(stripped.sessions[0].solves[1].cfop, { note: "manual" });
  // Original local solve still intact
  assert.deepEqual(local.sessions[0].solves[0].cfop, { cross: 1200 });

  // When remote matches normalized stripped local, merge keeps local cfop cleanly with no re-upload loop
  const firstSync = mergeSyncPayloads(local, stripped, null, 2500);
  const remoteWithoutDerived = stripDerivedSolveAnalysis(firstSync.merged);
  const res = mergeSyncPayloads(firstSync.merged, remoteWithoutDerived, null, 2600);
  assert.equal(res.remoteChanged, false);
  assert.equal(res.localChanged, false);
  assert.deepEqual(res.merged.sessions[0].solves[0].cfop, { cross: 1200 });
});

test("GoogleDriveSyncService strips derived analysis and sets keepalive only for small unload PATCHes", async () => {
  const calls = [];
  const svc = new GoogleDriveSyncService({
    appStore: { state: { sessions: [] } },
    fetchImpl: async (url, opts) => {
      calls.push({ url, opts });
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: "file-1", modifiedTime: "2026-12-09T00:00:00Z" }),
        text: async () => "{}"
      };
    }
  });

  const smallPayload = {
    schemaVersion: SYNC_SCHEMA_VERSION,
    sessions: [{
      id: "default",
      solves: [{ uid: "s1", ms: 2000, moves: [{ move: "R", t: 50 }], cfop: { cross: 500 }, twoByTwo: { layer: 400 } }]
    }]
  };

  await svc._updateDriveFile("file-1", smallPayload, "tok", { unload: true });
  assert.equal(calls[0].opts.keepalive, true);
  const uploaded = JSON.parse(calls[0].opts.body);
  assert.equal("cfop" in uploaded.sessions[0].solves[0], false);
  assert.equal("twoByTwo" in uploaded.sessions[0].solves[0], false);

  const bigPayload = {
    schemaVersion: SYNC_SCHEMA_VERSION,
    sessions: [{
      id: "default",
      solves: [{ uid: "big", ms: 2000, scramble: "R ".repeat(35000) }]
    }]
  };
  await svc._updateDriveFile("file-1", bigPayload, "tok", { unload: true });
  assert.equal(calls[1].opts.keepalive, undefined);
});

test("ScrambleTracker conjugates outer turns accurately across wide and slice moves", () => {
  const res = conjugateTokensToHardwareMoves(["Rw", "U", "M'", "F"], { is2x2: false });
  // Start WCA: U=U, F=F, D=D, B=B.
  // Rw (x) -> U maps to F, F maps to D, D maps to B, B maps to U.
  // Next U hits physical F.
  // M' (x' * 3 = x) -> another x (total x2): U->D, F->B.
  // Next F hits physical B.
  assert.deepEqual(
    res.moves.map(m => ({ text: m.text, face: m.face, amount: m.amount })),
    [
      { text: "Rw", face: "r", amount: 1 },
      { text: "U", face: "F", amount: 1 },
      { text: "M'", face: "M", amount: 3 },
      { text: "F", face: "B", amount: 1 }
    ]
  );
});
