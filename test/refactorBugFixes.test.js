import test from 'node:test';
import assert from 'node:assert/strict';
import { Alg } from 'cubing/alg';

import { AppStore } from '../src/state/appStore.js';
import { resetIndexedDbCache, idbGetResult } from '../src/state/indexedDbStore.js';
import { SESSIONS_STORAGE_KEY, loadAndMigrateSessionsFromIdb } from '../src/state/sessionStore.js';
import {
  SYNC_META_KEY,
  SYNC_TOKEN_SESSION_KEY
} from '../src/services/syncStorage.js';
import { GoogleDriveSyncService } from '../src/services/googleDriveSync.js';
import { getSolveFingerprint } from '../src/services/syncMerge.js';
import {
  CFOP_ANALYSIS_VERSION,
  initCfopAnalyzer,
  computeCfopAverages
} from '../src/cfopAnalyzer.js';
import {
  TWO_BY_TWO_ANALYSIS_VERSION,
  initTwoByTwoAnalyzer,
  ensureSolveTwoByTwo,
  computeTwoByTwoAverages
} from '../src/twoByTwoAnalyzer.js';
import {
  renderFirstLayerMoveHistogramHtml,
  renderCfopStepTable
} from '../src/features/solve/cfopBreakdownRenderer.js';
import { computeCfopGoalAnalysis } from '../src/features/stats/cfopGoalCoach.js';
import { sortCaseSolveEntries } from '../src/features/modals/caseSolvesModal.js';
import { AlgDrillView } from '../src/features/practice/algDrillView.js';
import { createSessionLimitController } from '../src/features/solve/sessionLimitController.js';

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
  let putCount = 0;

  return {
    _kv: kv,
    getPutCount: () => putCount,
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
                  if (failGet) {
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
                  putCount += 1;
                  kv.set(k, JSON.parse(JSON.stringify(val)));
                  pReq.onsuccess?.();
                  tx.oncomplete?.();
                });
                return pReq;
              }
            })
          };
          return tx;
        }
      };

      queueMicrotask(() => {
        req.result = db;
        if (!storeExists) {
          req.onupgradeneeded?.();
        }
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

test('IDB pre-hydration saveSessions does not wipe IDB, and readError prevents overwrite', async () => {
  const existingSessions = [
    {
      id: 'default',
      name: '2x2 CLL Main',
      puzzle: '222',
      target: 'cll',
      solves: [{ id: 'H1', ms: 2100, rawMs: 2100, scramble: "R U R'", at: 1000 }],
      createdAt: 1000,
      lastUsedAt: 1000,
      updatedAt: 1000
    }
  ];

  // Part A: pre-hydration saveSessions must not overwrite IDB before hydrateFromIndexedDb runs
  resetIndexedDbCache();
  const mockIdbA = createMockIndexedDb({
    initialKv: { [SESSIONS_STORAGE_KEY]: existingSessions }
  });
  let restore = installGlobals({
    indexedDB: mockIdbA,
    localStorage: createMemoryStorage(),
    document: { cookie: '', documentElement: { style: { setProperty() {} }, dataset: {} } }
  });

  try {
    const store = new AppStore();
    assert.strictEqual(store._idbHydrated, false);

    // Triggering saveSessions before IDB hydration finishes should NOT write placeholder sessions into IDB
    store.saveSessions();
    await new Promise(r => setTimeout(r, 10));
    assert.strictEqual(mockIdbA.getPutCount(), 0);
    assert.strictEqual(mockIdbA._kv.get(SESSIONS_STORAGE_KEY)[0].solves.length, 1);

    const hydRes = await store.hydrateFromIndexedDb();
    assert.strictEqual(hydRes.hydrated, true);
    assert.strictEqual(store._idbHydrated, true);
    assert.strictEqual(store.state.sessions[0].solves.length, 1);
  } finally {
    resetIndexedDbCache();
    restore();
  }

  // Part B: transient IDB read failure returns readError: true and refuses to overwrite IDB
  const mockIdbErr = createMockIndexedDb({
    initialKv: { [SESSIONS_STORAGE_KEY]: existingSessions },
    failGet: true
  });
  restore = installGlobals({
    indexedDB: mockIdbErr,
    localStorage: createMemoryStorage(),
    document: { cookie: '', documentElement: { style: { setProperty() {} }, dataset: {} } }
  });

  try {
    const getRes = await idbGetResult(SESSIONS_STORAGE_KEY);
    assert.deepStrictEqual(getRes, { ok: false, value: undefined });

    const migRes = await loadAndMigrateSessionsFromIdb();
    assert.strictEqual(migRes.readError, true);

    const storeB = new AppStore();
    const hydB = await storeB.hydrateFromIndexedDb();
    assert.deepStrictEqual(hydB, { hydrated: false, migrated: false, readError: true });
    assert.strictEqual(storeB._idbHydrated, false);
    assert.strictEqual(mockIdbErr.getPutCount(), 0);
  } finally {
    resetIndexedDbCache();
    restore();
  }
});

test('startup removes legacy access tokens from both storage areas', () => {
  const restore = installGlobals({
    localStorage: createMemoryStorage({
      [SYNC_TOKEN_SESSION_KEY]: JSON.stringify({ accessToken: 'fresh-tok', expiresAt: 20_000 })
    }),
    sessionStorage: createMemoryStorage({
      [SYNC_TOKEN_SESSION_KEY]: JSON.stringify({ accessToken: 'stale-tok', expiresAt: 1_000 })
    })
  });

  try {
    const svc = new GoogleDriveSyncService({ autoAttachBrowserListeners: false });
    assert.equal(svc.getState().hasToken, false);
    assert.equal(localStorage.getItem(SYNC_TOKEN_SESSION_KEY), null);
    assert.equal(sessionStorage.getItem(SYNC_TOKEN_SESSION_KEY), null);
    svc.destroy();
  } finally {
    restore();
  }
});

test('GoogleDriveSyncService handles mid-sync signOut and preserves pendingChanges on mid-sync edit', async () => {
  let resolveFetch;
  const makeDeferredFetch = () => () => new Promise(resolve => {
    resolveFetch = resolve;
  });

  // Part A: signOut() while _findDriveSyncFile fetch is in-flight aborts cleanly
  const restoreA = installGlobals({
    localStorage: createMemoryStorage({
      [SYNC_META_KEY]: JSON.stringify({ email: 'u@example.com', sub: 'sub-1', autoSync: true }),
      [SYNC_TOKEN_SESSION_KEY]: JSON.stringify({ accessToken: 'tok-1', expiresAt: Date.now() + 3_600_000 })
    }),
    sessionStorage: createMemoryStorage()
  });

  let svcA;
  try {
    svcA = new GoogleDriveSyncService({
      appStore: { state: { sessions: [] }, getSettingsPayload: () => ({}) },
      fetchImpl: makeDeferredFetch(),
      getClientId: () => 'client-123',
      autoAttachBrowserListeners: false
    });
    svcA.token = { accessToken: "tok-1", expiresAt: Date.now() + 3600_000 };
    const syncPromise = svcA.syncNow({ reason: 'manual', interactive: false });
    await new Promise(r => setTimeout(r, 5));

    const revokeMock = () => Promise.resolve({ ok: true, status: 200, text: async () => '' });
    svcA.fetchImpl = revokeMock;
    const signOutPromise = svcA.signOut();
    resolveFetch({
      ok: true,
      status: 200,
      json: async () => ({ files: [] }),
      text: async () => ''
    });

    const [syncRes] = await Promise.all([syncPromise, signOutPromise]);
    assert.strictEqual(syncRes?.aborted, true);
    assert.strictEqual(svcA.isSignedIn(), false);
    assert.strictEqual(svcA.status, 'signed_out');
    assert.strictEqual(svcA.meta.email, '');
  } finally {
    svcA?.destroy();
    restoreA();
  }

  // Part B: edit occurring mid-sync leaves pendingChanges === true after sync resolves
  const lsB = createMemoryStorage({
    [SYNC_META_KEY]: JSON.stringify({ email: 'u@example.com', sub: 'sub-2', fileId: 'file-1', autoSync: true }),
    [SYNC_TOKEN_SESSION_KEY]: JSON.stringify({ accessToken: 'tok-2', expiresAt: Date.now() + 3_600_000 })
  });
  const restoreB = installGlobals({
    localStorage: lsB,
    sessionStorage: createMemoryStorage()
  });

  let svcB;
  try {
    let findResolve;
    const fetchMock = (url, opts = {}) => {
      if (String(url).includes('files?spaces=appDataFolder')) {
        return new Promise(resolve => { findResolve = resolve; });
      }
      if (opts.method === 'PATCH' || opts.method === 'POST') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ id: 'file-1', modifiedTime: new Date().toISOString() }),
          text: async () => ''
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({}),
        text: async () => JSON.stringify({ schemaVersion: 1, updatedAt: 0, sessions: [], settings: {} })
      });
    };

    svcB = new GoogleDriveSyncService({
      appStore: { state: { sessions: [], stats: {} }, getSettingsPayload: () => ({}) },
      fetchImpl: fetchMock,
      getClientId: () => 'client-123',
      autoAttachBrowserListeners: false
    });

    svcB.token = { accessToken: "tok-2", expiresAt: Date.now() + 3600_000 };
    const pSync = svcB.syncNow({ reason: 'manual', interactive: false });
    await new Promise(r => setTimeout(r, 5));

    // User mutates local state during active sync
    svcB.scheduleAutoSync();
    findResolve({
      ok: true,
      status: 200,
      json: async () => ({ files: [] }),
      text: async () => ''
    });

    const out = await pSync;
    assert.strictEqual(out?.ok, true);
    assert.strictEqual(svcB.pendingChanges, true);
  } finally {
    svcB?.destroy();
    restoreB();
  }
});

