import test from "node:test";
import assert from "node:assert/strict";

import { AppStore } from "../src/state/appStore.js";
import { GoogleDriveSyncService } from "../src/services/googleDriveSync.js";
import {
  SYNC_META_KEY,
  SYNC_TOKEN_SESSION_KEY,
  saveSyncMeta,
  saveSessionToken
} from "../src/services/syncStorage.js";

function installMockEnv() {
  const prev = {
    localStorage: globalThis.localStorage,
    sessionStorage: globalThis.sessionStorage,
    window: globalThis.window,
    document: globalThis.document,
    navigator: globalThis.navigator
  };
  const makeStore = () => {
    const map = {};
    return {
      _data: map,
      getItem: (k) => (k in map ? map[k] : null),
      setItem: (k, v) => { map[k] = String(v); },
      removeItem: (k) => { delete map[k]; },
      key: (i) => Object.keys(map)[i] ?? null,
      get length() { return Object.keys(map).length; }
    };
  };
  const winListeners = new Map();
  const docListeners = new Map();
  globalThis.localStorage = makeStore();
  globalThis.sessionStorage = makeStore();
  globalThis.window = {
    location: { search: "" },
    addEventListener(ev, fn) {
      if (!winListeners.has(ev)) winListeners.set(ev, new Set());
      winListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      winListeners.get(ev)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of (winListeners.get(ev.type) || [])) fn(ev);
    },
    setTimeout,
    clearTimeout
  };
  globalThis.document = {
    cookie: "",
    visibilityState: "visible",
    documentElement: { style: { setProperty() {} }, dataset: {} },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      docListeners.get(ev)?.delete(fn);
    }
  };
  try { Object.defineProperty(globalThis, "navigator", { value: { onLine: true }, configurable: true }); } catch {}

  return () => {
    globalThis.localStorage = prev.localStorage;
    globalThis.sessionStorage = prev.sessionStorage;
    globalThis.window = prev.window;
    globalThis.document = prev.document;
    try { Object.defineProperty(globalThis, "navigator", { value: prev.navigator, configurable: true }); } catch {}
  };
}

test("preloadGis allows syncNow({ interactive: true }) to invoke requestAccessToken synchronously before async IDB hydration", async () => {
  const restore = installMockEnv();
  try {
    let clock = 100_000;
    saveSyncMeta({ email: "cuber@example.com", name: "Cuber", fileId: "f1", lastSyncedAt: 90_000, autoSync: true });

    const reqCalls = [];
    const mockGis = {
      accounts: {
        oauth2: {
          initTokenClient(cfg) {
            return {
              callback: cfg.callback,
              error_callback: cfg.error_callback,
              requestAccessToken(reqOpts) {
                reqCalls.push(reqOpts);
                queueMicrotask(() => {
                  this.callback({ access_token: "fresh-tok", expires_in: 3600 });
                });
              }
            };
          }
        }
      }
    };

    let releaseIdb;
    const idbGate = new Promise((r) => { releaseIdb = r; });
    const appStore = new AppStore();
    appStore.whenIdbHydrated = () => idbGate;

    const svc = new GoogleDriveSyncService({
      appStore,
      getClientId: () => "client-123",
      loadGis: async () => mockGis,
      nowFn: () => clock,
      fetchImpl: async (url) => {
        if (String(url).includes("/files?")) {
          return { ok: true, status: 200, json: async () => ({ files: [] }), text: async () => "" };
        }
        return { ok: true, status: 200, json: async () => ({ id: "f1", modifiedTime: "2026-12-09T00:00:00Z" }), text: async () => "{}" };
      }
    });

    assert.equal(await svc.preloadGis(), true);
    assert.equal(svc._isGisReady("client-123"), true);

    // Call syncNow while IDB hydration is still pending -> popup MUST open synchronously inside click gesture!
    const syncPromise = svc.syncNow({ reason: "manual", interactive: true });
    assert.equal(reqCalls.length, 1, "requestAccessToken must be invoked synchronously before awaiting whenIdbHydrated");
    assert.equal(reqCalls[0].prompt, "");
    assert.equal(reqCalls[0].login_hint, "cuber@example.com");
    assert.equal(reqCalls[0].hint, "cuber@example.com");

    releaseIdb();
    const res = await syncPromise;
    assert.equal(res.ok, true);
    assert.equal(svc.getState().status, "synced");
    svc.destroy();
  } finally {
    restore();
  }
});

