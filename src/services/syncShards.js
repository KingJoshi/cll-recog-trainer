// Gzip compression codec, SHA-256 envelope verifier, and shard splitter/differ for cloud sync.
// Zero DOM dependencies so it runs identically in browser and Node tests.

import {
  SYNC_SCHEMA_VERSION,
  canonicalStringify,
  stripDerivedSolveAnalysis
} from './syncMerge.js';

export const SHARD_ENVELOPE_FORMAT = "cubing-cc-shard";
export const SHARD_ENVELOPE_VERSION = 1;
export const SYNC_MANIFEST_VERSION = 1;

export class ShardCorruptionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ShardCorruptionError";
    this.code = code || "corrupt_shard";
  }
}

export function isGzipBytes(bytes) {
  return bytes instanceof Uint8Array && bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

export async function sha256Hex(input) {
  let bytes;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (input instanceof ArrayBuffer) {
    bytes = new Uint8Array(input);
  } else {
    bytes = new TextEncoder().encode(String(input ?? ""));
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  const view = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < view.length; i++) {
    hex += view[i].toString(16).padStart(2, "0");
  }
  return hex;
}

async function runByteTransform(bytes, stream) {
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(bytes).then(() => writer.close());
  // Prevent unhandled rejection if reader fails before writePromise is awaited
  writePromise.catch(() => {});

  const reader = stream.readable.getReader();
  const chunks = [];
  let totalLength = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalLength += value.byteLength;
  }
  await writePromise;

  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function gzipJson(value) {
  const jsonStr = JSON.stringify(value);
  const utf8Bytes = new TextEncoder().encode(jsonStr);
  if (typeof CompressionStream === "function") {
    const compressedBytes = await runByteTransform(utf8Bytes, new CompressionStream("gzip"));
    return {
      bytes: compressedBytes,
      compressed: true,
      mimeType: "application/gzip",
      rawByteLength: utf8Bytes.byteLength
    };
  }
  return {
    bytes: utf8Bytes,
    compressed: false,
    mimeType: "application/json; charset=UTF-8",
    rawByteLength: utf8Bytes.byteLength
  };
}

export async function gunzipJson(input) {
  if (input == null) {
    throw new ShardCorruptionError("empty_shard", "Remote shard payload is empty.");
  }

  let text;
  if (typeof input === "string") {
    text = input;
  } else {
    const bytes = input instanceof Uint8Array
      ? input
      : (input instanceof ArrayBuffer ? new Uint8Array(input) : null);
    if (!bytes) {
      throw new ShardCorruptionError("invalid_input", "Unsupported shard byte container.");
    }
    if (bytes.byteLength === 0) {
      throw new ShardCorruptionError("empty_shard", "Remote shard payload is empty.");
    }
    if (isGzipBytes(bytes)) {
      if (typeof DecompressionStream !== "function") {
        throw new ShardCorruptionError("gzip_unsupported", "DecompressionStream is not available in this environment.");
      }
      let plainBytes;
      try {
        plainBytes = await runByteTransform(bytes, new DecompressionStream("gzip"));
      } catch (err) {
        throw new ShardCorruptionError("gzip_corrupt", `Failed to decompress gzip shard: ${err?.message || "corrupt stream"}`);
      }
      text = new TextDecoder().decode(plainBytes);
    } else {
      text = new TextDecoder().decode(bytes);
    }
  }

  if (!text || !text.trim()) {
    throw new ShardCorruptionError("empty_shard", "Remote shard JSON is empty.");
  }

  try {
    return JSON.parse(text);
  } catch (err) {
    throw new ShardCorruptionError("json_corrupt", `Remote shard contains invalid JSON: ${err?.message || "parse error"}`);
  }
}

export async function wrapVerifiedEnvelope(kind, data, nowMs = Date.now()) {
  const canonical = canonicalStringify(data);
  const sha256 = await sha256Hex(canonical);
  const envelope = {
    format: SHARD_ENVELOPE_FORMAT,
    v: SHARD_ENVELOPE_VERSION,
    kind,
    sha256,
    savedAt: Number(nowMs) || Date.now(),
    data
  };
  return { envelope, sha256 };
}

export async function unwrapVerifiedEnvelope(parsed, expectedKind = null, expectedSha256 = null) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new ShardCorruptionError("malformed_envelope", "Shard envelope is not a valid object.");
  }
  if (parsed.format !== SHARD_ENVELOPE_FORMAT || parsed.v !== SHARD_ENVELOPE_VERSION) {
    throw new ShardCorruptionError("unsupported_envelope", "Unrecognized shard envelope format or version.");
  }
  if (expectedKind && parsed.kind !== expectedKind) {
    throw new ShardCorruptionError("kind_mismatch", `Expected shard kind '${expectedKind}', got '${parsed.kind}'.`);
  }
  if (typeof parsed.sha256 !== "string" || !/^[0-9a-f]{64}$/i.test(parsed.sha256)) {
    throw new ShardCorruptionError("missing_checksum", "Shard envelope is missing a valid SHA-256 digest.");
  }

  const actualSha = await sha256Hex(canonicalStringify(parsed.data));
  if (actualSha !== parsed.sha256.toLowerCase()) {
    throw new ShardCorruptionError("checksum_mismatch", "Shard SHA-256 verification failed.");
  }
  if (expectedSha256 && actualSha !== String(expectedSha256).toLowerCase()) {
    throw new ShardCorruptionError("manifest_checksum_mismatch", "Shard digest does not match manifest checksum.");
  }

  return parsed.data;
}