test('getSolveFingerprint remains stable across +2 and DNF penalty toggles on legacy solves', () => {
  const clean = { at: 1700000000000, ms: 2450, rawMs: 2450, scramble: "R U' F2", puzzle: '222', target: 'cll', id: 'U1' };
  const plus2 = { ...clean, ms: 4450, penalty: '+2' };
  const dnf = { ...clean, penalty: 'DNF' };

  const fpClean = getSolveFingerprint(clean);
  assert.strictEqual(getSolveFingerprint(plus2), fpClean);
  assert.strictEqual(getSolveFingerprint(dnf), fpClean);
});

test('CFOP and 2x2 analyzers avoid double +2, populate cubeMs, and invalidate on layerTargetFaces', async () => {
  await Promise.all([initCfopAnalyzer(), initTwoByTwoAnalyzer()]);

  const cfopPlus2 = {
    puzzle: '333',
    ms: 12000,
    rawMs: 10000,
    penalty: '+2',
    cfop: {
      version: CFOP_ANALYSIS_VERSION,
      turnMetric: 'htm',
      doubleTurnDelayMs: 250,
      steps: [{ phase: 'cross', label: 'Cross', ms: 1500, moveCount: 5, recogMs: 0, execMs: 1500 }],
      splits: { cross: 1500, cubeMs: 10000 },
      pauses: { totalCount: 0, totalMs: 0 }
    }
  };
  const cfopAvg = computeCfopAverages([cfopPlus2]);
  assert.strictEqual(cfopAvg.median.totalMs, 12000);

  // Build real smart-cube 2x2 CLL solve without pickupMs/putdownMs
  const toks = ["D'", "R", "U'", "R'", "U", "U", "R", "U", "R'", "U'", "R'", "F", "R", "F'", "U", "U"];
  const scramble = new Alg(toks.join(' ')).invert().toString();
  const solve2x2 = {
    puzzle: '222',
    scramble,
    ms: 4200,
    rawMs: 2200,
    penalty: '+2',
    moves: toks.map((move, i) => ({ move, t: (i + 1) * 130 }))
  };

  const aD = ensureSolveTwoByTwo(solve2x2, { twoByTwoMethod: 'cll', layerTargetFaces: ['white'] });
  assert.strictEqual(aD.layerTargetFacesKey, 'white');

  const twoAvg = computeTwoByTwoAverages([solve2x2], { twoByTwoMethod: 'cll', layerTargetFaces: ['white'] });
  assert.strictEqual(twoAvg.median.totalMs, 4200);
  assert.ok(typeof twoAvg.median.cubeMs === 'number' && Number.isFinite(twoAvg.median.cubeMs));

  const aU = ensureSolveTwoByTwo(solve2x2, { twoByTwoMethod: 'cll', layerTargetFaces: ['yellow'] });
  assert.strictEqual(aU.layerTargetFacesKey, 'yellow');
  assert.notStrictEqual(aD, aU);
});

