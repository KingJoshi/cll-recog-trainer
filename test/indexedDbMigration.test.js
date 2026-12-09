import test from 'node:test';
import assert from 'node:assert/strict';
import { AppStore } from '../src/state/appStore.js';
import { resetIndexedDbCache, idbGet, idbSet } from '../src/state/indexedDbStore.js';
import {
  SESSIONS_STORAGE_KEY,
  SESSIONS_INDEX_KEY,
  sessionRecordKey,
  ACTIVE_SESSION_STORAGE_KEY,
  LEGACY_SOLVES_KEY,
  LEGACY_LAYER_SOLVES_KEY,
  LEGACY_SESSION_STORAGE_KEYS,
  loadAndMigrateSessionsFromIdb,
  mergeSessionLists,
  pickMostRecentSession,
  resolveSessionForTarget
} from '../src/state/sessionStore.js';
import { mergeSyncPayloads } from '../src/services/syncMerge.js';

function createMockLocalStorage(initial = {}) {
  const store = { ...initial };
  return {
    _data: store,
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
    key: i => Object.keys(store)[i] ?? null,
    get length() { return Object.keys(store).length; }
  };
}

function createMockIndexedDb({ failPut = false } = {}) {
  const kv = new Map();
  let storeExists = false;

  const fireAsync = (fn) => {
    if (typeof fn === 'function') queueMicrotask(fn);
  };

  return {
    _kv: kv,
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
        objectStoreNames: {
          contains: (name) => name === 'kv' && storeExists
        },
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
                  gReq.result = kv.has(k) ? JSON.parse(JSON.stringify(kv.get(k))) : undefined;
                  gReq.onsuccess?.();
                  tx.oncomplete?.();
                });
                return gReq;
              },
              put: (val, k) => {
                const pReq = { onsuccess: null, onerror: null };
                queueMicrotask(() => {
                  if (failPut) {
                    pReq.onerror?.();
                    tx.onerror?.();
                    return;
                  }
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
      req.result = db;
      fireAsync(() => {
        if (!storeExists) req.onupgradeneeded?.();
        req.onsuccess?.();
      });
      return req;
    }
  };
}

test('loadAndMigrateSessionsFromIdb moves localStorage sessions into IndexedDB and cleans legacy keys', async () => {
  const prevLs = globalThis.localStorage;
  const prevIdb = globalThis.indexedDB;
  const sampleSessions = [
    {
      id: 'sess-1',
      puzzle: '333',
      name: '3x3 Main',
      target: 'full',
      solves: [{ uid: 's1', ms: 12340, at: 1000, scramble: "R U R'" }]
    }
  ];
  const mockLs = createMockLocalStorage({
    [SESSIONS_STORAGE_KEY]: JSON.stringify(sampleSessions),
    [LEGACY_SOLVES_KEY]: JSON.stringify([{ ms: 12340, at: 1000 }]),
    [LEGACY_LAYER_SOLVES_KEY]: JSON.stringify([])
  });
  const mockIdb = createMockIndexedDb();

  globalThis.localStorage = mockLs;
  globalThis.indexedDB = mockIdb;
  resetIndexedDbCache();

  try {
    const res = await loadAndMigrateSessionsFromIdb();
    assert.strictEqual(res.migrated, true);
    assert.strictEqual(res.backend, 'indexeddb');
    assert.strictEqual(res.sessions.length, 1);
    assert.strictEqual(res.sessions[0].solves[0].ms, 12340);

    const storedIndex = await idbGet(SESSIONS_INDEX_KEY);
    assert.strictEqual(storedIndex.version, 2);
    assert.deepStrictEqual(storedIndex.order, ['sess-1']);
    const storedSess = await idbGet(sessionRecordKey('sess-1'));
    assert.strictEqual(storedSess.solves[0].uid, 's1');

    for (const k of LEGACY_SESSION_STORAGE_KEYS) {
      assert.strictEqual(mockLs.getItem(k), null, `Legacy key ${k} should be removed after IDB write succeeds`);
    }
  } finally {
    resetIndexedDbCache();
    globalThis.localStorage = prevLs;
    globalThis.indexedDB = prevIdb;
  }
});

test('loadAndMigrateSessionsFromIdb keeps localStorage intact if IndexedDB write fails', async () => {
  const prevLs = globalThis.localStorage;
  const prevIdb = globalThis.indexedDB;
  const sampleSessions = [
    {
      id: 'sess-safe',
      puzzle: '222',
      name: '2x2 Main',
      target: 'full',
      solves: [{ uid: 's2', ms: 4320, at: 2000, scramble: 'R U2' }]
    }
  ];
  const mockLs = createMockLocalStorage({
    [SESSIONS_STORAGE_KEY]: JSON.stringify(sampleSessions)
  });
  const failingIdb = createMockIndexedDb({ failPut: true });

  globalThis.localStorage = mockLs;
  globalThis.indexedDB = failingIdb;
  resetIndexedDbCache();

  try {
    const res = await loadAndMigrateSessionsFromIdb();
    assert.strictEqual(res.migrated, false);
    assert.ok(mockLs.getItem(SESSIONS_STORAGE_KEY) !== null, 'localStorage must not be deleted when IDB write fails');
  } finally {
    resetIndexedDbCache();
    globalThis.localStorage = prevLs;
    globalThis.indexedDB = prevIdb;
  }
});

