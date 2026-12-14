// Google Account OAuth (GIS) & Google Drive appDataFolder Cloud Sync Service

import {
  SYNC_SCHEMA_VERSION,
  mergeSyncPayloads
} from './syncMerge.js';
import {
  SYNC_META_KEY,
  loadSyncMeta,
  saveSyncMeta,
  clearSyncMeta,
  clearSessionToken,
  loadStoredClientId,
  saveStoredClientId,
  loadSyncBaseSnapshot,
  saveSyncBaseSnapshot,
  exportLocalSyncPayload,
  applyMergedSyncPayload
} from './syncStorage.js';
import { readStorageRaw, writeStorageRaw, removeStorageKey } from "../state/storage.js";
import { DriveSession } from "./driveSession.js";
import { HttpStatusError } from "./driveProtocol.js";
export { DRIVE_SYNC_FILENAME, DRIVE_FILES_URL, DRIVE_UPLOAD_URL } from "./driveProtocol.js";
import { createSyncShardCache } from './syncShardCache.js';

import { DEFAULT_GOOGLE_CLIENT_ID, GOOGLE_SCOPES } from "./googleClient.js";
export { GOOGLE_SCOPES };
export const GIS_SCRIPT_SRC = "https://accounts.google.com/gsi/client";
export const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
export const AUTO_SYNC_DEBOUNCE_MS = 1200;
export const VISIBILITY_PULL_COOLDOWN_MS = 5000;
export const VISIBLE_SYNC_INTERVAL_MS = 120000;

// Keep pending work separate from the account record so an edit in an old tab
// cannot replace a newer session. The marker contains no account or solve data.
const PENDING_KEY = "cll_drive_pending_edit";
class SyncDeferred extends Error {}

let gisLoadPromise = null;

export function getEnvGoogleClientId() {
  try {
    if (typeof import.meta !== "undefined" && import.meta.env && import.meta.env.VITE_GOOGLE_CLIENT_ID) {
      return String(import.meta.env.VITE_GOOGLE_CLIENT_ID).trim();
    }
  } catch {}
  return "";
}