test('renderFirstLayerMoveHistogramHtml formats medianMs and renderCfopStepTable shows EG AUF row', () => {
  const histHtml = renderFirstLayerMoveHistogramHtml(
    [{ moves: 5, movesLabel: '5', count: 3, pct: 100, medianMs: 1250 }],
    5,
    '1st Layer'
  );
  assert.ok(histHtml.includes('Med 1.25s'));
  assert.ok(!histHtml.includes('Med 0.00'));

  const egSolve = {
    puzzle: '222',
    ms: 1500,
    rawMs: 1500,
    moves: [{ move: 'R', t: 200 }, { move: 'U', t: 1500 }],
    twoByTwo: {
      version: TWO_BY_TWO_ANALYSIS_VERSION,
      method: 'eg1',
      twoByTwoMethod: 'eg1',
      layerTargetFacesKey: '',
      turnMetric: 'htm',
      doubleTurnDelayMs: 250,
      steps: [
        { phase: 'face', label: '1st Face', caseId: 'White', recogMs: 0, setupMoves: '', execMs: 400, ms: 400, accumMs: 400, moveCount: 3, pauseCount: 0, pauseMs: 0, execMoves: "R U R'" },
        { phase: 'eg1', label: 'EG-1', caseId: 'EG1-P2', recogMs: 300, setupMoves: '', execMs: 600, ms: 900, accumMs: 1300, moveCount: 6, pauseCount: 0, pauseMs: 0, execMoves: "R U R' U' R' F R F'" }
      ],
      aufSummary: { phase: 'auf', label: 'AUF', caseId: 'U', recogMs: 0, setupMoves: '', execMs: 200, ms: 200, accumMs: 1500, moveCount: 1, pauseCount: 0, pauseMs: 0, execMoves: 'U' },
      splits: { face: 400, eg: 900, auf: 200, cubeMs: 1500 },
      pauses: { totalCount: 0, totalMs: 0 }
    }
  };
  const stepTable = renderCfopStepTable(egSolve, { twoByTwoMethod: 'eg1' });
  assert.ok(stepTable.includes('EG-1'));
  assert.ok(stepTable.includes('AUF'));
});

