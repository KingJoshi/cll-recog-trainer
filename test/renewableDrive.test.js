import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate as tick } from "node:timers/promises";
import { session } from "../worker/google.mjs";
import { AppStore } from "../src/state/appStore.js";
import { GoogleDriveSyncService, VISIBLE_SYNC_INTERVAL_MS } from "../src/services/googleDriveSync.js";
import { GOOGLE_SCOPES } from "../src/services/googleClient.js";
import { HttpStatusError } from "../src/services/driveProtocol.js";
import { exportLocalSyncPayload, loadSyncMeta, SYNC_META_KEY } from "../src/services/syncStorage.js";

const origin = "https://cubing.kiranjoshi.dev";
const env = { APP_ORIGINS: origin, CUBING_SESSION_KEY: "23".repeat(32), GOOGLE_CLIENT_SECRET: "test-only" };

function storage() {
  const data = {};
  return {
    data, get length() { return Object.keys(data).length; },
    key: i => Object.keys(data)[i], setItem: (key, value) => { data[key] = String(value); },
    removeItem: key => { delete data[key]; }, getItem: key => data[key] ?? null
  };
}

// Exercise the actual popup client, Worker crypto, cookie round trip and
// scheduler. Only Google's endpoints and the final Drive transfer are fakes.
function setup(t) {
  const document = Object.assign(new EventTarget(), { visibilityState: "visible", documentElement: { style: { setProperty() {} }, dataset: {} } });
  const globals = { localStorage: storage(), sessionStorage: storage(), window: Object.assign(new EventTarget(), { location: new URL(origin) }), document };
  const services = [];
  const prev = Object.getOwnPropertyDescriptors(globalThis);
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  t.after(() => {
    for (const service of services) service.destroy();
    for (const key of Object.keys(globals)) {
      if (prev[key]) Object.defineProperty(globalThis, key, prev[key]);
      else delete globalThis[key];
    }
  });

  const state = {
    now: 100_000, sub: "1234", cookie: "", popups: 0, loads: 0,
    ops: [], tokens: [], idle: true, response: 200
  };
  const send = async (url, options) => {
    if (url.endsWith("/userinfo")) return Response.json({ sub: state.sub, email: "test@example.com", email_verified: true });
    if (state.response !== 200) return Response.json({ error: state.response === 400 ? "invalid_grant" : "unavailable" }, { status: state.response });
    const exchange = options.body.get("grant_type") === "authorization_code";
    return Response.json({
      access_token: exchange ? "initial-bearer" : "renewed-bearer", expires_in: 3600, scope: GOOGLE_SCOPES,
      ...(exchange ? { refresh_token: "secret-refresh" } : {})
    });
  };
  const fetchImpl = async (path, init) => {
    const { op } = JSON.parse(init.body);
    state.ops.push(op);
    if (state.offline) throw new TypeError("offline");
    if (op === "renew" && state.gatewayStatus) return new Response("Temporary error", { status: state.gatewayStatus });
    const skipCookie = op === "renew" && state.omitCookieOnce;
    state.omitCookieOnce = false;
    const headers = { ...init.headers, Origin: origin, Cookie: skipCookie ? "" : state.cookie };
    const bindings = state.missingKey ? { ...env, CUBING_SESSION_KEY: undefined } : env;
    const res = await session(new Request(origin + path, { ...init, headers }), bindings, send);
    const cookie = res.headers.get("set-cookie");
    if (cookie && !state.blockCookies) state.cookie = cookie.split(";")[0];
    if (op === "renew") await state.wait;
    return res;
  };
  const loadGis = async () => {
    state.loads++;
    return { accounts: { oauth2: { initCodeClient(config) {
      return { requestCode() {
        state.popups++;
        config.callback({ code: "test-code" });
      } };
    } } } };
  };
  state.open = (options = {}) => {
    const service = new GoogleDriveSyncService({
      origin, fetchImpl, loadGis, appStore: new AppStore(), nowFn: () => state.now,
      autoAttachBrowserListeners: false, canApplyChanges: () => state.idle, ...options
    });
    services.push(service);
    service._performDriveSync = async access => {
      state.tokens.push(access);
      if (state.rejectCount > 0) {
        state.rejectCount--;
        throw new HttpStatusError(401, "unauthorized");
      }
      return { ok: true, summary: {} };
    };
    return service;
  };
  state.connect = async () => {
    const svc = state.open();
    assert.ok(await svc.preloadGis());
    const pending = svc.signIn();
    assert.equal(state.popups, 1, "request code within the user gesture");
    assert.ok((await pending).syncResult.ok);
    return svc;
  };
  return state;
}

