// Only OAuth goes through this endpoint. The browser transfers solves directly
// to Drive. Never log credentials, cookies, account data or OAuth responses.
import { DEFAULT_GOOGLE_CLIENT_ID } from "../src/services/googleClient.js";

const COOKIE = "__Host-cubing-drive";
const LIFETIME = 180 * 24 * 60 * 60;
const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const HEX_KEY = /^[a-f0-9]{64}$/i;
const encoder = new TextEncoder();

function reply(body, status = 200, cookie) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff"
  });
  if (cookie !== undefined) {
    headers.set("Set-Cookie", `${COOKIE}=${cookie}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${cookie ? LIFETIME : 0}`);
  }
  return Response.json(body, { status, headers });
}

// Binding the cookie to a second random browser key lets offline sign-out
// disable renewal immediately. A cookie from another deployment cannot work.
async function cipher(secret, origin, client, sub, proof) {
  const raw = Uint8Array.from(secret.match(/../g), pair => parseInt(pair, 16));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  const additionalData = encoder.encode(JSON.stringify([origin, client, sub, proof]));
  return {
    async seal(refresh) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = encoder.encode(JSON.stringify({ refresh, until: Date.now() + LIFETIME * 1000 }));
      const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData }, key, data);
      return btoa(String.fromCharCode(...iv, ...new Uint8Array(bytes)));
    },
    async open(value) {
      const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
      const params = { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData };
      const data = await crypto.subtle.decrypt(params, key, bytes.slice(12));
      return JSON.parse(new TextDecoder().decode(data));
    }
  };
}

async function googleRequest(send, url, options) {
  const response = await send(url, { ...options, redirect: "manual", signal: AbortSignal.timeout(12000) });
  if (response.status >= 300 && response.status < 400) throw new Error("Unexpected redirect");
  return response;
}

export async function session(request, env, send = fetch) {
  const { origin } = new URL(request.url);
  if (!env.APP_ORIGINS?.split(" ").includes(origin) || request.method !== "POST" ||
      request.headers.get("Origin") !== origin ||
      request.headers.get("X-Requested-With") !== "XmlHttpRequest" ||
      request.headers.get("Content-Type") !== "application/json") return reply({}, 403);
  if (Number(request.headers.get("Content-Length")) > 8192) return reply({}, 413);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return reply({}, 400);
  const { op, proof, code } = body;
  const client = env.CUBING_GOOGLE_CLIENT_ID || DEFAULT_GOOGLE_CLIENT_ID;
  const ready = Boolean(env.GOOGLE_CLIENT_SECRET && HEX_KEY.test(env.CUBING_SESSION_KEY));
  if (op === "status") return reply({ ready, client });
  if (op === "logout") return reply({ ok: true }, 200, "");
  if (!ready) return reply({ error: "configuration" }, 503);
  if (typeof proof !== "string" || !HEX_KEY.test(proof)) return reply({}, 400);

  // First-time login gets its identity exclusively from Google's userinfo.
  // Every reconnect and renewal must match the previously linked subject.
  const sub = body.sub ?? "";
  if (typeof sub !== "string" || ((op !== "exchange" || sub) && !/^\d{1,64}$/.test(sub))) {
    return reply({}, 400);
  }
  let grant, refresh;
  if (op === "renew" || op === "verify") {
    try {
      const raw = request.headers.get("Cookie") || "";
      const entry = raw.split(/;\s*/).find(part => part.startsWith(COOKIE + "="));
      if (!entry) return reply({ error: "missingSession" }, 401);
      const box = await cipher(env.CUBING_SESSION_KEY, origin, client, sub, proof);
      const saved = await box.open(entry.slice(COOKIE.length + 1));
      if (!saved.refresh || !(saved.until > Date.now())) return reply({ error: "invalidSession" }, 401);
      if (op === "verify") return reply({ verified: true });
      refresh = saved.refresh;
      grant = { grant_type: "refresh_token", refresh_token: refresh };
    } catch {
      return reply({ error: "invalidSession" }, 401);
    }
  } else if (op === "exchange" && typeof code === "string" && code.length && code.length < 4096) {
    grant = { grant_type: "authorization_code", code, redirect_uri: origin };
  } else return reply({}, 400);

  try {
    const result = await googleRequest(send, "https://oauth2.googleapis.com/token", {
      method: "POST",
      body: new URLSearchParams({ ...grant, client_id: client, client_secret: env.GOOGLE_CLIENT_SECRET })
    });
    const token = await result.json();
    if (!result.ok) {
      if (token.error === "invalid_grant") return reply({ error: "invalidGrant" }, 401);
      if (["invalid_client", "unauthorized_client", "redirect_uri_mismatch"].includes(token.error)) {
        return reply({ error: "configuration" }, 502);
      }
      return reply({}, 502);
    }
    if (!token.access_token || !(token.expires_in > 60)) return reply({}, 502);
    if ((op === "exchange" || token.scope !== undefined) && !token.scope?.split(" ").includes(DRIVE_SCOPE)) {
      return reply({ error: "permission" }, 403);
    }
    const who = await googleRequest(send, "https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + token.access_token }
    });
    if (!who.ok) return reply({}, 502);
    const profile = await who.json();
    if (!/^\d{1,64}$/.test(profile.sub) || !profile.email || profile.email_verified !== true ||
        (sub && sub !== profile.sub)) return reply({ error: "accountMismatch" }, 409);
    refresh = token.refresh_token || refresh;
    if (!refresh) return reply({ error: "temporaryGrant" }, 422);
    const box = await cipher(env.CUBING_SESSION_KEY, origin, client, profile.sub, proof);
    const sealed = await box.seal(refresh);
    if (sealed.length > 3900) return reply({}, 502);
    const { email, name, picture } = profile;
    return reply({
      sub: profile.sub, email, name, picture,
      access: token.access_token, expires: token.expires_in
    }, 200, sealed);
  } catch {
    return reply({}, 502);
  }
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== "/api/google") return env.ASSETS.fetch(request);
    return session(request, env);
  }
};