test('computeCfopGoalAnalysis threads turnMetric without clobbering cached QTM analysis', async () => {
  await initCfopAnalyzer();
  const toks = ['U', 'U', "R'", 'F', 'R'];
  const solve = {
    puzzle: '333',
    scramble: new Alg(toks.join(' ')).invert().toString(),
    ms: 1200,
    rawMs: 1200,
    moves: [
      { move: 'U', t: 100 },
      { move: 'U', t: 180 },
      { move: "R'", t: 400 },
      { move: 'F', t: 800 },
      { move: 'R', t: 1200 }
    ]
  };
  const qtmSolveAnalysis = ensureSolveCfopForGoalTest(solve);
  assert.strictEqual(qtmSolveAnalysis.turnMetric, 'qtm');

  const analysis = computeCfopGoalAnalysis([solve], { goalSec: 12, turnMetric: 'qtm', doubleTurnDelayMs: 250 });
  assert.ok(analysis);
  assert.strictEqual(solve.cfop.turnMetric, 'qtm');
});

function ensureSolveCfopForGoalTest(solve) {
  // Helper mirroring sessionLogView usage so Goal Coach sees an already-QTM-analyzed solve
  solve.cfop = {
    version: CFOP_ANALYSIS_VERSION,
    turnMetric: 'qtm',
    doubleTurnDelayMs: 250,
    steps: [{ phase: 'cross', label: 'Cross', ms: 1200, moveCount: 5, recogMs: 0, execMs: 1200 }],
    splits: { cross: 1200, cubeMs: 1200 },
    pauses: { totalCount: 0, totalMs: 0 }
  };
  return solve.cfop;
}