export function defaultLoadGisScript() {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return Promise.reject(new Error("Google Sign-In is only available in a browser environment."));
  }
  if (window.google?.accounts?.oauth2?.initTokenClient) {
    return Promise.resolve(window.google);
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-gis-client="true"]');
    if (existing) {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve(window.google);
        return;
      }
      existing.addEventListener("load", () => {
        if (window.google?.accounts?.oauth2?.initTokenClient) resolve(window.google);
        else {
          gisLoadPromise = null;
          reject(new Error("Google Sign-In script loaded without OAuth2 client."));
        }
      }, { once: true });
      existing.addEventListener("error", () => {
        gisLoadPromise = null;
        reject(new Error("Failed to load Google Sign-In script. Check your network connection."));
      }, { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = GIS_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.dataset.gisClient = "true";

    const timeout = setTimeout(() => {
      try { script.remove(); } catch {}
      gisLoadPromise = null;
      reject(new Error("Timed out loading Google Sign-In. Check your internet connection."));
    }, 15000);

    script.onload = () => {
      clearTimeout(timeout);
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve(window.google);
      } else {
        try { script.remove(); } catch {}
        gisLoadPromise = null;
        reject(new Error("Google Identity Services did not initialize properly."));
      }
    };
    script.onerror = () => {
      clearTimeout(timeout);
      try { script.remove(); } catch {}
      gisLoadPromise = null;
      reject(new Error("Could not load Google Sign-In (you may be offline or blocked by a content blocker)."));
    };

    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

function countTotalSolves(payload) {
  let count = 0;
  for (const sess of (payload?.sessions || [])) {
    count += Array.isArray(sess?.solves) ? sess.solves.length : 0;
  }
  return count;
}

export class GoogleDriveSyncService {
  constructor({
    appStore,
    fetchImpl = (...args) => fetch(...args),
    loadGis = defaultLoadGisScript,
    getClientId = null,
    origin,
    canApplyChanges = () => true,
    onDataHydrated = null,
    nowFn = () => Date.now(),
    autoAttachBrowserListeners = true,
    tokenTimeoutMs = 120000,
    useShardedSync = true,
    deltaConfig = null,
    shardCache = null
  } = {}) {
    this.appStore = appStore;
    this.fetchImpl = fetchImpl;
    this.loadGis = loadGis;
    this.session = new DriveSession({ fetchImpl, origin, clientId: getEnvGoogleClientId() || DEFAULT_GOOGLE_CLIENT_ID });
    this.canApplyChanges = canApplyChanges;
    this.oauth = null;
    this.customGetClientId = getClientId;
    this.onDataHydrated = onDataHydrated;
    this.nowFn = nowFn;
    this.tokenTimeoutMs = Number(tokenTimeoutMs) > 0 ? Number(tokenTimeoutMs) : 120000;
    this.useShardedSync = useShardedSync !== false;
    this.deltaConfig = deltaConfig;
    this._customShardCache = shardCache;
    this._shardCache = null;
    this._shardCacheAccountKey = null;

    this.listeners = new Set();
    this.meta = loadSyncMeta();
    clearSessionToken();
    this.token = null;
    this.lastSummary = null;
    this.lastError = "";
    this.pendingChanges = Boolean(this.meta.email && readStorageRaw(PENDING_KEY));
    this.syncing = false;
    this.pendingSyncAfterCurrent = false;
    this.autoSyncTimer = 0;
    this.retryDelay = 0;
    this.lastVisibilityPullAt = 0;
    this.tokenClient = null;
    this.tokenClientId = "";
    this._gisPreloadPromise = null;
    this._syncEpoch = 0;
    this._mutationSeq = 0;

    this.status = this._computeInitialStatus();

    if (autoAttachBrowserListeners && typeof window !== "undefined") {
      this._markNeedsReauth = () => {
        if (this.status !== "needs_reauth") {
          this.status = "needs_reauth";
          this.lastError = "";
          this.emit();
        }
      };
      this._triggerForegroundPull = (reason = "visibility") => {
        if (!this.isSignedIn() || this.meta.autoSync === false) return;
        if (!this._hasValidToken() && !this.canRenew()) {
          this._markNeedsReauth();
          return;
        }
        const now = this.nowFn();
        if (now - this.lastVisibilityPullAt < VISIBILITY_PULL_COOLDOWN_MS) return;
        this.lastVisibilityPullAt = now;
        void this.syncNow({ reason, interactive: false });
      };
      this._flushPendingSync = (reason = "unload") => {
        if (!this.isSignedIn() || this.meta.autoSync === false) return;
        if (!this.pendingChanges && !this.autoSyncTimer) return;
        clearTimeout(this.autoSyncTimer);
        this.autoSyncTimer = 0;
        if (!this._hasValidToken() && !this.canRenew()) {
          this._markNeedsReauth();
          return;
        }
        void this.syncNow({ reason, interactive: false });
      };
      this._onOffline = () => {
        if (!this.isSignedIn() || this.status === "needs_reauth") return;
        clearTimeout(this.autoSyncTimer);
        this.autoSyncTimer = 0;
        this.status = "offline";
        this.lastError = "";
        this.emit();
      };
      this._onOnline = () => {
        void this.session.finishLogout().catch(() => {});
        if (!this.isSignedIn()) return;
        if (!this._hasValidToken() && !this.canRenew()) {
          this._markNeedsReauth();
          return;
        }
        if (this.meta.autoSync !== false) {
          void this.syncNow({ reason: "online", interactive: false });
        } else if (this.status === "offline") {
          this.status = this._computeInitialStatus();
          this.lastError = "";
          this.emit();
        }
      };
      this._onVisibilityChange = () => {
        if (typeof document === "undefined") return;
        if (document.visibilityState === "hidden") {
          this._flushPendingSync();
          return;
        }
        if (document.visibilityState === "visible") {
          this._triggerForegroundPull("visibility");
        }
      };
      this._onFocus = () => {
        this._triggerForegroundPull("focus");
      };
      this._onPageHide = () => {
        this._flushPendingSync();
      };
      this._onStorage = (e) => {
        if (e?.key === PENDING_KEY) {
          this.pendingChanges = Boolean(this.isSignedIn() && readStorageRaw(PENDING_KEY));
          this.emit();
          return;
        }
        if (e?.key !== SYNC_META_KEY && e?.key !== null) return;
        const latest = loadSyncMeta();
        const changed = latest.sub !== this.meta.sub || latest.email !== this.meta.email ||
          latest.deviceProof !== this.meta.deviceProof;
        this.meta = latest;
        if (changed) {
          this._syncEpoch++;
          clearTimeout(this.autoSyncTimer);
          this.autoSyncTimer = 0;
          this.token = null;
          this.oauth = null;
          this.tokenClient = null;
          this.lastSummary = null;
          this.lastError = "";
          this.pendingChanges = Boolean(latest.email && readStorageRaw(PENDING_KEY));
          this.status = this._computeInitialStatus();
          if (this.canRenew() && latest.autoSync && !globalThis.document?.hidden) {
            void this.syncNow({ reason: "peer" });
          }
        }
        this.emit();
      };
      void this.session.finishLogout().catch(() => {});
      this.pollTimer = setInterval(() => {
        if (globalThis.document?.visibilityState === "visible" && !this.syncing &&
            !this.autoSyncTimer && (this.canRenew() || this._hasValidToken())) {
          this._triggerForegroundPull("poll");
        }
      }, VISIBLE_SYNC_INTERVAL_MS);
      this.pollTimer.unref?.();
      window.addEventListener("offline", this._onOffline);
      window.addEventListener("online", this._onOnline);
      window.addEventListener("focus", this._onFocus);
      window.addEventListener("pagehide", this._onPageHide);
      window.addEventListener("storage", this._onStorage);
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", this._onVisibilityChange);
      }
    }
  }

  _computeInitialStatus() {
    if (!this.meta?.email) return "signed_out";
    if (this._hasValidToken() || this.canRenew()) {
      return this.meta.lastSyncedAt > 0 ? "synced" : "idle";
    }
    return "needs_reauth";
  }

  _hasValidToken() {
    return Boolean(this.token?.accessToken && this.token.expiresAt > this.nowFn() + 60000);
  }

  canRenew() {
    return Boolean(this.meta?.sub && this.meta?.deviceProof && this.session.supports(this.getEffectiveClientId()));
  }

  async _renew(epoch) {
    const { sub, deviceProof } = this.meta;
    const grant = await this.session.renew(sub, deviceProof);
    if (epoch !== this._syncEpoch || deviceProof !== this.meta.deviceProof) return null;
    this.token = { accessToken: grant.access, expiresAt: this.nowFn() + grant.expires * 1000 };
    return this.token;
  }

  getEffectiveClientId() {
    if (typeof this.customGetClientId === "function") {
      return String(this.customGetClientId() || "").trim();
    }
    return loadStoredClientId() || getEnvGoogleClientId() || DEFAULT_GOOGLE_CLIENT_ID;
  }

  setCustomClientId(clientId) {
    const next = clientId.trim() || getEnvGoogleClientId() || DEFAULT_GOOGLE_CLIENT_ID;
    if (next === this.getEffectiveClientId()) {
      saveStoredClientId(clientId);
      this.emit();
      return;
    }
    if (this.isSignedIn()) void this.signOut();
    else this._syncEpoch++;
    saveStoredClientId(clientId);
    this.oauth = null;
    this.tokenClient = null;
    this.tokenClientId = "";
    this._gisPreloadPromise = null;
    this._mutationSeq = 0;
    this.emit();
  }

  _isGisReady(clientId = this.getEffectiveClientId()) {
    return Boolean(clientId && (this.session.supports(clientId) ? this.oauth?.initCodeClient : this.tokenClient)
      && this.tokenClientId === clientId);
  }

  preloadGis() {
    const clientId = this.getEffectiveClientId();
    if (!clientId) return Promise.resolve(false);
    if (this._isGisReady(clientId)) return Promise.resolve(true);
    if (this._gisPreloadPromise) return this._gisPreloadPromise;

    this._gisPreloadPromise = Promise.resolve()
      .then(() => Promise.all([
        this.loadGis(),
        this.session.supports(clientId) ? this.session.prepare() : null
      ]))
      .then(([google]) => {
        if (this.getEffectiveClientId() !== clientId) return false;
        const oauth2 = google?.accounts?.oauth2;
        if (this.session.supports(clientId)) {
          if (!oauth2?.initCodeClient) throw new Error("Couldn’t load Google sign-in.");
          this.oauth = oauth2;
          this.tokenClientId = clientId;
          this.lastError = "";
          return true;
        }
        if (!oauth2?.initTokenClient) return false;
        if (!this.tokenClient || this.tokenClientId !== clientId) {
          this.tokenClient = oauth2.initTokenClient({
            client_id: clientId,
            scope: GOOGLE_SCOPES,
            ...(this.meta?.email ? { hint: this.meta.email } : {}),
            callback: () => {},
            error_callback: () => {}
          });
          this.tokenClientId = clientId;
        }
        return true;
      })
      .catch(error => {
        this.lastError = error.message || "Couldn’t load Google sign-in.";
        this.emit();
        return false;
      })
      .finally(() => {
        this._gisPreloadPromise = null;
      });
    return this._gisPreloadPromise;
  }

  isSignedIn() {
    return Boolean(this.meta?.email);
  }

  getState() {
    const storedClientId = loadStoredClientId();
    const envClientId = getEnvGoogleClientId();
    return {
      status: this.status,
      signedIn: this.isSignedIn(),
      hasToken: this._hasValidToken(),
      renewable: this.canRenew(),
      hosted: this.session.supports(this.getEffectiveClientId()),
      tokenExpiresAt: Number(this.token?.expiresAt || 0),
      account: this.meta?.email
        ? {
            email: this.meta.email,
            name: this.meta.name || this.meta.email,
            picture: this.meta.picture || "",
            sub: this.meta.sub || ""
          }
        : null,
      fileId: this.meta?.fileId || "",
      lastSyncedAt: Number(this.meta?.lastSyncedAt || 0),
      autoSync: this.meta?.autoSync !== false,
      pendingChanges: this.pendingChanges,
      upToDate: this.status === "synced" && !this.pendingChanges,
      clientId: this.getEffectiveClientId(),
      storedClientId,
      hasEnvClientId: Boolean(envClientId),
      lastSummary: this.lastSummary,
      lastError: this.lastError
    };
  }

  subscribe(listener) {
    if (typeof listener === "function") this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit() {
    const snapshot = this.getState();
    for (const cb of this.listeners) {
      try { cb(snapshot); } catch {}
    }
  }

  _requestAccessToken({ interactive = false, loginHint = "", promptOverride = null } = {}) {
    const clientId = this.getEffectiveClientId();
    if (!clientId) {
      const err = new Error("Google OAuth Client ID is not configured.");
      err.code = "NO_CLIENT_ID";
      return Promise.reject(err);
    }

    const requestWithGoogle = (google) => new Promise((resolve, reject) => {
      let settled = false;
      const timeoutId = setTimeout(() => {
        const err = new Error("Google sign-in popup timed out or was blocked.");
        err.code = "popup_timeout";
        err.needsReauth = true;
        finishReject(err);
      }, this.tokenTimeoutMs);

      const finishResolve = (tok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        resolve(tok);
      };
      const finishReject = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        reject(err);
      };

      const handleCallback = (response) => {
        if (!response || response.error) {
          const code = response?.error || "oauth_error";
          const msg = response?.error_description || `Google authentication failed (${code}).`;
          const err = new Error(msg);
          err.code = code;
          if (["login_required", "consent_required", "interaction_required"].includes(code)) {
            err.needsReauth = true;
          }
          finishReject(err);
          return;
        }
        const expiresInSec = Number(response.expires_in || 3600);
        const tokenObj = {
          accessToken: response.access_token,
          expiresAt: this.nowFn() + expiresInSec * 1000,
          scope: response.scope || GOOGLE_SCOPES
        };
        finishResolve(tokenObj);
      };

      const handleErrorCallback = (errObj) => {
        const type = errObj?.type || "popup_error";
        const err = new Error(
          type === "popup_closed"
            ? "Google sign-in popup was closed before completing."
            : type === "popup_failed_to_open"
              ? "Popup was blocked by your browser. Please allow popups for this site."
              : `Google sign-in error (${type}).`
        );
        err.code = type;
        if (!interactive || type === "popup_closed" || type === "popup_failed_to_open") {
          err.needsReauth = true;
        }
        finishReject(err);
      };

      // Re-create or reconfigure token client synchronously when preloaded so browser user gesture stays active
      if (!this.tokenClient || this.tokenClientId !== clientId) {
        const oauth2 = google?.accounts?.oauth2;
        if (!oauth2?.initTokenClient) {
          finishReject(new Error("Google OAuth2 token client is unavailable."));
          return;
        }
        this.tokenClient = oauth2.initTokenClient({
          client_id: clientId,
          scope: GOOGLE_SCOPES,
          callback: handleCallback,
          error_callback: handleErrorCallback
        });
        this.tokenClientId = clientId;
      } else {
        this.tokenClient.callback = handleCallback;
        this.tokenClient.error_callback = handleErrorCallback;
      }

      const prompt = promptOverride !== null
        ? promptOverride
        : (interactive ? (loginHint ? "" : "select_account") : "none");

      const reqOpts = { prompt };
      if (loginHint) {
        reqOpts.login_hint = loginHint;
        reqOpts.hint = loginHint;
      }

      try {
        this.tokenClient.requestAccessToken(reqOpts);
      } catch (e) {
        finishReject(e);
      }
    });

    if (this._isGisReady(clientId)) {
      return requestWithGoogle(null);
    }
    return Promise.resolve(this.loadGis()).then((google) => requestWithGoogle(google));
  }

  async _fetchUserProfile(accessToken) {
    const res = await this.fetchImpl(GOOGLE_USERINFO_URL, {
      cache: "no-store", credentials: "omit", redirect: "error",
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!res.ok) {
      throw new HttpStatusError(res.status, `Failed to load Google profile (HTTP ${res.status}).`);
    }
    const data = await res.json();
    return {
      email: data.email || "",
      name: data.name || data.email || "",
      picture: data.picture || "",
      sub: data.sub || ""
    };
  }

  async signIn({ interactive = true, forceAccountSelect = false } = {}) {
    this.lastError = "";
    const prevMeta = { ...this.meta };
    const epoch = ++this._syncEpoch;
    const clientId = this.getEffectiveClientId();
    let profile, token;
    let deviceProof = "";
    try {
      if (this.session.supports(clientId) && !this._isGisReady(clientId)) {
        if (!interactive || !await this.preloadGis()) throw new Error(this.lastError || "Google sign-in is unavailable.");
      }
      if (epoch !== this._syncEpoch) return { aborted: true };
      if (this.session.supports(clientId)) {
        if (!interactive) throw new Error("Reconnect Google to continue.");
        const grant = await this.session.exchange(this.oauth, prevMeta.sub || "", this.tokenTimeoutMs);
        token = { accessToken: grant.access, expiresAt: this.nowFn() + grant.expires * 1000 };
        profile = grant;
        deviceProof = grant.proof;
      } else {
        token = await this._requestAccessToken({
          interactive,
          loginHint: prevMeta.email || "",
          promptOverride: interactive ? (prevMeta.email && !forceAccountSelect ? "" : "select_account") : "none"
        });
        profile = await this._fetchUserProfile(token.accessToken);
      }
      if (epoch !== this._syncEpoch) return { aborted: true };
      if (prevMeta.email && !forceAccountSelect &&
          (prevMeta.sub ? prevMeta.sub !== profile.sub : prevMeta.email !== profile.email)) {
        throw new Error("Choose the previously connected Google account, or sign out first.");
      }
    } catch (err) {
      if (epoch !== this._syncEpoch) return { aborted: true };
      this.lastError = (err?.code === "popup_closed" && this.isSignedIn()) ? "" : (err?.message || "Google sign-in failed.");
      this.status = this.isSignedIn() ? "needs_reauth" : "signed_out";
      this.emit();
      throw err;
    }

    const sameAccount = Boolean(
      (prevMeta.sub && profile.sub && prevMeta.sub === profile.sub) ||
      (prevMeta.email && profile.email && prevMeta.email === profile.email)
    );

    const nextMeta = {
      deviceProof,
      email: profile.email,
      name: profile.name,
      picture: profile.picture,
      sub: profile.sub,
      fileId: sameAccount ? (prevMeta.fileId || "") : "",
      lastSyncedAt: sameAccount ? Number(prevMeta.lastSyncedAt || 0) : 0,
      autoSync: prevMeta.autoSync !== false
    };
    if (!saveSyncMeta(nextMeta) && deviceProof) {
      await this.session.logout();
      throw new Error("Enable browser storage to remember your Google connection.");
    }
    this.meta = nextMeta;
    this.token = token;
    this.status = "idle";
    this.emit();

    const syncResult = await this.syncNow({ reason: "signin", interactive: false });
    return {
      account: this.getState().account,
      syncResult
    };
  }

  _getShardCache(accountKey = "") {
    if (this._customShardCache) return this._customShardCache;
    const key = String(accountKey || "");
    if (!this._shardCache || this._shardCacheAccountKey !== key) {
      this._shardCache = createSyncShardCache(key);
      this._shardCacheAccountKey = key;
    }
    return this._shardCache;
  }

  async signOut() {
    this._syncEpoch += 1;
    clearTimeout(this.autoSyncTimer);
    this.autoSyncTimer = 0;
    const prevAccountKey = this.meta?.sub || this.meta?.email || "";
    const cacheToClear = this._customShardCache || this._shardCache || createSyncShardCache(prevAccountKey);
    this._shardCache = null;
    this._shardCacheAccountKey = null;
    const endSession = this.session.supports(this.getEffectiveClientId()) && this.isSignedIn();
    this.oauth = null;
    this.tokenClient = null;
    this.tokenClientId = "";
    this.retryDelay = 0;
    // Remove the device proof before any asynchronous work, even offline.
    this.token = null;
    clearSessionToken();
    clearSyncMeta();
    removeStorageKey(PENDING_KEY);
    this.meta = loadSyncMeta();
    this.status = "signed_out";
    this.lastError = "";
    this.lastSummary = null;
    this.pendingChanges = false;
    this.pendingSyncAfterCurrent = false;
    this.emit();

    // Revoking a shared Google grant here would disconnect other devices.
    await Promise.all([
      Promise.resolve().then(() => cacheToClear?.clear?.()).catch(() => {}),
      endSession ? this.session.logout() : null
    ]);
  }

  setAutoSync(enabled) {
    this.meta = { ...this.meta, autoSync: Boolean(enabled) };
    if (this.isSignedIn()) {
      saveSyncMeta(this.meta);
    }
    this.emit();
    if (!enabled) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = 0;
    } else if (this.isSignedIn()) {
      void this.syncNow({ reason: "enabled" });
    }
  }

  _queueSync(reason, delay) {
    if (!this.isSignedIn() || !this.meta.autoSync) return;
    clearTimeout(this.autoSyncTimer);
    this.autoSyncTimer = setTimeout(() => {
      this.autoSyncTimer = 0;
      if (this.meta.autoSync) void this.syncNow({ reason });
    }, delay);
    this.autoSyncTimer.unref?.();
  }

  scheduleAutoSync() {
    if (!this.isSignedIn()) return;
    this._mutationSeq += 1;
    this.pendingChanges = true;
    writeStorageRaw(PENDING_KEY, globalThis.crypto?.randomUUID?.() || `${this.nowFn()}-${this._mutationSeq}`);
    if (!this.meta.autoSync) {
      this.emit();
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.status = "offline";
      this.emit();
      return;
    }
    if (!this._hasValidToken() && !this.canRenew()) {
      clearTimeout(this.autoSyncTimer);
      this.autoSyncTimer = 0;
      this.status = "needs_reauth";
      this.lastError = "";
      this.emit();
      return;
    }
    this._queueSync("auto", AUTO_SYNC_DEBOUNCE_MS);
    this.emit();
  }

  // With auto-sync paused there is no polling. When the user opens Cloud
  // Sync, check just the manifest metadata so a remote-only edit can be pulled.
  async checkForRemoteChanges() {
    if (this.meta.autoSync || this.status !== "synced" || this.pendingChanges || this.syncing ||
        globalThis.navigator?.onLine === false) return;
    const meta = this.meta;
    const epoch = this._syncEpoch;
    try {
      if (this.useShardedSync && meta.fileId && meta.manifestModifiedTime) {
        let token = this._hasValidToken() ? this.token : null;
        if (!token && this.canRenew()) token = await this._renew(epoch);
        const { findDriveFileByName, DRIVE_MANIFEST_FILENAME } = await import("./driveShardStore.js");
        const transport = await this._getDriveTransport();
        if (this.meta !== meta || this._syncEpoch !== epoch) return;
        if (token) {
          const file = await findDriveFileByName(transport.driveFetch.bind(transport), token.accessToken, DRIVE_MANIFEST_FILENAME);
          if (file?.id === meta.fileId && file.modifiedTime === meta.manifestModifiedTime) return;
        }
      }
    } catch {
      // An inconclusive check should leave the full manual sync available.
    }
    if (this.meta === meta && epoch === this._syncEpoch && this.status === "synced") {
      this.status = "idle";
      this.emit();
    }
  }

  async _getDriveTransport() {
    if (!this.transport) {
      const { DriveTransport } = await import("./driveTransport.js");
      this.transport = new DriveTransport(this.fetchImpl);
    }
    return this.transport;
  }

  async _updateDriveFile(...args) {
    return (await this._getDriveTransport()).updateDriveFile(...args);
  }

  async _performDriveSync(accessToken, reason = "manual", epoch = this._syncEpoch) {
    const isStaleSession = () => epoch !== this._syncEpoch || !this.isSignedIn();
    const applyWhenIdle = (store, payload) => {
      if (!this.canApplyChanges()) throw new SyncDeferred();
      applyMergedSyncPayload(store, payload);
    };
    const transport = this.transport || await this._getDriveTransport();
    if (isStaleSession()) return { aborted: true };
    if (this.useShardedSync) {
      const accountKey = this.meta?.sub || this.meta?.email || "";
      const { performShardedDriveSync } = await import("./driveShardStore.js");
      if (isStaleSession()) return { aborted: true };
      const shardedRes = await performShardedDriveSync({
        driveFetch: (url, tok, opts) => {
          if (isStaleSession()) throw new Error("Signed out");
          return transport.driveFetch(url, tok, opts);
        },
        accessToken,
        appStore: this.appStore,
        accountKey,
        reason,
        nowFn: this.nowFn,
        loadBaseSnapshot: loadSyncBaseSnapshot,
        saveBaseSnapshot: saveSyncBaseSnapshot,
        exportLocalPayload: exportLocalSyncPayload,
        applyMergedPayload: applyWhenIdle,
        onDataHydrated: this.onDataHydrated,
        countTotalSolves,
        isStaleSession,
        deltaConfig: this.deltaConfig,
        shardCache: this._getShardCache(accountKey)
      });
      if (shardedRes?.aborted || isStaleSession()) return { aborted: true };

      const syncedAt = this.nowFn();
      this.meta = {
        ...this.meta,
        fileId: shardedRes.fileId || this.meta.fileId || "",
        manifestModifiedTime: shardedRes.manifestModifiedTime,
        lastSyncedAt: syncedAt
      };
      saveSyncMeta(this.meta);

      return {
        ok: true,
        localChanged: shardedRes.localChanged,
        remoteChanged: shardedRes.remoteChanged,
        summary: shardedRes.summary,
        fileId: shardedRes.fileId,
        lastSyncedAt: syncedAt
      };
    }

    let remoteFile = await transport.findDriveSyncFile(accessToken);
    if (isStaleSession()) return { aborted: true };
    let remotePayload = null;

    if (remoteFile?.id) {
      try {
        remotePayload = await transport.downloadDriveFile(remoteFile.id, accessToken);
      } catch (err) {
        if (err instanceof HttpStatusError && err.status === 404) {
          remoteFile = null;
          remotePayload = null;
        } else {
          throw err;
        }
      }
      if (isStaleSession()) return { aborted: true };
    }

    const localPayload = exportLocalSyncPayload(this.appStore);
    const accountKey = this.meta?.sub || this.meta?.email || "";
    const baseSnapshot = loadSyncBaseSnapshot(accountKey);

    let merged;
    let summary;
    let localChanged = false;
    let remoteChanged = false;
    let fileId = remoteFile?.id || "";

    if (remotePayload && typeof remotePayload === "object") {
      const mergeResult = mergeSyncPayloads(localPayload, remotePayload, baseSnapshot, this.nowFn());
      merged = mergeResult.merged;
      summary = mergeResult.summary;
      localChanged = mergeResult.localChanged;
      remoteChanged = mergeResult.remoteChanged;

      if (localChanged) {
        applyWhenIdle(this.appStore, merged);
        this.onDataHydrated?.(summary, merged, reason);
      }
      if (remoteChanged) {
        // Optimistic concurrency check: verify remote file modifiedTime hasn't changed while merging
        if (fileId && remoteFile?.modifiedTime) {
          const latestFile = await transport.findDriveSyncFile(accessToken);
          if (isStaleSession()) return { aborted: true };
          if (
            latestFile &&
            latestFile.id === fileId &&
            latestFile.modifiedTime &&
            latestFile.modifiedTime !== remoteFile.modifiedTime
          ) {
            const freshRemote = await transport.downloadDriveFile(fileId, accessToken);
            if (isStaleSession()) return { aborted: true };
            if (freshRemote && typeof freshRemote === "object") {
              const freshLocal = exportLocalSyncPayload(this.appStore);
              const remerge = mergeSyncPayloads(freshLocal, freshRemote, baseSnapshot, this.nowFn());
              merged = remerge.merged;
              summary = remerge.summary;
              localChanged = localChanged || remerge.localChanged;
              remoteChanged = remerge.remoteChanged;
              if (remerge.localChanged) {
                applyWhenIdle(this.appStore, merged);
                this.onDataHydrated?.(summary, merged, reason);
              }
            }
          }
        }
        if (remoteChanged) {
          const isUnload = reason === "unload" || reason === "hide";
          try {
            const updated = await this._updateDriveFile(fileId, merged, accessToken, { unload: isUnload });
            fileId = updated?.id || fileId;
          } catch (err) {
            if (err instanceof HttpStatusError && err.status === 404) {
              const created = await transport.createDriveFile(merged, accessToken);
              fileId = created?.id || "";
            } else {
              throw err;
            }
          }
        }
      }
    } else {
      merged = {
        ...localPayload,
        schemaVersion: SYNC_SCHEMA_VERSION,
        hasLocalSettings: true
      };
      const created = await transport.createDriveFile(merged, accessToken);
      fileId = created?.id || "";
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

    saveSyncBaseSnapshot(merged, accountKey);
    const syncedAt = this.nowFn();
    this.meta = {
      ...this.meta,
      fileId,
      lastSyncedAt: syncedAt
    };
    saveSyncMeta(this.meta);

    return {
      ok: true,
      localChanged,
      remoteChanged,
      summary,
      fileId,
      lastSyncedAt: syncedAt
    };
  }

  async _browserReconnect(epoch) {
    const token = await this._requestAccessToken({ interactive: true, loginHint: this.meta.email, promptOverride: "" });
    const profile = await this._fetchUserProfile(token.accessToken);
    if (this.meta.sub ? profile.sub !== this.meta.sub : profile.email !== this.meta.email) {
      throw Object.assign(new Error("Choose the previously linked account."), { needsReauth: true });
    }
    if (epoch !== this._syncEpoch) return null;
    this.token = token;
    return token;
  }

  async syncNow({ reason = "manual", interactive = false } = {}) {
    if (!this.isSignedIn()) {
      if (!interactive) {
        this.status = "signed_out";
        this.emit();
        return { signedOut: true };
      }
      return this.signIn({ interactive: true });
    }

    if (this.syncing) {
      this.pendingSyncAfterCurrent = true;
      return { skipped: true, reason: "already_syncing" };
    }

    const clientId = this.getEffectiveClientId();
    if (!clientId) {
      this.status = "error";
      this.lastError = "Google OAuth Client ID is not configured.";
      this.emit();
      return { ok: false, error: this.lastError };
    }

    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.status = "offline";
      this.lastError = "";
      this.emit();
      return { ok: false, offline: true };
    }

    if (!this.canApplyChanges()) {
      this._queueSync("idle", 1500);
      return { deferred: true };
    }
    if (interactive && this.session.supports(clientId) && !this._hasValidToken() && !this.canRenew()) {
      try {
        const linked = await this.signIn();
        return linked.syncResult || { aborted: true };
      } catch {
        return { needsReauth: true, error: this.lastError };
      }
    }

    clearTimeout(this.autoSyncTimer);
    this.autoSyncTimer = 0;
    const epoch = this._syncEpoch;
    this.syncing = true;
    this.pendingSyncAfterCurrent = false;
    this.status = "syncing";
    this.lastError = "";
    this.emit();

    let result;
    let startMutationSeq, pendingEdit;
    try {
      // For a browser-only client the popup must start during the button tap.
      // Hosted renewal never opens a popup, even after a Drive 401.
      let token = this._hasValidToken() ? this.token : null;
      if (!token) {
        if (this.canRenew()) {
          token = await this._renew(epoch);
        } else if (interactive) {
          token = await this._browserReconnect(epoch);
        } else {
          this.status = "needs_reauth";
          this.emit();
          return { ok: false, needsReauth: true };
        }
      }
      await this.appStore?.whenIdbHydrated?.();
      if (!token || epoch !== this._syncEpoch || !this.isSignedIn()) return { aborted: true };
      if (!this.canApplyChanges()) throw new SyncDeferred();

      startMutationSeq = this._mutationSeq;
      pendingEdit = readStorageRaw(PENDING_KEY);
      try {
        result = await this._performDriveSync(token.accessToken, reason, epoch);
      } catch (err) {
        if (!(err instanceof HttpStatusError) || err.status !== 401) throw err;
        if (epoch !== this._syncEpoch || !this.isSignedIn()) return { aborted: true };
        this.token = null;
        if (!this.canRenew()) throw Object.assign(new Error("Reconnect Google to continue syncing."), { needsReauth: true });
        const refreshed = await this._renew(epoch);
        if (!refreshed || epoch !== this._syncEpoch) return { aborted: true };
        if (!this.canApplyChanges()) throw new SyncDeferred();
        startMutationSeq = this._mutationSeq;
        pendingEdit = readStorageRaw(PENDING_KEY);
        try {
          result = await this._performDriveSync(refreshed.accessToken, reason, epoch);
        } catch (retryError) {
          // Drive rejecting a fresh access token does not revoke the Google grant.
          if (retryError instanceof HttpStatusError && retryError.status === 401) {
            this.token = null;
            throw new Error("Drive rejected the renewed access token. Try Sync Now again.");
          }
          throw retryError;
        }
      }

      if (result?.aborted || epoch !== this._syncEpoch || !this.isSignedIn()) {
        return { aborted: true };
      }

      const latestEdit = readStorageRaw(PENDING_KEY);
      const mutatedDuringSync = this._mutationSeq !== startMutationSeq || Boolean(latestEdit && latestEdit !== pendingEdit);
      if (!mutatedDuringSync && pendingEdit) removeStorageKey(PENDING_KEY);
      this.retryDelay = 0;
      this.pendingChanges = mutatedDuringSync;
      this.lastSummary = result.summary;
      this.status = "synced";
      this.lastError = "";
      this.emit();
      return result;
    } catch (err) {
      if (epoch !== this._syncEpoch || !this.isSignedIn()) {
        return { aborted: true };
      }
      if (err instanceof SyncDeferred) {
        this.status = "idle";
        this._queueSync("idle", 1500);
        this.emit();
        return { deferred: true };
      }
      if (globalThis.navigator?.onLine === false) {
        this.status = "offline";
        this.lastError = "";
        this.emit();
        return { ok: false, offline: true };
      }
      const isReauthErr = Boolean(
        this.isSignedIn() && (err?.code === "popup_closed" || err?.code === "popup_timeout" || err?.needsReauth || err?.status === 401)
      );
      if (isReauthErr) {
        this.token = null;
        if (this.meta.deviceProof) {
          this.oauth = null;
          // A stale tab must never sign out a newer connection on this origin.
          if (loadSyncMeta().deviceProof !== this.meta.deviceProof) return { aborted: true };
          this.meta.deviceProof = "";
          saveSyncMeta(this.meta);
        }
        this.status = "needs_reauth";
        this.lastError = err?.code === "popup_closed" ? "" : (err?.message || "");
        this.emit();
        return {
          ok: false,
          needsReauth: true,
          ...(err?.code === "popup_closed" ? {} : { error: this.lastError })
        };
      }
      const msg = err?.message || "Sync failed.";
      this.status = "error";
      if ((this.canRenew() || this._hasValidToken()) && (err instanceof TypeError || err?.retryable || err?.status === 429 || err?.status >= 500)) {
        this.retryDelay = Math.min(120000, (this.retryDelay || 2500) * 2);
        this._queueSync("retry", this.retryDelay);
      }
      this.lastError = msg;
      this.emit();
      return { ok: false, error: msg };
    } finally {
      this.syncing = false;
      const shouldFollowUp = (this.pendingSyncAfterCurrent || this.pendingChanges) && epoch === this._syncEpoch && this.isSignedIn() && this.status === "synced";
      this.pendingSyncAfterCurrent = false;
      if (shouldFollowUp) {
        this._queueSync("auto", AUTO_SYNC_DEBOUNCE_MS);
      }
    }
  }

  destroy() {
    this._syncEpoch++;
    clearInterval(this.pollTimer);
    clearTimeout(this.autoSyncTimer);
    if (typeof window !== "undefined") {
      if (this._onOffline) window.removeEventListener("offline", this._onOffline);
      if (this._onOnline) window.removeEventListener("online", this._onOnline);
      if (this._onFocus) window.removeEventListener("focus", this._onFocus);
      if (this._onPageHide) window.removeEventListener("pagehide", this._onPageHide);
      if (this._onStorage) window.removeEventListener("storage", this._onStorage);
    }
    if (typeof document !== "undefined" && this._onVisibilityChange) {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
    }
  }
}
