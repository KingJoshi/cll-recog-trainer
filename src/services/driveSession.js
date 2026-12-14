import { DEFAULT_GOOGLE_CLIENT_ID, GOOGLE_SCOPES } from "./googleClient.js";
import { readStorageRaw, writeStorageRaw, removeStorageKey } from "../state/storage.js";

const LOGOUT_KEY = "cll_drive_logout_pending";
const CANONICAL = "https://www.cubing.cc";
const HOSTS = new Set([CANONICAL, "https://cubing.kiranjoshi.com", "https://cubing.kiranjoshi.dev"]);

function reconnect(message) {
  return Object.assign(new Error(message), { needsReauth: true });
}

function requestCode(oauth, clientId, sub, timeoutMs) {
  return new Promise((resolve, reject) => {
    const fail = code => {
      clearTimeout(timeout);
      const error = reconnect(code === "popup_closed" ? "Google sign-in was cancelled." :
        "Google sign-in did not finish. Allow popups and try again.");
      error.code = code;
      reject(error);
    };
    const timeout = setTimeout(() => fail("popup_timeout"), timeoutMs);
    try {
      oauth.initCodeClient({
        client_id: clientId,
        ux_mode: "popup",
        scope: GOOGLE_SCOPES,
        include_granted_scopes: false,
        ...(sub ? { login_hint: sub } : { select_account: true }),
        callback: response => {
          clearTimeout(timeout);
          if (response?.code && !response.error) resolve(response.code);
          else fail("access_denied");
        },
        error_callback: error => fail(error?.type || "popup_error")
      }).requestCode();
    } catch {
      fail("popup_failed_to_open");
    }
  });
}

// The browser never sees the refresh token. The local random proof cannot
// renew without the matching HttpOnly cookie and the verified Google subject.
export class DriveSession {
  constructor({ fetchImpl, origin = globalThis.location?.origin, clientId = DEFAULT_GOOGLE_CLIENT_ID }) {
    this.fetchImpl = fetchImpl;
    this.origin = origin;
    this.clientId = clientId;
    this.hosted = HOSTS.has(origin);
  }

  supports(clientId) {
    return this.hosted && this.clientId === clientId;
  }

  async post(op, fields = {}) {
    let response;
    try {
      response = await this.fetchImpl("/api/google", {
        method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
        headers: { "Content-Type": "application/json", "X-Requested-With": "XmlHttpRequest" },
        body: JSON.stringify({ op, ...fields }), keepalive: op === "logout",
        signal: AbortSignal.timeout(26000)
      });
    } catch {
      throw Object.assign(new Error("Couldn’t reach the Google connection service. Try again when online."), { retryable: true });
    }
    // The existing www host serves only static assets until the DNS cutover.
    if (op === "status" && this.origin === CANONICAL && [404, 405].includes(response.status)) {
      this.hosted = false;
      return null;
    }
    const data = await response.json().catch(() => null);
    // Only a response from our OAuth handler can invalidate a linked session.
    // A gateway error page or an older Worker may return the same HTTP status.
    if (response.status === 401 && data?.error === "missingSession") {
      throw Object.assign(reconnect(op === "verify"
        ? "Allow cookies for this site, then reconnect Google."
        : "This browser no longer has the Google session cookie. Reconnect Google."), { missingSession: true });
    }
    if (response.status === 401 && ["invalidGrant", "invalidSession"].includes(data?.error)) {
      throw reconnect("Your Google connection expired. Reconnect to continue syncing.");
    }
    if (response.status === 409 && data?.error === "accountMismatch") {
      throw reconnect("Choose the Google account already linked to this device.");
    }
    if (response.status === 422 && data?.error === "temporaryGrant") {
      throw reconnect("Google did not grant offline access. Reconnect and approve Drive access.");
    }
    if (response.status === 403 && data?.error === "permission") {
      throw reconnect("Google Drive permission is required. Reconnect and allow app data access.");
    }
    if (data?.error === "configuration") {
      throw new Error("Google connection setup is incomplete for this site.");
    }
    if (!response.ok || !data) throw Object.assign(new Error("Google connection temporarily unavailable. Please try again."), { retryable: true });
    return data;
  }

  async prepare() {
    const status = await this.post("status");
    if (!this.hosted) return;
    if (!status?.ready) {
      throw new Error(this.origin === "https://cubing.kiranjoshi.dev"
        ? "Dev sync needs both Cloudflare secrets on cubing-dev. Set GOOGLE_CLIENT_SECRET and a 64-digit hexadecimal CUBING_SESSION_KEY, deploy, then retry."
        : "Google connection setup is incomplete for this site.");
    }
    if (status.client !== this.clientId) {
      throw new Error("The Google client IDs for the site and the connection service must match.");
    }
    await this.finishLogout();
  }

  async exchange(oauth, sub, timeoutMs) {
    const code = await requestCode(oauth, this.clientId, sub, timeoutMs);
    const proof = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, "0")).join("");
    const grant = await this.post("exchange", { code, proof, sub });
    this.checkGrant(grant, sub);
    const check = await this.post("verify", { sub: grant.sub, proof });
    if (!check.verified) throw reconnect("Couldn’t confirm the connection. Please reconnect Google.");
    return { ...grant, proof };
  }

  async renew(sub, proof) {
    const fields = { sub, proof };
    const grant = await this.post("renew", fields).catch(error => {
      // Confirm the cookie is actually gone. The first request never reached
      // Google, so this cannot exchange the same grant twice.
      if (!error.missingSession) throw error;
      return this.post("renew", fields);
    });
    this.checkGrant(grant, sub);
    return grant;
  }

  checkGrant(grant, sub) {
    if (sub && grant?.sub && sub !== grant.sub) throw reconnect("Reconnect the previously linked Google account.");
    if (!grant?.sub || !grant.email || !grant.access || !(grant.expires > 60)) {
      throw Object.assign(new Error("Google returned an incomplete reply. Please retry."), { retryable: true });
    }
  }

  logout() {
    writeStorageRaw(LOGOUT_KEY, "1");
    return this.finishLogout().catch(() => {});
  }

  async finishLogout() {
    if (!this.hosted || !readStorageRaw(LOGOUT_KEY)) return;
    if (this.loggingOut) return this.loggingOut;
    this.loggingOut = this.post("logout").then(() => removeStorageKey(LOGOUT_KEY))
      .finally(() => { this.loggingOut = null; });
    return this.loggingOut;
  }
}