test("hosted session renews near expiry and after reload without loading GIS or persisting tokens", async t => {
  const s = setup(t);
  const svc = await s.connect();
  assert.deepEqual(s.ops, ["status", "exchange", "verify"]);
  const proof = loadSyncMeta().deviceProof;
  assert.equal(proof.length, 64);
  s.now += 3550_000;
  await svc.syncNow({ reason: "poll" });
  svc.destroy();
  const reloaded = s.open();
  assert.equal(reloaded.getState().hasToken, false);
  assert.equal(reloaded.getState().renewable, true);
  await reloaded.syncNow({ reason: "startup" });
  assert.deepEqual(s.tokens, ["initial-bearer", "renewed-bearer", "renewed-bearer"]);
  assert.equal(s.loads, 1);
  assert.equal(s.popups, 1);
  assert.doesNotMatch(JSON.stringify([localStorage.data, sessionStorage.data, s.cookie]), /-bearer|secret-refresh/);
  const backup = JSON.stringify(exportLocalSyncPayload(reloaded.appStore));
  assert.ok(!backup.includes(proof));
  assert.doesNotMatch(backup, /-bearer|secret-refresh|test@example/);
});

test("a missing cookie on the first request after reload is checked again before reconnecting", async t => {
  const s = setup(t);
  (await s.connect()).destroy();
  const loaded = s.open();
  s.omitCookieOnce = true;
  assert.ok((await loaded.syncNow({ reason: "startup" })).ok);
  assert.equal(s.popups, 1);
  assert.ok(loaded.canRenew());
  assert.ok(!s.ops.includes("logout"));
  s.cookie = "";
  const missing = s.open();
  assert.ok((await missing.syncNow({ reason: "startup" })).needsReauth);
  assert.equal(s.popups, 1);
});

test("temporary gateway denials on restart do not disconnect Google or start a popup", async t => {
  const s = setup(t);
  (await s.connect()).destroy();
  const loaded = s.open();
  for (const status of [401, 403, 409, 503]) {
    s.gatewayStatus = status;
    assert.equal((await loaded.syncNow({ reason: "startup" })).ok, false);
    assert.ok(loaded.canRenew());
    assert.ok(loaded.autoSyncTimer);
    assert.equal(loaded.getState().status, "error");
  }
  s.gatewayStatus = null;
  assert.ok((await loaded.syncNow()).ok);
  assert.equal(s.popups, 1);
  assert.ok(!s.ops.includes("logout"));
});

test("a Drive 401 retries once and repeated rejection preserves the verified Worker session", async t => {
  const s = setup(t);
  const svc = await s.connect();
  s.rejectCount = 1;
  assert.ok((await svc.syncNow()).ok);
  s.rejectCount = 2;
  assert.equal((await svc.syncNow()).ok, false);
  assert.equal(s.ops.filter(op => op === "renew").length, 2);
  assert.equal(svc.getState().status, "error");
  assert.equal(svc.getState().renewable, true);
  assert.ok((await svc.syncNow()).ok);
  assert.ok(!s.ops.includes("logout"));
  assert.equal(s.popups, 1);
});