test('mergeSessionLists merges sessions and deduplicates solves without loss', () => {
  const primary = [
    {
      id: 's-main',
      name: 'Main',
      puzzle: '333',
      updatedAt: 100,
      solves: [{ uid: 'a', ms: 10000, at: 1000 }, { uid: 'b', ms: 11000, at: 2000 }]
    }
  ];
  const secondary = [
    {
      id: 's-main',
      name: 'Main Renamed',
      puzzle: '333',
      updatedAt: 200,
      solves: [{ uid: 'b', ms: 11000, at: 2000 }, { uid: 'c', ms: 9500, at: 3000 }]
    },
    {
      id: 's-222',
      name: '2x2 Extra',
      puzzle: '222',
      updatedAt: 150,
      solves: [{ uid: 'd', ms: 3200, at: 1500 }]
    }
  ];

  const merged = mergeSessionLists(primary, secondary);
  assert.strictEqual(merged.length, 2);
  const main = merged.find(s => s.id === 's-main');
  assert.strictEqual(main.name, 'Main Renamed');
  assert.deepStrictEqual(main.solves.map(s => s.uid), ['a', 'b', 'c']);
  const extra = merged.find(s => s.id === 's-222');
  assert.strictEqual(extra.solves.length, 1);
});

test('AppStore hydrates sessions from IndexedDB and writes subsequent solves to IndexedDB only', async () => {
  const prevLs = globalThis.localStorage;
  const prevIdb = globalThis.indexedDB;
  const mockLs = createMockLocalStorage({});
  const mockIdb = createMockIndexedDb();

  globalThis.localStorage = mockLs;
  globalThis.indexedDB = mockIdb;
  resetIndexedDbCache();

  try {
    await idbSet(SESSIONS_STORAGE_KEY, [
      {
        id: 'default',
        puzzle: '333',
        name: '3x3 IDB Session',
        target: 'full',
        solves: [{ uid: 'idb-1', ms: 14500, at: 5000, scramble: "R U F'" }]
      }
    ]);

    const store = new AppStore();
    assert.strictEqual(mockLs.getItem(SESSIONS_STORAGE_KEY), null, 'constructor should not write dummy sessions to localStorage when IDB is active');

    const hydRes = await store.hydrateFromIndexedDb();
    assert.strictEqual(hydRes.hydrated, true);
    assert.strictEqual(store.state.sessions[0].name, '3x3 IDB Session');
    assert.strictEqual(store.state.sessions[0].solves.length, 1);

    store.setSolves([
      ...store.getSolves(),
      { uid: 'idb-2', ms: 13200, at: 6000, scramble: "U R2 F" }
    ]);

    // Allow microtask IDB write queue to flush
    await new Promise(r => setTimeout(r, 20));
    assert.strictEqual(mockLs.getItem(SESSIONS_STORAGE_KEY), null);
    assert.strictEqual(mockLs.getItem(LEGACY_SOLVES_KEY), null);
    const savedIdx = await idbGet(SESSIONS_INDEX_KEY);
    assert.strictEqual(savedIdx.version, 2);
    assert.deepStrictEqual(savedIdx.order, ['default']);
    const savedSess = await idbGet(sessionRecordKey('default'));
    assert.strictEqual(savedSess.solves.length, 2);
    assert.strictEqual(savedSess.solves[1].uid, 'idb-2');
  } finally {
    resetIndexedDbCache();
    globalThis.localStorage = prevLs;
    globalThis.indexedDB = prevIdb;
  }
});