export function sanitizeSessionFileKey(sessionId) {
  const raw = String(sessionId ?? "");
  const cleaned = raw
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);

  if (cleaned && cleaned === raw) {
    return cleaned;
  }

  // Deterministic FNV-1a 32-bit suffix avoids collisions (e.g. "a/b" vs "a:b")
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const suffix = (hash >>> 0).toString(16).padStart(8, "0");
  return `${cleaned || "session"}-${suffix}`;
}

export function splitPayloadIntoShards(fullPayload) {
  const clean = stripDerivedSolveAnalysis(fullPayload || {});
  const sessionsList = Array.isArray(clean.sessions) ? clean.sessions.filter(s => s && s.id) : [];

  const sessionShards = {};
  const sessionOrder = [];
  for (const sess of sessionsList) {
    sessionOrder.push(sess.id);
    sessionShards[sess.id] = sess;
  }

  const settingsShard = {
    schemaVersion: clean.schemaVersion ?? SYNC_SCHEMA_VERSION,
    hasLocalSettings: Boolean(clean.hasLocalSettings),
    settings: clean.settings && typeof clean.settings === "object" ? clean.settings : {},
    caseTags: clean.caseTags && typeof clean.caseTags === "object" ? clean.caseTags : {},
    customCllLabels: clean.customCllLabels && typeof clean.customCllLabels === "object" ? clean.customCllLabels : {},
    pblSettings: clean.pblSettings && typeof clean.pblSettings === "object" ? clean.pblSettings : {},
    preferredAlgs: clean.preferredAlgs && typeof clean.preferredAlgs === "object" ? clean.preferredAlgs : {},
    savedSmartCubes: Array.isArray(clean.savedSmartCubes) ? clean.savedSmartCubes : [],
    deletedSmartCubes: Array.isArray(clean.deletedSmartCubes) ? clean.deletedSmartCubes : [],
    tombstones: clean.tombstones && typeof clean.tombstones === "object" ? clean.tombstones : {},
    timestamps: clean.timestamps && typeof clean.timestamps === "object" ? clean.timestamps : {},
    sessionOrder
  };

  const statsShard = {
    stats: clean.stats && typeof clean.stats === "object" ? clean.stats : {}
  };

  return {
    settingsShard,
    statsShard,
    sessionShards
  };
}