test("revoked grant stops background attempts and explicit reconnect restores sync", async t => {
  const s = setup(t);
  const svc = await s.connect();
  s.now += 3700_000;
  s.response = 400;
  svc.scheduleAutoSync();
  assert.ok((await svc.syncNow()).needsReauth);
  assert.ok(svc.getState().pendingChanges);
  await svc.syncNow({ reason: "focus" });
  assert.equal(s.popups, 1);
  assert.equal(s.ops.filter(op => op === "renew").length, 1);
  s.response = 200;
  assert.ok(await svc.preloadGis());
  assert.ok((await svc.syncNow({ interactive: true })).ok);
  assert.equal(s.popups, 2);
  assert.ok(svc.canRenew());
});

test("temporary OAuth outage retains the session and backs off until a successful retry", async t => {
  const s = setup(t);
  const svc = await s.connect();
  s.now += 3700_000;
  s.response = 500;
  assert.equal((await svc.syncNow()).ok, false);
  assert.equal(svc.retryDelay, 5000);
  assert.ok(svc.autoSyncTimer);
  assert.ok(svc.canRenew());
  await svc.syncNow();
  assert.equal(svc.retryDelay, 10000);
  s.response = 200;
  assert.ok((await svc.syncNow()).ok);
  assert.equal(svc.retryDelay, 0);
  assert.equal(svc.autoSyncTimer, 0);
});

test("blocked cookies are detected before linking the account or accessing Drive", async t => {
  const s = setup(t);
  s.blockCookies = true;
  const svc = s.open();
  await assert.rejects(svc.signIn(), /cookies/);
  assert.equal(svc.isSignedIn(), false);
  assert.equal(s.tokens.length, 0);
});

test("renewal for another account cannot reach Drive", async t => {
  const s = setup(t);
  const svc = await s.connect();
  s.now += 3700_000;
  s.sub = "5678";
  assert.ok((await svc.syncNow()).needsReauth);
  assert.equal(s.tokens.length, 1);
  assert.equal(svc.getState().account.sub, "1234");
});

test("offline logout invalidates a pending renewal and clears the cookie once online", async t => {
  const s = setup(t);
  const svc = await s.connect();
  let release;
  s.wait = new Promise(resolve => { release = resolve; });
  s.now += 3700_000;
  const renew = svc.syncNow();
  s.offline = true;
  await svc.signOut();
  assert.ok(!loadSyncMeta().deviceProof);
  release();
  assert.ok((await renew).aborted);
  assert.ok(!svc.getState().hasToken);
  assert.equal(s.tokens.length, 1);
  s.offline = false;
  const fresh = s.open();
  await fresh.preloadGis();
  assert.ok(s.cookie.endsWith("="));
  assert.equal(s.ops.at(-1), "logout");
  assert.equal(fresh.isSignedIn(), false);
});

test("poll only while visible and enabled, stop immediately on sign-out from another tab", async t => {
  const s = setup(t);
  const svc = await s.connect();
  let poll;
  t.mock.method(globalThis, "setInterval", (callback, ms) => {
    assert.equal(ms, VISIBLE_SYNC_INTERVAL_MS);
    poll = callback;
    return 0;
  });
  const peer = s.open({ autoAttachBrowserListeners: true });
  const calls = [];
  peer.syncNow = async opts => calls.push(opts.reason);
  document.visibilityState = "hidden";
  poll();
  document.visibilityState = "visible";
  poll();
  s.now += VISIBLE_SYNC_INTERVAL_MS;
  peer.setAutoSync(false);
  poll();
  assert.deepEqual(calls, ["poll"]);
  peer.setAutoSync(true);
  await svc.signOut();
  window.dispatchEvent(Object.assign(new Event("storage"), { key: SYNC_META_KEY }));
  poll();
  await tick();
  assert.equal(peer.isSignedIn(), false);
  assert.deepEqual(calls, ["poll", "enabled"]);
});

test("an active solve defers a new sync and one still waiting on local hydration", async t => {
  const s = setup(t);
  const svc = await s.connect();
  s.idle = false;
  assert.ok((await svc.syncNow()).deferred);
  assert.ok(svc.autoSyncTimer);
  s.idle = true;
  svc.appStore.whenIdbHydrated = async () => { s.idle = false; };
  assert.ok((await svc.syncNow()).deferred);
  assert.equal(s.tokens.length, 1);
  s.idle = true;
  delete svc.appStore.whenIdbHydrated;
  assert.ok((await svc.syncNow()).ok);
});