test('force refresh with IndexedDB sessions preserves saved activeSessionId and recent solveTarget instead of clobbering to default', async () => {
  const prevLs = globalThis.localStorage;
  const prevIdb = globalThis.indexedDB;
  const prevDoc = globalThis.document;
  const mockLs = createMockLocalStorage({
    cllTrainerSettings: JSON.stringify({
      currentPuzzle: '222',
      mode: 'practice',
      trainSubMode: 'timed-drill',
      activeSessionId: 'sess-recent-cll',
      solveTarget: 'cll'
    }),
    [ACTIVE_SESSION_STORAGE_KEY]: 'sess-recent-cll'
  });
  const mockIdb = createMockIndexedDb();

  globalThis.localStorage = mockLs;
  globalThis.indexedDB = mockIdb;
  globalThis.document = {
    cookie: '',
    documentElement: { style: { setProperty() {} }, dataset: {} }
  };
  resetIndexedDbCache();

  try {
    await idbSet(SESSIONS_STORAGE_KEY, [
      {
        id: 'default',
        puzzle: '333',
        name: '3x3 Main',
        target: 'full',
        lastUsedAt: 1000,
        solves: [{ uid: 'old-3x3', ms: 15000, at: 1000 }]
      },
      {
        id: 'sess-old-2x2',
        puzzle: '222',
        name: 'Old 2x2',
        target: 'full',
        lastUsedAt: 2000,
        solves: [{ uid: 'old-2x2', ms: 4000, at: 2000 }]
      },
      {
        id: 'sess-recent-cll',
        puzzle: '222',
        name: '2x2 CLL Drill',
        target: 'cll',
        lastUsedAt: 9000,
        solves: [{ uid: 'recent-cll', ms: 2100, at: 9000 }]
      }
    ]);

    const store = new AppStore();
    assert.strictEqual(store.state.activeSessionId, 'sess-recent-cll');
    assert.strictEqual(store.state.solveTarget, 'cll');

    const hydRes = await store.hydrateFromIndexedDb();
    assert.strictEqual(hydRes.hydrated, true);
    assert.strictEqual(store.state.activeSessionId, 'sess-recent-cll');
    assert.strictEqual(store.state.solveTarget, 'cll');
    assert.strictEqual(store.getActiveSession().id, 'sess-recent-cll');
  } finally {
    resetIndexedDbCache();
    globalThis.localStorage = prevLs;
    globalThis.indexedDB = prevIdb;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('hydrateFromIndexedDb recovers from mismatched or deleted activeSessionId by picking most recent session for currentPuzzle', async () => {
  const prevLs = globalThis.localStorage;
  const prevIdb = globalThis.indexedDB;
  const prevDoc = globalThis.document;
  const mockLs = createMockLocalStorage({
    cllTrainerSettings: JSON.stringify({
      currentPuzzle: '222',
      mode: 'solve',
      activeSessionId: 'default',
      solveTarget: 'full'
    }),
    [ACTIVE_SESSION_STORAGE_KEY]: 'default'
  });
  const mockIdb = createMockIndexedDb();

  globalThis.localStorage = mockLs;
  globalThis.indexedDB = mockIdb;
  globalThis.document = {
    cookie: '',
    documentElement: { style: { setProperty() {} }, dataset: {} }
  };
  resetIndexedDbCache();

  try {
    await idbSet(SESSIONS_STORAGE_KEY, [
      {
        id: 'default',
        puzzle: '333',
        name: '3x3 Main',
        target: 'full',
        lastUsedAt: 1000,
        solves: [{ uid: '3-1', ms: 14000, at: 1000 }]
      },
      {
        id: 'sess-222-old',
        puzzle: '222',
        name: '2x2 Older',
        target: 'full',
        lastUsedAt: 3000,
        solves: [{ uid: '2-1', ms: 3800, at: 3000 }]
      },
      {
        id: 'sess-222-newest',
        puzzle: '222',
        name: '2x2 Newer',
        target: 'full',
        lastUsedAt: 8500,
        solves: [{ uid: '2-2', ms: 2900, at: 8500 }]
      }
    ]);

    const store = new AppStore();
    await store.hydrateFromIndexedDb();
    assert.strictEqual(store.state.activeSessionId, 'sess-222-newest');
    assert.strictEqual(mockLs.getItem(ACTIVE_SESSION_STORAGE_KEY), 'sess-222-newest');
    const healedSettings = JSON.parse(mockLs.getItem('cllTrainerSettings'));
    assert.strictEqual(healedSettings.activeSessionId, 'sess-222-newest');
  } finally {
    resetIndexedDbCache();
    globalThis.localStorage = prevLs;
    globalThis.indexedDB = prevIdb;
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});

test('pickMostRecentSession, resolveSessionForTarget, and mergeSyncPayloads rank by lastUsedAt', () => {
  const sessions = [
    { id: 's-old', puzzle: '222', target: 'full', lastUsedAt: 1000, solves: [{ at: 1000 }, { at: 1500 }, { at: 2000 }] },
    { id: 's-recent-empty', puzzle: '222', target: 'full', lastUsedAt: 9500, solves: [] }
  ];
  assert.strictEqual(pickMostRecentSession(sessions, { puzzle: '222' }).id, 's-recent-empty');

  const resolved = resolveSessionForTarget(sessions, 'other-id', '222', 'full');
  assert.strictEqual(resolved.session.id, 's-recent-empty');

  const { merged } = mergeSyncPayloads(
    {
      updatedAt: 2000,
      settings: { currentPuzzle: '222', activeSessionId: 'deleted-sess', solveTarget: 'full' },
      sessions: [
        { id: 's1', puzzle: '222', target: 'full', lastUsedAt: 1000, solves: [{ uid: 'x1', at: 1000 }] },
        { id: 's2', puzzle: '222', target: 'full', lastUsedAt: 7000, solves: [{ uid: 'x2', at: 7000 }] }
      ],
      timestamps: { settings: { activeSessionId: 2000 } }
    },
    {
      updatedAt: 1500,
      settings: { currentPuzzle: '222', activeSessionId: 'deleted-sess', solveTarget: 'full' },
      sessions: [],
      timestamps: { settings: { activeSessionId: 1500 } }
    }
  );
  assert.strictEqual(merged.settings.activeSessionId, 's2');
});
