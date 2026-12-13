import test from 'node:test';
import assert from 'node:assert/strict';

import { AppStore } from '../src/state/appStore.js';
import { resetIndexedDbCache } from '../src/state/indexedDbStore.js';
import { SESSIONS_STORAGE_KEY } from '../src/state/sessionStore.js';
import {
  SYNC_META_KEY,
  SYNC_TOKEN_SESSION_KEY,
  SYNC_TOMBSTONES_KEY,
  pruneTombstones,
  saveSyncTombstones,
  loadSyncTombstones,
  recordTombstones,
  importAndMergeBackup
} from '../src/services/syncStorage.js';
import {
  TOMBSTONE_MAX_AGE_MS,
  canonicalEqual,
  canonicalStringify,
  mergeSyncPayloads
} from '../src/services/syncMerge.js';
import { GoogleDriveSyncService } from '../src/services/googleDriveSync.js';

function createMemoryStorage(initial = {}) {
  const store = { ...initial };
  return {
    _data: store,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
    key: (i) => Object.keys(store)[i] ?? null,
    get length() { return Object.keys(store).length; }
  };
}

function createMockIndexedDb({ initialKv = {}, failGet = false } = {}) {
  const kv = new Map(Object.entries(initialKv));
  let storeExists = kv.size > 0;
  let shouldFailGet = failGet;

  return {
    _kv: kv,
    setFailGet: (v) => { shouldFailGet = Boolean(v); },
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
        objectStoreNames: { contains: (name) => name === 'kv' && storeExists },
        createObjectStore: (name) => {
          if (name === 'kv') storeExists = true;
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
                  if (shouldFailGet) {
                    gReq.onerror?.();
                    tx.onerror?.();
                    return;
                  }
                  gReq.result = kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : undefined;
                  gReq.onsuccess?.();
                  tx.oncomplete?.();
                });
                return gReq;
              },
              put: (val, k) => {
                const pReq = { onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  kv.set(k, JSON.parse(JSON.stringify(val)));
                  pReq.onsuccess?.();
                  tx.oncomplete?.();
                });
                return pReq;
              },
              delete: (k) => {
                const dReq = { onsuccess: null, onerror: null };
                queueMicrotask(() => {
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

function installGlobals(overrides) {
  const prev = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, k in globalThis ? globalThis[k] : undefined);
    if (v === undefined) delete globalThis[k];
    else globalThis[k] = v;
  }
  return () => {
    for (const [k, oldVal] of prev.entries()) {
      if (oldVal === undefined) delete globalThis[k];
      else globalThis[k] = oldVal;
    }
  };
}

test('IDB readError emits storageError, saves localStorage fallback, and merges on IDB recovery', async () => {
  const existingIdbSessions = [
    {
      id: 'default',
      name: 'Existing IDB',
      puzzle: '222',
      target: 'cll',
      solves: [{ uid: 'old-1', id: 'H1', ms: 2100, rawMs: 2100, scramble: "R U R'", at: 1000 }],
      createdAt: 1000,
      lastUsedAt: 1000,
      updatedAt: 1000
    }
  ];

  resetIndexedDbCache();
  const mockIdb = createMockIndexedDb({
    initialKv: { [SESSIONS_STORAGE_KEY]: existingIdbSessions },
    failGet: true
  });
  const ls = createMemoryStorage();
  const restore = installGlobals({
    indexedDB: mockIdb,
    localStorage: ls,
    document: { cookie: '', documentElement: { style: { setProperty() {} }, dataset: {} } }
  });

  try {
    const store = new AppStore();
    const events = [];
    store.subscribe((evt, detail) => events.push({ evt, detail }));

    const res1 = await store.hydrateFromIndexedDb();
    assert.strictEqual(res1.readError, true);
    assert.strictEqual(store._idbReadError, true);
    assert.strictEqual(store._idbHydrated, false);
    assert.ok(events.some(e => e.evt === 'storageError' && e.detail?.reason === 'idb_read_error'));

    // Save while IDB is failing -> falls back to localStorage so the new solve isn't lost
    store.setSolves([{ uid: 'new-1', id: 'U1', ms: 1850, rawMs: 1850, scramble: "F R U R' U' F'", at: 2000 }]);
    await new Promise(r => setTimeout(r, 15));

    const fallbackLs = JSON.parse(ls.getItem(SESSIONS_STORAGE_KEY));
    assert.ok(Array.isArray(fallbackLs) && fallbackLs[0].solves.some(s => s.uid === 'new-1'));

    // Recover IDB and trigger another retry -> merges existing IDB solve + fallback solve cleanly
    mockIdb.setFailGet(false);
    const res2 = await store.hydrateFromIndexedDb();
    assert.strictEqual(res2.hydrated, true);
    assert.strictEqual(store._idbReadError, false);
    assert.strictEqual(store._idbHydrated, true);

    await new Promise(r => setTimeout(r, 15));
    const finalSolves = store.state.sessions[0].solves;
    assert.strictEqual(finalSolves.length, 2);
    assert.ok(finalSolves.some(s => s.uid === 'old-1'));
    assert.ok(finalSolves.some(s => s.uid === 'new-1'));
  } finally {
    resetIndexedDbCache();
    restore();
  }
});

test('Multi-tab BroadcastChannel sync reloads Tab B from IDB on Tab A save and ignores own tabId', async () => {
  const buses = new Map();
  class MockBroadcastChannel {
    constructor(name) {
      this.name = name;
      this.onmessage = null;
      if (!buses.has(name)) buses.set(name, new Set());
      buses.get(name).add(this);
    }
    postMessage(data) {
      const members = buses.get(this.name) || new Set();
      for (const peer of members) {
        if (peer !== this && typeof peer.onmessage === 'function') {
          peer.onmessage({ data: structuredClone(data) });
        }
      }
    }
    close() {
      buses.get(this.name)?.delete(this);
    }
  }

  resetIndexedDbCache();
  const initialSessions = [
    {
      id: 'default',
      name: 'Main 2x2',
      puzzle: '222',
      target: 'cll',
      solves: [{ uid: 's-1', id: 'H1', ms: 2000, rawMs: 2000, at: 1000 }],
      createdAt: 1000,
      lastUsedAt: 1000,
      updatedAt: 1000
    }
  ];
  const mockIdb = createMockIndexedDb({ initialKv: { [SESSIONS_STORAGE_KEY]: initialSessions } });
  const restore = installGlobals({
    indexedDB: mockIdb,
    localStorage: createMemoryStorage(),
    BroadcastChannel: MockBroadcastChannel,
    document: { cookie: '', documentElement: { style: { setProperty() {} }, dataset: {} } }
  });

  const tabA = new AppStore();
  const tabB = new AppStore();
  try {
    await Promise.all([tabA.hydrateFromIndexedDb(), tabB.hydrateFromIndexedDb()]);
    tabA.initCrossTabSync();
    tabB.initCrossTabSync();

    let tabBHydrateCount = 0;
    tabB.subscribe((evt, detail) => {
      if (evt === 'hydrate' && detail?.source === 'cross-tab') tabBHydrateCount += 1;
    });

    // Self-message with Tab B's own tabId must be ignored
    await tabB._crossTabChannel.onmessage({
      data: { type: 'sessions_updated', tabId: tabB._tabId, activeSessionId: 'default' }
    });
    await new Promise(r => setTimeout(r, 10));
    assert.strictEqual(tabBHydrateCount, 0);

    // Tab A saves a new solve -> IDB write + BroadcastChannel -> Tab B reloads it automatically
    tabA.setSolves([
      ...tabA.getSolves(),
      { uid: 's-2', id: 'U1', ms: 1750, rawMs: 1750, at: 2000 }
    ]);
    await new Promise(r => setTimeout(r, 30));

    assert.strictEqual(tabBHydrateCount, 1);
    assert.strictEqual(tabB.getSolves().length, 2);
    assert.ok(tabB.getSolves().some(s => s.uid === 's-2'));
  } finally {
    tabA.destroyCrossTabSync();
    tabB.destroyCrossTabSync();
    resetIndexedDbCache();
    restore();
  }
});

test('pruneTombstones drops >90d entries and caps oversized solve tombstones', () => {
  const now = 1_700_000_000_000;
  const expiredTs = now - TOMBSTONE_MAX_AGE_MS - 10_000;

  const solves = { 'expired-solve': expiredTs };
  for (let i = 0; i < 30; i++) {
    solves[`fresh-${i}`] = now - i * 1000;
  }

  const pruned = pruneTombstones({ solves, sessions: { 'old-sess': expiredTs, 'new-sess': now } }, now, 10);
  assert.strictEqual(pruned.solves['expired-solve'], undefined);
  assert.strictEqual(Object.keys(pruned.solves).length, 10);
  // Retains newest 10 timestamps (`fresh-0` through `fresh-9`)
  assert.strictEqual(pruned.solves['fresh-0'], now);
  assert.strictEqual(pruned.solves['fresh-9'], now - 9000);
  assert.strictEqual(pruned.solves['fresh-10'], undefined);
  assert.strictEqual(pruned.sessions['old-sess'], undefined);
  assert.strictEqual(pruned.sessions['new-sess'], now);

  const restore = installGlobals({ localStorage: createMemoryStorage() });
  try {
    const recentNow = Date.now();
    const bigTomb = { solves: {} };
    for (let i = 0; i < 2600; i++) bigTomb.solves[`fp-${i}`] = recentNow + i;
    saveSyncTombstones(bigTomb);
    const loaded = loadSyncTombstones();
    assert.strictEqual(Object.keys(loaded.solves).length, 2500);
  } finally {
    restore();
  }
});

test('importAndMergeBackup restores locally deleted session/solve and clears conflicting tombstones', () => {
  const ls = createMemoryStorage();
  const restore = installGlobals({
    localStorage: ls,
    document: { cookie: '', documentElement: { style: { setProperty() {} }, dataset: {} } }
  });

  try {
    const store = new AppStore();
    store.state.sessions = [
      {
        id: 'default',
        name: '2x2 CLL',
        puzzle: '222',
        target: 'cll',
        solves: [],
        createdAt: 1000,
        lastUsedAt: 1000,
        updatedAt: 1000
      }
    ];

    // User deleted a session and a solve at t=5000
    recordTombstones('sessions', ['deleted-sess'], 5000);
    recordTombstones('solves', ['sv-deleted'], 5000);

    const backupPayload = {
      schemaVersion: 1,
      updatedAt: 3000,
      sessions: [
        {
          id: 'default',
          name: '2x2 CLL',
          puzzle: '222',
          target: 'cll',
          solves: [{ uid: 'sv-deleted', id: 'H1', ms: 1950, rawMs: 1950, scramble: "R U R'", at: 2000 }],
          createdAt: 1000,
          lastUsedAt: 2000,
          updatedAt: 2000
        },
        {
          id: 'deleted-sess',
          name: 'Recovered Session',
          puzzle: '333',
          target: 'full',
          solves: [{ uid: 'sv-rec-333', ms: 9500, rawMs: 9500, scramble: "F U R", at: 2500 }],
          createdAt: 1500,
          lastUsedAt: 2500,
          updatedAt: 2500
        }
      ],
      settings: {},
      stats: {}
    };

    const res = importAndMergeBackup(store, backupPayload, { now: 6000 });
    assert.strictEqual(res.localChanged, true);
    assert.ok(store.state.sessions.some(s => s.id === 'deleted-sess'));
    assert.ok(store.state.sessions.find(s => s.id === 'default').solves.some(sv => sv.uid === 'sv-deleted'));

    // Tombstones for restored items must have been cleared so future sync doesn't re-delete them
    const nextTomb = loadSyncTombstones();
    assert.strictEqual(nextTomb.sessions['deleted-sess'], undefined);
    assert.strictEqual(nextTomb.solves['sv-deleted'], undefined);
  } finally {
    restore();
  }
});

test('canonicalEqual matches canonicalStringify semantics across nested structures and undefined keys', () => {
  const a = {
    b: 2,
    a: 1,
    undef: undefined,
    nested: [{ z: true, y: null, skipped: undefined }, -0],
    arr: [1, 2, { k: 'v' }]
  };
  const b = {
    a: 1,
    b: 2,
    nested: [{ y: null, z: true }, 0],
    arr: [1, 2, { k: 'v' }]
  };
  assert.strictEqual(canonicalStringify(a), canonicalStringify(b));
  assert.strictEqual(canonicalEqual(a, b), true);

  const c = structuredClone(b);
  c.nested[0].z = false;
  assert.strictEqual(canonicalEqual(a, c), false);

  const d = structuredClone(b);
  d.extra = null;
  assert.strictEqual(canonicalEqual(a, d), false);
});

test('GoogleDriveSyncService re-downloads and re-merges when remote modifiedTime changes before PATCH', async () => {
  const restore = installGlobals({
    localStorage: createMemoryStorage({
      [SYNC_META_KEY]: JSON.stringify({ email: 'u@example.com', sub: 'sub-opt', fileId: 'file-opt', autoSync: true }),
      [SYNC_TOKEN_SESSION_KEY]: JSON.stringify({ accessToken: 'tok-opt', expiresAt: Date.now() + 3_600_000 })
    }),
    sessionStorage: createMemoryStorage()
  });

  const lsSess = [
    {
      id: 'default',
      name: '2x2 CLL',
      puzzle: '222',
      target: 'cll',
      solves: [{ uid: 'local-1', id: 'H1', ms: 2000, rawMs: 2000, scramble: 'R U', at: 1000 }],
      updatedAt: 1000
    }
  ];

  const appStore = {
    state: {
      sessions: lsSess,
      stats: {},
      caseTags: {},
      customCllLabels: {},
      pblSettings: {}
    },
    getSettingsPayload: () => ({}),
    hydrateFromSync: (merged) => {
      appStore.state.sessions = merged.sessions;
    }
  };

  let remoteVersion = 1;
  let uploadedBody = null;

  const fetchMock = async (url, opts = {}) => {
    const sUrl = String(url);
    if (sUrl.includes('files?spaces=appDataFolder')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          files: [{ id: 'file-opt', name: 'speedcube-trainer-sync.json', modifiedTime: `t${remoteVersion}` }]
        })
      };
    }
    if (sUrl.includes('?alt=media')) {
      if (remoteVersion === 1) {
        // Simulate another device uploading a solve right before our pre-PATCH check!
        remoteVersion = 2;
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            schemaVersion: 1,
            updatedAt: 1000,
            settings: {},
            sessions: [{
              id: 'default',
              name: '2x2 CLL',
              puzzle: '222',
              target: 'cll',
              solves: [],
              updatedAt: 1000
            }]
          })
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          schemaVersion: 1,
          updatedAt: 2000,
          settings: {},
          sessions: [{
            id: 'default',
            name: '2x2 CLL',
            puzzle: '222',
            target: 'cll',
            solves: [{ uid: 'remote-concurrent-1', id: 'U1', ms: 1800, rawMs: 1800, scramble: 'F R', at: 1500 }],
            updatedAt: 2000
          }]
        })
      };
    }
    if (opts.method === 'PATCH') {
      uploadedBody = JSON.parse(opts.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'file-opt', modifiedTime: 't3' })
      };
    }
    return { ok: true, status: 200, json: async () => ({}), text: async () => '' };
  };

  const svc = new GoogleDriveSyncService({
    appStore,
    fetchImpl: fetchMock,
    getClientId: () => 'client-opt',
    autoAttachBrowserListeners: false,
    useShardedSync: false
  });

  try {
    svc.token = { accessToken: "tok-opt", expiresAt: Date.now() + 3600_000 };
    const res = await svc.syncNow({ reason: 'manual', interactive: false });
    assert.strictEqual(res.ok, true);
    assert.ok(uploadedBody, 'Expected PATCH upload');
    const uploadedSolves = uploadedBody.sessions[0].solves;
    assert.ok(uploadedSolves.some(s => s.uid === 'local-1'), 'Expected local solve preserved');
    assert.ok(uploadedSolves.some(s => s.uid === 'remote-concurrent-1'), 'Expected concurrent remote solve merged before PATCH');
    assert.ok(appStore.state.sessions[0].solves.some(s => s.uid === 'remote-concurrent-1'), 'Expected concurrent solve hydrated locally');
  } finally {
    svc.destroy();
    restore();
  }
});