test("a static deployment can gain runtime secrets without reloading the Dev tab", async t => {
  const s = setup(t);
  s.missingKey = true;
  const svc = s.open();
  assert.equal(await svc.preloadGis(), false);
  assert.match(svc.getState().lastError, /cubing-dev/);
  assert.equal(s.popups, 0);
  s.missingKey = false;
  assert.ok(await svc.preloadGis());
  assert.equal(svc.getState().lastError, "");
  assert.ok((await svc.signIn()).syncResult.ok);
});

test("offline and online events respect the automatic sync preference", async t => {
  const s = setup(t);
  await s.connect();
  const svc = s.open({ autoAttachBrowserListeners: true });
  const reasons = [];
  svc.syncNow = async ({ reason }) => reasons.push(reason);
  window.dispatchEvent(new Event("offline"));
  assert.equal(svc.getState().status, "offline");
  window.dispatchEvent(new Event("online"));
  svc.setAutoSync(false);
  window.dispatchEvent(new Event("offline"));
  window.dispatchEvent(new Event("online"));
  assert.notEqual(svc.getState().status, "offline");
  assert.deepEqual(reasons, ["online"]);
});

test("manual sync stays available for unsent edits, including after reload and during a sync", async t => {
  const s = setup(t);
  const svc = await s.connect();
  assert.equal(svc.getState().upToDate, true);
  svc.setAutoSync(false);
  assert.equal(svc.getState().upToDate, true);
  svc.scheduleAutoSync();
  assert.equal(svc.getState().pendingChanges, true);
  assert.equal(svc.getState().upToDate, false);
  assert.equal(svc.autoSyncTimer, 0);
  svc.destroy();

  const restored = s.open();
  assert.ok(restored.getState().pendingChanges);
  const perform = restored._performDriveSync;
  restored._performDriveSync = async access => {
    restored.scheduleAutoSync();
    return perform(access);
  };
  assert.ok((await restored.syncNow()).ok);
  assert.ok(!restored.getState().upToDate);
  assert.equal(restored.autoSyncTimer, 0);
  restored._performDriveSync = perform;
  assert.ok((await restored.syncNow()).ok);
  assert.ok(restored.getState().upToDate);
  assert.equal(s.open().getState().pendingChanges, false);
});

test("opening manual sync checks the Drive manifest without merging or uploading", async t => {
  const s = setup(t);
  const svc = await s.connect();
  svc.setAutoSync(false);
  const file = { id: "manifest", modifiedTime: "2026-12-14T10:00:00Z" };
  svc.meta.fileId = file.id;
  svc.meta.manifestModifiedTime = file.modifiedTime;
  const requests = [];
  svc.transport = { driveFetch: async (url, token, options) => {
    requests.push([options.method, new URL(url).searchParams.get("q")]);
    return Response.json({ files: [file] });
  } };
  await svc.checkForRemoteChanges();
  assert.equal(svc.getState().upToDate, true);
  file.modifiedTime = "2026-12-14T10:01:00Z";
  await svc.checkForRemoteChanges();
  assert.equal(svc.getState().upToDate, false);
  assert.equal(svc.getState().pendingChanges, false);
  assert.equal(s.tokens.length, 1);
  assert.equal(requests.length, 2);
  for (const [method, query] of requests) {
    assert.equal(method, "GET");
    assert.match(query, /cubing-sync-manifest/);
  }
});

test("a failed sync can be retried even when there are no local changes", async t => {
  const s = setup(t);
  const svc = await s.connect();
  s.response = 500;
  s.now += 3700_000;
  await svc.syncNow();
  assert.equal(svc.getState().pendingChanges, false);
  assert.equal(svc.getState().upToDate, false);
  s.response = 200;
  await svc.syncNow();
  assert.equal(svc.getState().upToDate, true);
});