export function reassembleShardsToPayload({
  manifest = null,
  settingsShard = {},
  statsShard = {},
  sessionShards = {}
} = {}) {
  const meta = settingsShard && typeof settingsShard === "object" ? settingsShard : {};
  const shardMap = sessionShards instanceof Map
    ? Object.fromEntries(sessionShards.entries())
    : (sessionShards && typeof sessionShards === "object" ? sessionShards : {});

  const orderedIds = Array.isArray(meta.sessionOrder) ? meta.sessionOrder : [];
  const seen = new Set();
  const sessions = [];

  for (const id of orderedIds) {
    if (seen.has(id)) continue;
    const sess = shardMap[id];
    if (sess && typeof sess === "object") {
      seen.add(id);
      sessions.push(sess);
    }
  }
  for (const [id, sess] of Object.entries(shardMap)) {
    if (seen.has(id)) continue;
    if (sess && typeof sess === "object") {
      seen.add(id);
      sessions.push(sess);
    }
  }

  return {
    schemaVersion: meta.schemaVersion ?? SYNC_SCHEMA_VERSION,
    updatedAt: Number(manifest?.updatedAt ?? meta.updatedAt ?? 0),
    hasLocalSettings: Boolean(meta.hasLocalSettings),
    settings: meta.settings && typeof meta.settings === "object" ? meta.settings : {},
    sessions,
    stats: statsShard?.stats && typeof statsShard.stats === "object" ? statsShard.stats : {},
    caseTags: meta.caseTags && typeof meta.caseTags === "object" ? meta.caseTags : {},
    customCllLabels: meta.customCllLabels && typeof meta.customCllLabels === "object" ? meta.customCllLabels : {},
    pblSettings: meta.pblSettings && typeof meta.pblSettings === "object" ? meta.pblSettings : {},
    preferredAlgs: meta.preferredAlgs && typeof meta.preferredAlgs === "object" ? meta.preferredAlgs : {},
    savedSmartCubes: Array.isArray(meta.savedSmartCubes) ? meta.savedSmartCubes : [],
    deletedSmartCubes: Array.isArray(meta.deletedSmartCubes) ? meta.deletedSmartCubes : [],
    tombstones: meta.tombstones && typeof meta.tombstones === "object" ? meta.tombstones : {},
    timestamps: meta.timestamps && typeof meta.timestamps === "object" ? meta.timestamps : {}
  };
}

export function diffManifestShards(prevManifest, {
  settingsSha256,
  statsSha256,
  sessionHashes = {}
} = {}) {
  const prev = prevManifest && typeof prevManifest === "object" ? prevManifest : null;
  const prevSettingsSha = prev?.settings?.sha256 || "";
  const prevStatsSha = prev?.stats?.sha256 || "";
  const prevSessions = prev?.sessions && typeof prev.sessions === "object" ? prev.sessions : {};

  const settingsDirty = !prev || !prev.settings?.fileId || prevSettingsSha !== settingsSha256;
  const statsDirty = !prev || !prev.stats?.fileId || prevStatsSha !== statsSha256;

  const dirtySessionIds = [];
  for (const [sessionId, nextSha] of Object.entries(sessionHashes)) {
    const prevEntry = prevSessions[sessionId];
    const prevEffectiveSha = prevEntry?.effectiveSha256 || prevEntry?.sha256 || "";
    if (!prevEntry || !prevEntry.fileId || prevEffectiveSha !== nextSha) {
      dirtySessionIds.push(sessionId);
    }
  }

  const removedSessionIds = [];
  for (const prevSessionId of Object.keys(prevSessions)) {
    if (!Object.prototype.hasOwnProperty.call(sessionHashes, prevSessionId)) {
      removedSessionIds.push(prevSessionId);
    }
  }

  return {
    settingsDirty,
    statsDirty,
    dirtySessionIds,
    removedSessionIds,
    hasAnyChange: settingsDirty || statsDirty || dirtySessionIds.length > 0 || removedSessionIds.length > 0
  };
}