test("signIn skips select_account when reconnecting an existing account and uses select_account when forced or fresh", async () => {
  const restore = installMockEnv();
  try {
    const prompts = [];
    const mockGis = {
      accounts: {
        oauth2: {
          initTokenClient(cfg) {
            return {
              callback: cfg.callback,
              error_callback: cfg.error_callback,
              requestAccessToken(reqOpts) {
                prompts.push(reqOpts.prompt);
                queueMicrotask(() => this.callback({ access_token: "tok", expires_in: 3600 }));
              }
            };
          }
        }
      }
    };
    const appStore = new AppStore();
    appStore.whenIdbHydrated = async () => {};
    const svc = new GoogleDriveSyncService({
      appStore,
      getClientId: () => "client-123",
      loadGis: async () => mockGis,
      autoAttachBrowserListeners: false,
      fetchImpl: async (url) => {
        if (String(url).includes("userinfo")) {
          return { ok: true, status: 200, json: async () => ({ email: "u@example.com", name: "User", sub: "s1" }) };
        }
        if (String(url).includes("/files?")) {
          return { ok: true, status: 200, json: async () => ({ files: [] }) };
        }
        return { ok: true, status: 200, json: async () => ({ id: "f1" }) };
      }
    });

    // Fresh sign-in -> select_account
    await svc.signIn({ interactive: true });
    assert.equal(prompts[0], "select_account");

    // Reconnect same signed-in account -> ""
    await svc.signIn({ interactive: true });
    assert.equal(prompts[1], "");

    // Explicit switch-account override -> select_account
    await svc.signIn({ interactive: true, forceAccountSelect: true });
    assert.equal(prompts[2], "select_account");
  } finally {
    restore();
  }
});

test("popup_closed and popup_timeout return needs_reauth cleanly without getting stuck syncing or red error", async () => {
  const restore = installMockEnv();
  try {
    saveSyncMeta({ email: "cuber@example.com", fileId: "f1", lastSyncedAt: 1000, autoSync: true });
    let mode = "close";
    const mockGis = {
      accounts: {
        oauth2: {
          initTokenClient(cfg) {
            return {
              callback: cfg.callback,
              error_callback: cfg.error_callback,
              requestAccessToken() {
                if (mode === "close") {
                  queueMicrotask(() => this.error_callback({ type: "popup_closed" }));
                }
                // if mode === "hang", never invoke callback -> triggers tokenTimeoutMs
              }
            };
          }
        }
      }
    };

    const appStore = new AppStore();
    appStore.whenIdbHydrated = async () => {};
    const svc = new GoogleDriveSyncService({
      appStore,
      getClientId: () => "client-123",
      loadGis: async () => mockGis,
      autoAttachBrowserListeners: false,
      tokenTimeoutMs: 25
    });

    const resClose = await svc.syncNow({ reason: "manual", interactive: true });
    assert.equal(resClose.needsReauth, true);
    assert.equal(resClose.error, undefined);
    assert.equal(svc.getState().status, "needs_reauth");
    assert.equal(svc.getState().lastError, "");
    assert.equal(svc.syncing, false);

    mode = "hang";
    const resTimeout = await svc.syncNow({ reason: "manual", interactive: true });
    assert.equal(resTimeout.needsReauth, true);
    assert.equal(svc.getState().status, "needs_reauth");
    assert.equal(svc.syncing, false);
  } finally {
    restore();
  }
});

test("cross-tab storage events adopt fresh tokens, sign out peer tabs, and setCustomClientId bumps _syncEpoch", () => {
  const restore = installMockEnv();
  try {
    const clock = 500_000;
    saveSyncMeta({ email: "cuber@example.com", fileId: "f1", lastSyncedAt: 100_000, autoSync: true });
    const appStore = new AppStore();
    const svc = new GoogleDriveSyncService({
      appStore,
      getClientId: () => "client-123",
      nowFn: () => clock,
      autoAttachBrowserListeners: true
    });

    assert.equal(svc.getState().status, "needs_reauth");
    svc.pendingChanges = true;

    // Peer tab refreshes access token in storage -> this tab clears needs_reauth and queues pendingChanges
    saveSessionToken({ accessToken: "peer-tok", expiresAt: clock + 3600_000 });
    globalThis.window.dispatchEvent({ type: "storage", key: SYNC_TOKEN_SESSION_KEY });
    assert.equal(svc.getState().status, "synced");
    assert.equal(svc.getState().hasToken, true);
    assert.ok(svc.autoSyncTimer !== 0, "Pending local changes should schedule auto-sync once token arrives");

    // setCustomClientId bumps _syncEpoch instead of resetting to 0
    const beforeEpoch = svc._syncEpoch;
    svc.setCustomClientId("client-999");
    assert.equal(svc._syncEpoch, beforeEpoch + 1);

    // Peer tab signs out -> SYNC_META_KEY cleared -> transitions cleanly to signed_out
    globalThis.localStorage.removeItem(SYNC_META_KEY);
    globalThis.window.dispatchEvent({ type: "storage", key: SYNC_META_KEY });
    assert.equal(svc.getState().status, "signed_out");
    assert.equal(svc.isSignedIn(), false);
    assert.equal(svc.pendingChanges, false);
    svc.destroy();
  } finally {
    restore();
  }
});