test('sortCaseSolveEntries places missing numeric values last on ascending sort', () => {
  const sorted = sortCaseSolveEntries(
    [
      { solveNum: 1, recogMs: null },
      { solveNum: 2, recogMs: 800 },
      { solveNum: 3, recogMs: 400 }
    ],
    { col: 'recogMs', dir: 'asc' }
  );
  assert.deepStrictEqual(sorted.map(e => e.solveNum), [3, 2, 1]);
});

test('AlgDrillView _startLiveTimer preserves initial _timerUiStartedAt across repeated calls', () => {
  const timerEl = { textContent: '' };
  const view = new AlgDrillView({
    container: { querySelector: (sel) => (sel === '#algDrillTimerDisplay' ? timerEl : null) },
    appStore: { state: { currentPuzzle: '222', currentTrackId: 'cll' } }
  });
  try {
    view._startLiveTimer();
    const seededStart = Date.now() - 1500;
    view._timerUiStartedAt = seededStart;
    view._startLiveTimer();
    assert.strictEqual(view._timerUiStartedAt, seededStart);
  } finally {
    view.deactivate();
  }
});

test('SessionLimitController avoids redundant bannerEl.innerHTML rewrites within the same second', () => {
  let innerHtmlWrites = 0;
  let lastInnerHtml = '';
  const bannerEl = {
    hidden: true,
    className: '',
    addEventListener() {},
    get innerHTML() { return lastInnerHtml; },
    set innerHTML(val) {
      innerHtmlWrites += 1;
      lastInnerHtml = val;
    }
  };
  const restore = installGlobals({
    document: {
      getElementById: (id) => (id === 'solveLimitBanner' ? bannerEl : null),
      querySelectorAll: () => []
    }
  });

  let ctrl;
  try {
    ctrl = createSessionLimitController({ appStore: { state: { solveLimitMinutes: 15, solveLimitSound: false } } });
    ctrl.start(15, 1000);
    const writesAfterStart = innerHtmlWrites;
    assert.ok(writesAfterStart >= 1);

    // Within the same displayed second (899,900ms and 899,800ms -> both ceil to 15:00)
    ctrl.tick(1100);
    ctrl.tick(1200);
    assert.strictEqual(innerHtmlWrites, writesAfterStart);

    // Crossing into 14:59 (899,000ms left at now = 2000ms) re-renders cleanly
    ctrl.tick(2000);
    assert.strictEqual(innerHtmlWrites, writesAfterStart + 1);
  } finally {
    ctrl?.stop();
    restore();
  }
});

test('AppStore respects ohHand: left in localStorage over stale right cookie', () => {
  const restore = installGlobals({
    localStorage: createMemoryStorage({
      cllTrainerSettings: JSON.stringify({ ohHand: 'left' })
    }),
    document: {
      cookie: `cll_ui_prefs=${encodeURIComponent(JSON.stringify({ ohHand: 'right' }))}`,
      documentElement: { style: { setProperty() {} }, dataset: {} }
    }
  });

  try {
    const store = new AppStore();
    assert.strictEqual(store.state.ohHand, 'left');
  } finally {
    restore();
  }
});
